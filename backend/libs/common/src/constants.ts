export const SERVICES = {
  AUTH: 'AUTH_SERVICE',
  EMPLOYEE: 'EMPLOYEE_SERVICE',
  ATTENDANCE: 'ATTENDANCE_SERVICE',
} as const;

export const PATTERNS = {
  AUTH_LOGIN: 'auth.login',

  EMPLOYEE_CREATE: 'employee.create',
  EMPLOYEE_FIND_ALL: 'employee.find_all',
  EMPLOYEE_FIND_ACTIVE: 'employee.find_active',
  EMPLOYEE_FIND_ONE: 'employee.find_one',
  EMPLOYEE_FIELD_OPTIONS: 'employee.field_options',
  EMPLOYEE_FIND_BY_IDS: 'employee.find_by_ids',
  EMPLOYEE_UPDATE: 'employee.update',
  EMPLOYEE_REMOVE: 'employee.remove',
  EMPLOYEE_VALIDATE_CREDENTIALS: 'employee.validate_credentials',
  EMPLOYEE_CHANGE_PASSWORD: 'employee.change_password',

  ATTENDANCE_CLOCK_IN: 'attendance.clock_in',
  ATTENDANCE_CLOCK_OUT: 'attendance.clock_out',
  ATTENDANCE_BREAK_START: 'attendance.break_start',
  ATTENDANCE_BREAK_END: 'attendance.break_end',
  ATTENDANCE_TODAY: 'attendance.today',
  ATTENDANCE_FIND_ALL: 'attendance.find_all',
  ATTENDANCE_DAILY_STATS: 'attendance.daily_stats',

  SCHEDULE_GET: 'schedule.get',
  SCHEDULE_UPDATE: 'schedule.update',
  HOLIDAY_FIND_ALL: 'holiday.find_all',
  HOLIDAY_CREATE: 'holiday.create',
  HOLIDAY_UPDATE: 'holiday.update',
  HOLIDAY_REMOVE: 'holiday.remove',

  LEAVE_CREATE: 'leave.create',
  LEAVE_FIND_ALL: 'leave.find_all',
  LEAVE_CANCEL: 'leave.cancel',
  LEAVE_REVIEW: 'leave.review',

  CORRECTION_CREATE: 'correction.create',
  CORRECTION_FIND_ALL: 'correction.find_all',
  CORRECTION_CANCEL: 'correction.cancel',
  CORRECTION_REVIEW: 'correction.review',
} as const;

export enum Role {
  ADMIN = 'ADMIN',
  EMPLOYEE = 'EMPLOYEE',
}

export enum LeaveType {
  ANNUAL = 'ANNUAL',
  SICK = 'SICK',
  PERMISSION = 'PERMISSION',
}

/** Lifecycle shared by leave requests and clock-out corrections. */
export enum RequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}
