import axios from 'axios'
import type {
  AdminDashboard,
  Attendance,
  AttendanceFilter,
  DateRange,
  Correction,
  Employee,
  EmployeeFieldOptions,
  EmployeeInput,
  GeoLocation,
  Holiday,
  LeaveRequest,
  LeaveType,
  Paginated,
  RequestFilter,
  Role,
  WorkSchedule,
} from './types'

export const TOKEN_KEY = 'hris.token'

export const http = axios.create({ baseURL: '/api' })

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

http.interceptors.response.use(undefined, (error) => {
  // Expired or revoked session: drop the token and go back to the login page.
  if (axios.isAxiosError(error) && error.response?.status === 401 && localStorage.getItem(TOKEN_KEY)) {
    localStorage.removeItem(TOKEN_KEY)
    window.location.assign('/login')
  }
  return Promise.reject(error)
})

let translate = (message: string) => message
let fallbackMessage = 'Something went wrong, please try again'

/** Lets the preferences provider show API errors in the chosen language. */
export function setMessageTranslator(fn: (message: string) => string, fallback: string) {
  translate = fn
  fallbackMessage = fallback
}

export function errorMessage(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const message = (error.response?.data as { message?: string | string[] } | undefined)?.message
    if (Array.isArray(message)) return message.map(translate).join(', ')
    return translate(message ?? error.message)
  }
  return fallbackMessage
}

/** Photos need the bearer token, so they are fetched as blobs and shown through object URLs. */
export const fetchPhoto = (file: string) =>
  http.get<Blob>(`/attendance/photos/${file}`, { responseType: 'blob' }).then((res) => res.data)

const withLocation = (location: GeoLocation | null) =>
  location
    ? { latitude: location.latitude, longitude: location.longitude, accuracy: location.accuracy ?? undefined }
    : {}

const data = <T>(promise: Promise<{ data: T }>) => promise.then((res) => res.data)

/** Downloads an authenticated file response using the name the server suggests. */
async function download(url: string, params: object, fallbackName: string) {
  const res = await http.get<Blob>(url, { params, responseType: 'blob' }).catch(async (error: unknown) => {
    // Errors arrive as a Blob too; parse the JSON body so errorMessage() can show the server's message.
    if (axios.isAxiosError(error) && error.response?.data instanceof Blob) {
      const text = await error.response.data.text()
      try {
        error.response.data = JSON.parse(text) as unknown
      } catch {
        error.response.data = undefined // not JSON (e.g. a proxy error page): fall back to the status message
      }
    }
    throw error
  })
  const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] ?? '')?.[1] ?? fallbackName
  const link = document.createElement('a')
  link.href = URL.createObjectURL(res.data)
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

export const api = {
  login: (email: string, password: string) =>
    data(http.post<{ accessToken: string; user: Employee }>('/auth/login', { email, password })),
  me: () => data(http.get<Employee>('/auth/me')),
  changePassword: (currentPassword: string, newPassword: string) =>
    data(http.patch<{ id: number; accessToken: string }>('/auth/me/password', { currentPassword, newPassword })),

  employees: (params: {
    page: number
    limit: number
    search?: string
    role?: Role
    position?: string
    department?: string
  }) => data(http.get<Paginated<Employee>>('/employees', { params })),
  employeeFieldOptions: () => data(http.get<EmployeeFieldOptions>('/employees/field-options')),
  createEmployee: (input: EmployeeInput) => data(http.post<Employee>('/employees', input)),
  updateEmployee: (id: number, input: Partial<EmployeeInput>) => data(http.patch<Employee>(`/employees/${id}`, input)),
  deleteEmployee: (id: number) => data(http.delete<{ id: number }>(`/employees/${id}`)),

  today: () => data(http.get<{ data: Attendance | null }>('/attendance/today')).then((res) => res.data),
  clockIn: (photo: File, location: GeoLocation | null, notes?: string) =>
    data(
      http.postForm<Attendance>('/attendance/clock-in', { photo, ...withLocation(location), ...(notes && { notes }) }),
    ),
  clockOut: (photo: File, location: GeoLocation | null) =>
    data(http.postForm<Attendance>('/attendance/clock-out', { photo, ...withLocation(location) })),
  startBreak: () => data(http.post<Attendance>('/attendance/breaks/start')),
  endBreak: () => data(http.post<Attendance>('/attendance/breaks/end')),
  myAttendance: (params: Omit<AttendanceFilter, 'employeeId'>) =>
    data(http.get<Paginated<Attendance>>('/attendance/me', { params })),
  allAttendance: (params: AttendanceFilter) => data(http.get<Paginated<Attendance>>('/attendance', { params })),
  exportAttendance: (params: Omit<AttendanceFilter, 'page' | 'limit'>) =>
    download('/attendance/export', params, 'attendance-report.csv'),

  adminDashboard: () => data(http.get<AdminDashboard>('/dashboard/admin')),

  schedule: () => data(http.get<WorkSchedule>('/work-schedule')),
  updateSchedule: (input: Omit<WorkSchedule, 'updatedAt'>) => data(http.put<WorkSchedule>('/work-schedule', input)),
  holidays: (params: DateRange) => data(http.get<Holiday[]>('/work-schedule/holidays', { params })),
  createHoliday: (input: Omit<Holiday, 'id'>) => data(http.post<Holiday>('/work-schedule/holidays', input)),
  updateHoliday: (id: number, input: Omit<Holiday, 'id'>) =>
    data(http.patch<Holiday>(`/work-schedule/holidays/${id}`, input)),
  deleteHoliday: (id: number) => data(http.delete(`/work-schedule/holidays/${id}`)),

  myLeaves: (params: Omit<RequestFilter, 'employeeId'>) =>
    data(http.get<Paginated<LeaveRequest>>('/leave-requests/me', { params })),
  allLeaves: (params: RequestFilter) => data(http.get<Paginated<LeaveRequest>>('/leave-requests', { params })),
  createLeave: (input: { type: LeaveType; startDate: string; endDate: string; reason: string }) =>
    data(http.post<LeaveRequest>('/leave-requests', input)),
  cancelLeave: (id: number) => data(http.patch<LeaveRequest>(`/leave-requests/${id}/cancel`)),
  reviewLeave: (id: number, status: 'APPROVED' | 'REJECTED', note?: string) =>
    data(http.patch<LeaveRequest>(`/leave-requests/${id}/review`, { status, note })),

  myCorrections: (params: Omit<RequestFilter, 'employeeId'>) =>
    data(http.get<Paginated<Correction>>('/attendance-corrections/me', { params })),
  allCorrections: (params: RequestFilter) =>
    data(http.get<Paginated<Correction>>('/attendance-corrections', { params })),
  createCorrection: (input: { attendanceId: number; clockOutAt: string; reason: string }) =>
    data(http.post<Correction>('/attendance-corrections', input)),
  cancelCorrection: (id: number) => data(http.patch<Correction>(`/attendance-corrections/${id}/cancel`)),
  reviewCorrection: (id: number, status: 'APPROVED' | 'REJECTED', note?: string) =>
    data(http.patch<Correction>(`/attendance-corrections/${id}/review`, { status, note })),
}
