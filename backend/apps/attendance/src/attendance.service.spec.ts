import { calendarDate, isLateAt } from '@app/common';
import { Attendance } from './attendance.entity';
import { summarize } from './attendance.service';

const at = (iso: string) => new Date(iso);

describe('calendarDate()', () => {
  it('uses the company time zone (Asia/Jakarta, UTC+7), not UTC', () => {
    expect(calendarDate(at('2026-12-04T16:59:59Z'))).toBe('2026-12-04');
    expect(calendarDate(at('2026-12-04T17:00:00Z'))).toBe('2026-12-05');
  });
});

describe('isLateAt()', () => {
  it('compares local clock-in time with start time plus tolerance', () => {
    // 09:10 Jakarta = 02:10 UTC
    expect(isLateAt(at('2026-12-04T02:10:00Z'), '09:00', 15)).toBe(false);
    expect(isLateAt(at('2026-12-04T02:16:00Z'), '09:00', 15)).toBe(true);
    expect(isLateAt(at('2026-12-04T02:00:59Z'), '09:00', 0)).toBe(false);
  });
});

describe('summarize()', () => {
  const base = {
    attendanceDate: '2026-12-04',
    clockInAt: at('2026-12-04T02:00:00Z'),
  } as Attendance;

  it('subtracts closed breaks from the working time', () => {
    const view = summarize({
      ...base,
      clockOutAt: at('2026-12-04T11:00:00Z'),
      breaks: [
        {
          id: 1,
          attendanceId: 1,
          startedAt: at('2026-12-04T05:00:00Z'),
          endedAt: at('2026-12-04T05:45:00Z'),
        },
        {
          id: 2,
          attendanceId: 1,
          startedAt: at('2026-12-04T08:00:00Z'),
          endedAt: at('2026-12-04T08:15:00Z'),
        },
      ],
    } as Attendance);
    expect(view.breakMinutes).toBe(60);
    expect(view.workMinutes).toBe(8 * 60);
  });

  it('counts an open break until now and leaves work time empty before clock-out', () => {
    const view = summarize(
      {
        ...base,
        clockOutAt: null,
        breaks: [
          {
            id: 1,
            attendanceId: 1,
            startedAt: at('2026-12-04T05:00:00Z'),
            endedAt: null,
          },
        ],
      } as Attendance,
      at('2026-12-04T05:20:00Z'),
    );
    expect(view.breakMinutes).toBe(20);
    expect(view.workMinutes).toBeNull();
  });

  it('does not keep counting an open break on a past day without clock-out', () => {
    const view = summarize(
      {
        ...base,
        clockOutAt: null,
        breaks: [
          {
            id: 1,
            attendanceId: 1,
            startedAt: at('2026-12-04T05:00:00Z'),
            endedAt: null,
          },
        ],
      } as Attendance,
      at('2026-12-07T05:00:00Z'),
    );
    expect(view.breakMinutes).toBe(0);
  });
});
