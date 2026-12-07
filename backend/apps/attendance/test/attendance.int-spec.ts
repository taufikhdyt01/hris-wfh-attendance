import '@app/common/env';
import { calendarDate, LeaveType, RequestStatus, shiftDate } from '@app/common';
import { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { Attendance, AttendanceBreak } from '../src/attendance.entity';
import { LeaveRequest } from '../src/request.entity';
import { AttendanceModule } from '../src/attendance.module';
import { AttendanceService } from '../src/attendance.service';
import { RequestsService } from '../src/requests.service';
import { ScheduleService } from '../src/schedule.service';

/**
 * Runs the attendance service against a real MySQL database (ATTENDANCE_DB_NAME is forced to
 * attendance_test by test/setup-env.ts), so unique keys, row locks and migrations are exercised for real.
 */
describe('attendance service (integration, MySQL)', () => {
  let ctx: INestApplicationContext;
  let db: DataSource;
  let attendance: AttendanceService;
  let requests: RequestsService;
  let schedule: ScheduleService;
  let nextEmployee = 100;
  const photo = 'test.png';
  const today = calendarDate();
  const yesterday = shiftDate(today, -1);

  beforeAll(async () => {
    ctx = await Test.createTestingModule({ imports: [AttendanceModule] })
      .compile()
      .then((m) => m.init());
    db = ctx.get(DataSource);
    // Start every run from an empty schema built by the real migrations.
    await db.dropDatabase();
    await db.runMigrations();
    attendance = ctx.get(AttendanceService);
    requests = ctx.get(RequestsService);
    schedule = ctx.get(ScheduleService);
  });

  afterAll(() => ctx?.close());

  const newEmployee = () => nextEmployee++;

  it('creates the default schedule through migrations', async () => {
    expect(await schedule.getSchedule()).toMatchObject({
      workStartTime: '09:00',
      lateToleranceMinutes: 0,
      workDays: [1, 2, 3, 4, 5],
    });
  });

  it('marks a clock-in late only on working days', async () => {
    // Every day is a working day starting at midnight, so any clock-in now is late...
    await schedule.updateSchedule({
      workStartTime: '00:00',
      lateToleranceMinutes: 0,
      workDays: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(
      (await attendance.clockIn({ employeeId: newEmployee(), photo })).isLate,
    ).toBe(true);

    // ...unless today is a holiday.
    const holiday = await schedule.createHoliday({
      date: today,
      name: 'Test holiday',
    });
    expect(
      (await attendance.clockIn({ employeeId: newEmployee(), photo })).isLate,
    ).toBe(false);
    await schedule.removeHoliday(holiday.id);
  });

  it('allows one clock-in per employee per day, even when requests race', async () => {
    const employeeId = newEmployee();
    const results = await Promise.allSettled([
      attendance.clockIn({ employeeId, photo }),
      attendance.clockIn({ employeeId, photo }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.getRepository(Attendance).countBy({ employeeId })).toBe(1);
  });

  it('opens at most one break at a time, even when requests race', async () => {
    const employeeId = newEmployee();
    await attendance.clockIn({ employeeId, photo });
    const results = await Promise.allSettled([
      attendance.startBreak(employeeId),
      attendance.startBreak(employeeId),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await attendance.endBreak(employeeId);
    await expect(attendance.endBreak(employeeId)).rejects.toMatchObject({
      error: { statusCode: 409, message: 'You are not on a break' },
    });
  });

  it('closes an open break on clock-out and refuses breaks afterwards', async () => {
    const employeeId = newEmployee();
    await attendance.clockIn({
      employeeId,
      photo,
      latitude: -6.2,
      longitude: 106.8,
      accuracy: 15,
    });
    await attendance.startBreak(employeeId);
    const out = await attendance.clockOut({ employeeId, photo });

    expect(out.clockOutAt).not.toBeNull();
    expect(out.breaks).toHaveLength(1);
    expect(out.breaks[0].endedAt).not.toBeNull();
    expect(out.workMinutes).not.toBeNull();
    expect(out.clockInLocation).toEqual({
      latitude: -6.2,
      longitude: 106.8,
      accuracy: 15,
    });
    expect(out.clockOutLocation).toBeNull();
    await expect(attendance.startBreak(employeeId)).rejects.toMatchObject({
      error: { statusCode: 409 },
    });
    await expect(
      attendance.clockOut({ employeeId, photo }),
    ).rejects.toMatchObject({ error: { statusCode: 409 } });
  });

  describe('shift past midnight', () => {
    const yesterday = () => shiftDate(calendarDate(), -1);
    const openYesterday = (employeeId: number, hoursAgo: number) => {
      const repo = db.getRepository(Attendance);
      return repo.save(
        repo.create({
          employeeId,
          attendanceDate: yesterday(),
          clockInAt: new Date(Date.now() - hoursAgo * 3_600_000),
          clockInPhoto: photo,
          isLate: false,
        }),
      );
    };

    it("lets a running shift from yesterday clock out, and blocks today's clock-in until then", async () => {
      const employeeId = newEmployee();
      const open = await openYesterday(employeeId, 3);
      expect(await attendance.findToday(employeeId)).toMatchObject({
        attendanceDate: yesterday(),
        inProgress: true,
      });
      await expect(
        requests.createCorrection({
          employeeId,
          attendanceId: open.id,
          clockOutAt: new Date(Date.now() + 3_600_000).toISOString(),
          reason: 'Not done yet',
        }),
      ).rejects.toMatchObject({
        error: {
          statusCode: 400,
          message: 'Clock-out cannot be in the future',
        },
      });
      await expect(
        attendance.clockIn({ employeeId, photo }),
      ).rejects.toMatchObject({ error: { statusCode: 409 } });
      const out = await attendance.clockOut({ employeeId, photo });
      expect(out.attendanceDate).toBe(yesterday());
      expect(out.clockOutAt).not.toBeNull();
    });

    it('ignores a day left open for longer than a shift', async () => {
      const employeeId = newEmployee();
      await openYesterday(employeeId, 20);
      expect(await attendance.findToday(employeeId)).toBeNull();
      const [old] = (
        await attendance.findAll({ page: 1, limit: 1, employeeId })
      ).data;
      expect(old.inProgress).toBe(false);
      const today = await attendance.clockIn({ employeeId, photo });
      expect(today.attendanceDate).toBe(calendarDate());
    });
  });

  describe('leave requests', () => {
    it('rejects overlapping leave and lets only a pending request be reviewed once', async () => {
      const employeeId = newEmployee();
      const leave = await requests.createLeave({
        employeeId,
        type: LeaveType.ANNUAL,
        startDate: '2030-01-06',
        endDate: '2030-01-08',
        reason: 'Family trip',
      });
      await expect(
        requests.createLeave({
          employeeId,
          type: LeaveType.SICK,
          startDate: '2030-01-08',
          endDate: '2030-01-08',
          reason: 'Fever',
        }),
      ).rejects.toMatchObject({ error: { statusCode: 409 } });

      const approved = await requests.reviewLeave({
        id: leave.id,
        reviewerId: 1,
        status: RequestStatus.APPROVED,
      });
      expect(approved).toMatchObject({
        status: RequestStatus.APPROVED,
        reviewedBy: 1,
      });
      await expect(
        requests.reviewLeave({
          id: leave.id,
          reviewerId: 1,
          status: RequestStatus.REJECTED,
        }),
      ).rejects.toMatchObject({ error: { statusCode: 409 } });
      await expect(
        requests.cancelLeave({ id: leave.id, employeeId }),
      ).rejects.toMatchObject({
        error: { statusCode: 409 },
      });
    });

    it('stores only one of two overlapping leave requests sent at the same time', async () => {
      const employeeId = newEmployee();
      const leave = {
        employeeId,
        type: LeaveType.ANNUAL,
        startDate: '2030-02-04',
        endDate: '2030-02-05',
        reason: 'Double click',
      };
      const results = await Promise.allSettled([
        requests.createLeave(leave),
        requests.createLeave(leave),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await db.getRepository(LeaveRequest).countBy({ employeeId })).toBe(
        1,
      );
    });

    it('finds approved leave overlapping a date range', async () => {
      const page = await requests.findLeaves({
        page: 1,
        limit: 10,
        status: RequestStatus.APPROVED,
        dateFrom: '2030-01-08',
        dateTo: '2030-01-31',
      });
      expect(page.data.map((l) => l.startDate)).toContain('2030-01-06');
    });
  });

  describe('clock-out corrections', () => {
    async function forgottenClockOut(employeeId: number) {
      const repo = db.getRepository(Attendance);
      const record = await repo.save(
        repo.create({
          employeeId,
          attendanceDate: yesterday,
          clockInAt: new Date(`${yesterday}T02:00:00.000Z`),
          clockInPhoto: photo,
          isLate: false,
        }),
      );
      await db.getRepository(AttendanceBreak).insert({
        attendanceId: record.id,
        startedAt: new Date(`${yesterday}T05:00:00.000Z`),
      });
      return record;
    }

    it('validates the requested time and blocks duplicates', async () => {
      const employeeId = newEmployee();
      const record = await forgottenClockOut(employeeId);
      await expect(
        requests.createCorrection({
          employeeId,
          attendanceId: record.id,
          clockOutAt: `${yesterday}T01:00:00.000Z`,
          reason: 'Before clock-in',
        }),
      ).rejects.toMatchObject({ error: { statusCode: 400 } });
      await expect(
        requests.createCorrection({
          employeeId: employeeId + 1000,
          attendanceId: record.id,
          clockOutAt: `${yesterday}T10:00:00.000Z`,
          reason: 'Not my attendance',
        }),
      ).rejects.toMatchObject({ error: { statusCode: 404 } });

      await requests.createCorrection({
        employeeId,
        attendanceId: record.id,
        clockOutAt: `${yesterday}T10:00:00.000Z`,
        reason: 'Forgot to clock out',
      });
      await expect(
        requests.createCorrection({
          employeeId,
          attendanceId: record.id,
          clockOutAt: `${yesterday}T11:00:00.000Z`,
          reason: 'Second try',
        }),
      ).rejects.toMatchObject({ error: { statusCode: 409 } });
    });

    it('writes the clock-out and closes the dangling break when approved', async () => {
      const employeeId = newEmployee();
      const record = await forgottenClockOut(employeeId);
      const correction = await requests.createCorrection({
        employeeId,
        attendanceId: record.id,
        clockOutAt: `${yesterday}T10:00:00.000Z`,
        reason: 'Forgot to clock out',
      });

      const reviewed = await requests.reviewCorrection({
        id: correction.id,
        reviewerId: 1,
        status: RequestStatus.APPROVED,
      });
      expect(reviewed.status).toBe(RequestStatus.APPROVED);

      const updated = await db.getRepository(Attendance).findOneOrFail({
        where: { id: record.id },
        relations: { breaks: true },
      });
      expect(updated.clockOutAt?.toISOString()).toBe(
        `${yesterday}T10:00:00.000Z`,
      );
      expect(updated.breaks[0].endedAt?.toISOString()).toBe(
        `${yesterday}T10:00:00.000Z`,
      );
    });
  });
});
