import {
  AttendanceView,
  calendarDate,
  DailyStat,
  DateRangeQueryDto,
  GeoLocation,
  isLateAt,
  ListAttendanceQueryDto,
  Paginated,
  rpcError,
  shiftDate,
  weekday,
} from '@app/common';
import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  EntityManager,
  FindOneOptions,
  FindOptionsWhere,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { Attendance, AttendanceBreak } from './attendance.entity';
import { ScheduleService } from './schedule.service';

export interface ClockOutPayload {
  employeeId: number;
  photo: string;
  latitude?: number;
  longitude?: number;
  accuracy?: number;
}

export interface ClockInPayload extends ClockOutPayload {
  notes?: string;
}

const location = (
  latitude: number | null,
  longitude: number | null,
  accuracy: number | null,
): GeoLocation | null =>
  latitude === null || longitude === null
    ? null
    : { latitude, longitude, accuracy };

const MINUTE = 60_000;
// ponytail: a shift may run past midnight for at most 16 hours; longer open days need a correction.
const MAX_SHIFT_MS = 16 * 60 * MINUTE;

/** No clock-out yet and clocked in recently enough that the shift can still be running. */
const isRunning = (attendance: Attendance, now: Date) =>
  !attendance.clockOutAt && +now - +attendance.clockInAt < MAX_SHIFT_MS;

/**
 * Adds break and net working minutes. An open break counts until clock-out, or until `now` while
 * the shift is still in progress; on an abandoned past day its end is unknown, so it counts as zero.
 */
export function summarize(
  attendance: Attendance,
  now = new Date(),
): AttendanceView {
  const breaks = [...(attendance.breaks ?? [])].sort(
    (a, b) => +a.startedAt - +b.startedAt,
  );
  const inProgress =
    !attendance.clockOutAt &&
    (attendance.attendanceDate === calendarDate(now) ||
      isRunning(attendance, now));
  const openBreakEnd = attendance.clockOutAt ?? (inProgress ? now : null);
  const breakMs = breaks.reduce(
    (sum, b) =>
      sum + (+(b.endedAt ?? openBreakEnd ?? b.startedAt) - +b.startedAt),
    0,
  );
  const workMs = attendance.clockOutAt
    ? +attendance.clockOutAt - +attendance.clockInAt - breakMs
    : null;
  const {
    clockInLatitude,
    clockInLongitude,
    clockInAccuracy,
    clockOutLatitude,
    clockOutLongitude,
    clockOutAccuracy,
    ...rest
  } = attendance;
  return {
    ...rest,
    clockInLocation: location(
      clockInLatitude,
      clockInLongitude,
      clockInAccuracy,
    ),
    clockOutLocation: location(
      clockOutLatitude,
      clockOutLongitude,
      clockOutAccuracy,
    ),
    breaks: breaks.map(({ id, startedAt, endedAt }) => ({
      id,
      startedAt,
      endedAt,
    })),
    breakMinutes: Math.round(breakMs / MINUTE),
    workMinutes:
      workMs === null ? null : Math.max(0, Math.round(workMs / MINUTE)),
    inProgress,
  };
}

@Injectable()
export class AttendanceService {
  constructor(
    @InjectRepository(Attendance)
    private readonly attendances: Repository<Attendance>,
    private readonly schedule: ScheduleService,
  ) {}

  async clockIn({
    employeeId,
    photo,
    notes,
    latitude,
    longitude,
    accuracy,
  }: ClockInPayload): Promise<AttendanceView> {
    const now = new Date();
    const date = calendarDate(now);
    const open = await this.current(this.attendances.manager, employeeId, now);
    if (open && open.attendanceDate !== date) {
      throw rpcError(
        HttpStatus.CONFLICT,
        'Clock out of your shift from yesterday first',
      );
    }
    const { workStartTime, lateToleranceMinutes, workDays } =
      await this.schedule.getSchedule();
    // Lateness only applies on working days; clocking in on a weekend or holiday is never late.
    const workday =
      workDays.includes(weekday(date)) &&
      !(await this.schedule.isHoliday(date));
    try {
      const saved = await this.attendances.save(
        this.attendances.create({
          employeeId,
          attendanceDate: date,
          clockInAt: now,
          clockInPhoto: photo,
          isLate: workday && isLateAt(now, workStartTime, lateToleranceMinutes),
          notes: notes?.trim() || null,
          clockInLatitude: latitude ?? null,
          clockInLongitude: longitude ?? null,
          clockInAccuracy: accuracy === undefined ? null : Math.round(accuracy),
        }),
      );
      saved.breaks = [];
      return summarize(saved);
    } catch (err) {
      if (isDuplicateKey(err))
        throw rpcError(
          HttpStatus.CONFLICT,
          'You have already clocked in today',
        );
      throw err;
    }
  }

  clockOut({
    employeeId,
    photo,
    latitude,
    longitude,
    accuracy,
  }: ClockOutPayload): Promise<AttendanceView> {
    return this.withTodayLocked(employeeId, async (m, attendance, now) => {
      await m.update(
        AttendanceBreak,
        { attendanceId: attendance.id, endedAt: IsNull() },
        { endedAt: now },
      );
      await m.update(Attendance, attendance.id, {
        clockOutAt: now,
        clockOutPhoto: photo,
        clockOutLatitude: latitude ?? null,
        clockOutLongitude: longitude ?? null,
        clockOutAccuracy: accuracy === undefined ? null : Math.round(accuracy),
        updatedAt: now,
      });
    });
  }

  startBreak(employeeId: number): Promise<AttendanceView> {
    return this.withTodayLocked(employeeId, async (m, attendance, now) => {
      if (
        await m.existsBy(AttendanceBreak, {
          attendanceId: attendance.id,
          endedAt: IsNull(),
        })
      ) {
        throw rpcError(HttpStatus.CONFLICT, 'You are already on a break');
      }
      await m.insert(AttendanceBreak, {
        attendanceId: attendance.id,
        startedAt: now,
      });
    });
  }

  endBreak(employeeId: number): Promise<AttendanceView> {
    return this.withTodayLocked(employeeId, async (m, attendance, now) => {
      const { affected } = await m.update(
        AttendanceBreak,
        { attendanceId: attendance.id, endedAt: IsNull() },
        { endedAt: now },
      );
      if (!affected)
        throw rpcError(HttpStatus.CONFLICT, 'You are not on a break');
    });
  }

  /** Today's record, or yesterday's shift while it is still running past midnight. */
  async findToday(employeeId: number): Promise<AttendanceView | null> {
    const now = new Date();
    const attendance = await this.current(
      this.attendances.manager,
      employeeId,
      now,
      { relations: { breaks: true } },
    );
    return attendance && summarize(attendance, now);
  }

  async findAll({
    page,
    limit,
    employeeId,
    dateFrom,
    dateTo,
  }: ListAttendanceQueryDto): Promise<Paginated<AttendanceView>> {
    const where: FindOptionsWhere<Attendance> = {};
    if (employeeId) where.employeeId = employeeId;
    if (dateFrom && dateTo) where.attendanceDate = Between(dateFrom, dateTo);
    else if (dateFrom) where.attendanceDate = MoreThanOrEqual(dateFrom);
    else if (dateTo) where.attendanceDate = LessThanOrEqual(dateTo);

    const [rows, total] = await this.attendances.findAndCount({
      where,
      relations: { breaks: true },
      order: { attendanceDate: 'DESC', clockInAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const now = new Date();
    return { data: rows.map((a) => summarize(a, now)), total, page, limit };
  }

  /** Present and late counts per day; days without attendance are omitted. */
  async dailyStats({
    dateFrom,
    dateTo,
  }: Required<DateRangeQueryDto>): Promise<DailyStat[]> {
    const rows = await this.attendances
      .createQueryBuilder('a')
      .select("DATE_FORMAT(a.attendance_date, '%Y-%m-%d')", 'date')
      .addSelect('COUNT(*)', 'present')
      .addSelect('SUM(a.is_late)', 'late')
      .where('a.attendance_date BETWEEN :dateFrom AND :dateTo', {
        dateFrom,
        dateTo,
      })
      .groupBy('a.attendance_date')
      .orderBy('a.attendance_date')
      .getRawMany<{ date: string; present: string; late: string }>();
    return rows.map((r) => ({
      date: r.date,
      present: Number(r.present),
      late: Number(r.late),
    }));
  }

  /** Today's attendance, or yesterday's when that shift is still running past midnight. */
  private async current(
    m: EntityManager,
    employeeId: number,
    now: Date,
    options: Pick<FindOneOptions<Attendance>, 'lock' | 'relations'> = {},
  ): Promise<Attendance | null> {
    const today = calendarDate(now);
    const todays = await m.findOne(Attendance, {
      where: { employeeId, attendanceDate: today },
      ...options,
    });
    if (todays) return todays;
    const yesterdays = await m.findOne(Attendance, {
      where: {
        employeeId,
        attendanceDate: shiftDate(today, -1),
        clockOutAt: IsNull(),
      },
      ...options,
    });
    return yesterdays && isRunning(yesterdays, now) ? yesterdays : null;
  }

  /**
   * Runs a change on the current open attendance while holding a row lock, so concurrent
   * break / clock-out requests from the same user are applied one at a time.
   */
  private async withTodayLocked(
    employeeId: number,
    change: (
      m: EntityManager,
      attendance: Attendance,
      now: Date,
    ) => Promise<void>,
  ): Promise<AttendanceView> {
    const id = await this.attendances.manager.transaction(async (m) => {
      const now = new Date();
      const attendance = await this.current(m, employeeId, now, {
        lock: { mode: 'pessimistic_write' },
      });
      if (!attendance)
        throw rpcError(HttpStatus.BAD_REQUEST, 'You have not clocked in today');
      if (attendance.clockOutAt)
        throw rpcError(
          HttpStatus.CONFLICT,
          'You have already clocked out today',
        );
      await change(m, attendance, now);
      return attendance.id;
    });
    return summarize(
      await this.attendances.findOneOrFail({
        where: { id },
        relations: { breaks: true },
      }),
    );
  }
}

function isDuplicateKey(err: unknown): boolean {
  return (
    err instanceof QueryFailedError &&
    (err.driverError as { code?: string }).code === 'ER_DUP_ENTRY'
  );
}
