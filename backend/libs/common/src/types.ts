import { LeaveType, RequestStatus, Role } from './constants';

/** Dates arrive as ISO strings once they cross the TCP transport. */
type Timestamp = Date | string;

/** Where the browser said the employee was; accuracy is the radius in metres. */
export interface GeoLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

interface ReviewFields {
  status: RequestStatus;
  reviewedBy: number | null;
  reviewedAt: Timestamp | null;
  reviewNote: string | null;
  createdAt: Timestamp;
}

export interface LeaveRequestView extends ReviewFields {
  id: number;
  employeeId: number;
  type: LeaveType;
  /** YYYY-MM-DD, inclusive */
  startDate: string;
  /** YYYY-MM-DD, inclusive */
  endDate: string;
  reason: string;
  employee?: EmployeeSummary | null;
}

export interface CorrectionView extends ReviewFields {
  id: number;
  attendanceId: number;
  employeeId: number;
  attendanceDate: string;
  clockInAt: Timestamp;
  requestedClockOutAt: Timestamp;
  reason: string;
  employee?: EmployeeSummary | null;
}

export interface EmployeeView {
  id: number;
  employeeCode: string;
  fullName: string;
  email: string;
  role: Role;
  position: string;
  department: string;
  phone: string | null;
  isActive: boolean;
  /** Tokens issued before this are no longer accepted */
  passwordChangedAt: Timestamp | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** Positions and departments already in use, suggested in the employee form. */
export interface EmployeeFieldOptions {
  positions: string[];
  departments: string[];
}

export type EmployeeSummary = Pick<
  EmployeeView,
  'id' | 'employeeCode' | 'fullName' | 'department' | 'position'
>;

export interface BreakView {
  id: number;
  startedAt: Timestamp;
  endedAt: Timestamp | null;
}

export interface AttendanceView {
  id: number;
  employeeId: number;
  attendanceDate: string;
  clockInAt: Timestamp;
  clockInPhoto: string;
  clockOutAt: Timestamp | null;
  clockOutPhoto: string | null;
  notes: string | null;
  isLate: boolean;
  clockInLocation: GeoLocation | null;
  clockOutLocation: GeoLocation | null;
  breaks: BreakView[];
  /** Minutes spent on breaks (an open break counts until now). */
  breakMinutes: number;
  /** Clock-in to clock-out minus breaks; null until clocked out. */
  workMinutes: number | null;
  /** Not clocked out yet and still running: today, or a shift from yesterday running past midnight. */
  inProgress: boolean;
  employee?: EmployeeSummary | null;
}

export interface WorkScheduleView {
  /** HH:mm in APP_TIMEZONE */
  workStartTime: string;
  lateToleranceMinutes: number;
  /** 0 = Sunday ... 6 = Saturday */
  workDays: number[];
  updatedAt: Timestamp;
}

export interface HolidayView {
  id: number;
  date: string;
  name: string;
}

export interface DailyStat {
  date: string;
  present: number;
  late: number;
}

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
}

export interface JwtPayload {
  sub: number;
  email: string;
  role: Role;
  name: string;
  /** Issued at (seconds), set when the token is signed */
  iat?: number;
}

export interface AuthResult {
  accessToken: string;
  user: EmployeeView;
}
