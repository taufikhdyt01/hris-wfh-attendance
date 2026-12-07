import { Typography } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { APP_TIMEZONE } from './format'

/** Current time, refreshed every `intervalMs`. */
// oxlint-disable-next-line react/only-export-components -- tiny hook shared with LiveClock
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(dayjs())
  useEffect(() => {
    const id = setInterval(() => setNow(dayjs()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

/** Ticking clock; the recorded attendance time always comes from the server. */
export function LiveClock() {
  const now = useNow()
  return (
    <div>
      <Typography.Text type="secondary">{now.tz(APP_TIMEZONE).format('dddd, D MMMM YYYY')}</Typography.Text>
      <div style={{ fontSize: 36, fontWeight: 600, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
        {now.tz(APP_TIMEZONE).format('HH:mm:ss')}
      </div>
    </div>
  )
}
