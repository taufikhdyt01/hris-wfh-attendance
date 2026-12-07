import { useQuery } from '@tanstack/react-query'
import type { Dayjs } from 'dayjs'
import { holidayMap, leaveMap, type CalendarContext } from '../components/attendance-status'
import { companyTime, companyToday } from '../components/format'
import { api } from './client'

/** Work schedule shared by the dashboard, calendars and the admin settings page. */
export const useSchedule = () => useQuery({ queryKey: ['schedule'], queryFn: api.schedule, staleTime: 5 * 60_000 })

export const monthRange = (month: Dayjs) => ({
  dateFrom: month.startOf('month').format('YYYY-MM-DD'),
  dateTo: month.endOf('month').format('YYYY-MM-DD'),
})

export const useHolidays = (dateFrom: string, dateTo: string) =>
  useQuery({ queryKey: ['holidays', dateFrom, dateTo], queryFn: () => api.holidays({ dateFrom, dateTo }) })

/** A month of attendance for the current user, or for one employee when `employeeId` is given (admin). */
export function useMonthAttendance(month: Dayjs, employeeId?: number, enabled = true) {
  const range = monthRange(month)
  return useQuery({
    queryKey: ['attendance', 'month', employeeId ?? 'me', range.dateFrom],
    queryFn: async () =>
      (employeeId
        ? await api.allAttendance({ ...range, employeeId, page: 1, limit: 31 })
        : await api.myAttendance({ ...range, page: 1, limit: 31 })
      ).data,
    enabled,
  })
}

/**
 * Schedule, holidays, approved leave and dates needed to classify the days of `month`
 * for an employee who joined on `joinedAt` (the current user, or `employeeId` for admins).
 */
export function useCalendarContext(month: Dayjs, joinedAt: string | undefined, employeeId?: number) {
  const schedule = useSchedule()
  const { dateFrom, dateTo } = monthRange(month)
  const holidays = useHolidays(dateFrom, dateTo)
  const leaves = useQuery({
    queryKey: ['leaves', 'approved', employeeId ?? 'me', dateFrom],
    queryFn: async () => {
      const filter = { dateFrom, dateTo, status: 'APPROVED' as const, page: 1, limit: 100 }
      return (employeeId ? await api.allLeaves({ ...filter, employeeId }) : await api.myLeaves(filter)).data
    },
  })
  const ctx: CalendarContext = {
    schedule: schedule.data,
    holidays: holidayMap(holidays.data),
    leaves: leaveMap(leaves.data),
    joinDate: joinedAt ? companyTime(joinedAt).format('YYYY-MM-DD') : '9999-12-31',
    today: companyToday(),
  }
  return { ctx, loading: schedule.isPending || holidays.isPending || leaves.isPending }
}
