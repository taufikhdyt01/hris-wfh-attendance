import dayjs from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'
import type { Attendance } from '../api/types'

dayjs.extend(utc)
dayjs.extend(timezone)

/** Company time zone; must match the backend's APP_TIMEZONE, which decides dates and lateness. */
export const APP_TIMEZONE: string = import.meta.env.VITE_APP_TIMEZONE || 'Asia/Jakarta'

/** A moment (or now) on the company clock, whatever time zone the browser is in. */
export const companyTime = (value?: string | Date) => dayjs(value).tz(APP_TIMEZONE)

/** Today's date (YYYY-MM-DD) on the company clock. */
export const companyToday = () => companyTime().format('YYYY-MM-DD')

export const formatDate = (value: string) => dayjs(value).format('ddd, D MMM YYYY')
export const formatTime = (value: string | null | undefined) => (value ? companyTime(value).format('HH:mm') : '-')

let duration = (hours: number, minutes: string) => `${hours}h ${minutes}m`

/** Set by the preferences provider so durations follow the chosen language. */
export const setDurationFormat = (format: typeof duration) => {
  duration = format
}

/** "8h 05m" (English) or "8j 05m" (Indonesian) */
export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return '-'
  return duration(Math.floor(minutes / 60), String(minutes % 60).padStart(2, '0'))
}

/** Break and net work time up to `now`, so the numbers keep ticking while the day is in progress. */
export function liveDurations(record: Attendance, now = dayjs()) {
  // The browser clock can trail the server by a few seconds; never let that show negative durations.
  const latest = [record.clockInAt, ...record.breaks.flatMap((b) => [b.startedAt, b.endedAt ?? b.startedAt])].reduce(
    (max, t) => (dayjs(t).isAfter(max) ? dayjs(t) : max),
    now,
  )
  const end = record.clockOutAt ? dayjs(record.clockOutAt) : latest
  const breakMs = record.breaks.reduce(
    (sum, b) => sum + (b.endedAt ? dayjs(b.endedAt) : end).diff(dayjs(b.startedAt)),
    0,
  )
  return {
    breakMinutes: Math.floor(breakMs / 60_000),
    workMinutes: Math.max(0, Math.floor((end.diff(dayjs(record.clockInAt)) - breakMs) / 60_000)),
    onBreak: !record.clockOutAt && record.breaks.some((b) => !b.endedAt),
  }
}
