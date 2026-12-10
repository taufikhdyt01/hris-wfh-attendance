export type Role = 'ADMIN' | 'EMPLOYEE'

export interface Employee {
  id: number
  employeeCode: string
  fullName: string
  email: string
  role: Role
  position: string
  department: string
  phone: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type EmployeeSummary = Pick<Employee, 'id' | 'employeeCode' | 'fullName' | 'department' | 'position'>

export interface GeoLocation {
  latitude: number
  longitude: number
  /** metres */
  accuracy: number | null
}

export type LeaveType = 'ANNUAL' | 'SICK' | 'PERMISSION'
export type RequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'

interface Reviewable {
  id: number
  employeeId: number
  reason: string
  status: RequestStatus
  reviewedBy: number | null
  reviewedAt: string | null
  reviewNote: string | null
  createdAt: string
  employee?: EmployeeSummary | null
}

export interface LeaveRequest extends Reviewable {
  type: LeaveType
  startDate: string
  endDate: string
}

export interface Correction extends Reviewable {
  attendanceId: number
  attendanceDate: string
  clockInAt: string
  requestedClockOutAt: string
}

export interface RequestFilter extends DateRange {
  page: number
  limit: number
  status?: RequestStatus
  employeeId?: number
}

export interface AttendanceBreak {
  id: number
  startedAt: string
  endedAt: string | null
}

export interface Attendance {
  id: number
  employeeId: number
  attendanceDate: string
  clockInAt: string
  clockInPhoto: string
  clockOutAt: string | null
  clockOutPhoto: string | null
  notes: string | null
  isLate: boolean
  clockInLocation: GeoLocation | null
  clockOutLocation: GeoLocation | null
  breaks: AttendanceBreak[]
  breakMinutes: number
  workMinutes: number | null
  /** Not clocked out yet and still running (today, or a shift past midnight) */
  inProgress: boolean
  employee?: EmployeeSummary | null
}

export interface Paginated<T> {
  data: T[]
  total: number
  page: number
  limit: number
}

export interface EmployeeInput {
  employeeCode: string
  fullName: string
  email: string
  password?: string
  role: Role
  position: string
  department: string
  phone?: string | null
  isActive: boolean
}

export interface DateRange {
  dateFrom?: string
  dateTo?: string
}

export interface AttendanceFilter extends DateRange {
  page: number
  limit: number
  employeeId?: number
}

export interface WorkSchedule {
  workStartTime: string
  lateToleranceMinutes: number
  /** 0 = Sunday ... 6 = Saturday */
  workDays: number[]
  updatedAt: string
}

export interface Holiday {
  id: number
  date: string
  name: string
}

export interface AdminDashboard {
  date: string
  isWorkday: boolean
  holiday: string | null
  totalEmployees: number
  clockedIn: number
  onBreak: number
  clockedOut: number
  late: number
  notClockedIn: EmployeeSummary[]
  onLeave: LeaveRequest[]
  pendingLeaves: number
  pendingCorrections: number
  today: Attendance[]
  trend: { date: string; isWorkday: boolean; present: number; late: number }[]
}

/** Positions and departments already in use, suggested in the employee form */
export interface EmployeeFieldOptions {
  positions: string[]
  departments: string[]
}
