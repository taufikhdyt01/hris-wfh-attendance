import {
  AttendanceView,
  calendarDate,
  DailyStat,
  EmployeeSummary,
  HolidayView,
  LeaveRequestView,
  Paginated,
  PATTERNS,
  RequestStatus,
  Role,
  rpcCall,
  SERVICES,
  shiftDate,
  weekday,
  WorkScheduleView,
} from '@app/common';
import { Controller, Get, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { withEmployees } from './employee-lookup';
import { Roles } from './security';

// ponytail: loads every active employee and today's rows in one go; fine for hundreds, paginate for thousands.
const MAX_ROWS = 5000;
const TREND_DAYS = 7;

@ApiTags('Dashboard')
@ApiBearerAuth()
@Controller('dashboard')
export class DashboardController {
  constructor(
    @Inject(SERVICES.ATTENDANCE) private readonly attendance: ClientProxy,
    @Inject(SERVICES.EMPLOYEE) private readonly employees: ClientProxy,
  ) {}

  /** Today's team overview and the attendance trend of the last 7 days. */
  @Get('admin')
  @Roles(Role.ADMIN)
  async admin() {
    const today = calendarDate();
    const from = shiftDate(today, -(TREND_DAYS - 1));
    const [
      active,
      todays,
      stats,
      schedule,
      holidays,
      leavesToday,
      pendingLeaves,
      pendingCorrections,
    ] = await Promise.all([
      rpcCall<EmployeeSummary[]>(
        this.employees,
        PATTERNS.EMPLOYEE_FIND_ACTIVE,
        {},
      ),
      rpcCall<Paginated<AttendanceView>>(
        this.attendance,
        PATTERNS.ATTENDANCE_FIND_ALL,
        // Yesterday too, for shifts still running past midnight.
        {
          page: 1,
          limit: MAX_ROWS,
          dateFrom: shiftDate(today, -1),
          dateTo: today,
        },
      ),
      rpcCall<DailyStat[]>(this.attendance, PATTERNS.ATTENDANCE_DAILY_STATS, {
        dateFrom: from,
        dateTo: today,
      }),
      rpcCall<WorkScheduleView>(this.attendance, PATTERNS.SCHEDULE_GET, {}),
      rpcCall<HolidayView[]>(this.attendance, PATTERNS.HOLIDAY_FIND_ALL, {
        dateFrom: from,
        dateTo: today,
      }),
      rpcCall<Paginated<LeaveRequestView>>(
        this.attendance,
        PATTERNS.LEAVE_FIND_ALL,
        {
          page: 1,
          limit: MAX_ROWS,
          status: RequestStatus.APPROVED,
          dateFrom: today,
          dateTo: today,
        },
      ),
      this.countPending(PATTERNS.LEAVE_FIND_ALL),
      this.countPending(PATTERNS.CORRECTION_FIND_ALL),
    ]);

    const holidayOn = new Map(holidays.map((h) => [h.date, h.name]));
    const isWorkday = (date: string) =>
      schedule.workDays.includes(weekday(date)) && !holidayOn.has(date);
    const statOn = new Map(stats.map((s) => [s.date, s]));
    const current = todays.data.filter(
      (r) => r.attendanceDate === today || r.inProgress,
    );
    const records = await withEmployees(this.employees, current);
    const clockedInIds = new Set(records.map((r) => r.employeeId));
    const onLeave = await withEmployees(this.employees, leavesToday.data);
    const onLeaveIds = new Set(onLeave.map((l) => l.employeeId));

    return {
      date: today,
      isWorkday: isWorkday(today),
      holiday: holidayOn.get(today) ?? null,
      totalEmployees: active.length,
      clockedIn: records.length,
      onBreak: records.filter(
        (r) => !r.clockOutAt && r.breaks.some((b) => !b.endedAt),
      ).length,
      clockedOut: records.filter((r) => r.clockOutAt).length,
      late: records.filter((r) => r.isLate).length,
      notClockedIn: active.filter(
        (e) => !clockedInIds.has(e.id) && !onLeaveIds.has(e.id),
      ),
      onLeave,
      pendingLeaves,
      pendingCorrections,
      today: records,
      trend: Array.from({ length: TREND_DAYS }, (_, i) => {
        const date = shiftDate(from, i);
        return {
          date,
          isWorkday: isWorkday(date),
          present: statOn.get(date)?.present ?? 0,
          late: statOn.get(date)?.late ?? 0,
        };
      }),
    };
  }

  private async countPending(pattern: string): Promise<number> {
    const page = await rpcCall<Paginated<unknown>>(this.attendance, pattern, {
      page: 1,
      limit: 1,
      status: RequestStatus.PENDING,
    });
    return page.total;
  }
}
