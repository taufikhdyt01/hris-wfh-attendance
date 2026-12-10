import { AttendanceView, GeoLocation, localDateTime } from '@app/common';

const BOM = String.fromCharCode(0xfeff);

const HEADERS = [
  'Date',
  'Employee Code',
  'Employee Name',
  'Department',
  'Clock In',
  'Clock Out',
  'Late',
  'Break (minutes)',
  'Work (minutes)',
  'Clock-in Location',
  'Clock-in Accuracy (m)',
  'Clock-out Location',
  'Clock-out Accuracy (m)',
  'Notes',
];

/** OpenStreetMap link, so the sheet opens the spot with one click. */
const mapUrl = (location: GeoLocation | null) =>
  location
    ? `https://www.openstreetmap.org/?mlat=${location.latitude}&mlon=${location.longitude}#map=17/${location.latitude}/${location.longitude}`
    : '';

/** Quotes every cell and defuses spreadsheet formulas (=, +, -, @) coming from user input. */
export function csvCell(
  value: string | number | boolean | null | undefined,
): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** UTF-8 CSV with BOM so Excel opens names and notes correctly. */
export function attendanceCsv(rows: AttendanceView[]): string {
  const lines = rows.map((a) =>
    [
      a.attendanceDate,
      a.employee?.employeeCode,
      a.employee?.fullName,
      a.employee?.department,
      localDateTime(a.clockInAt),
      a.clockOutAt ? localDateTime(a.clockOutAt) : '',
      a.isLate ? 'Yes' : 'No',
      a.breakMinutes,
      a.workMinutes ?? '',
      mapUrl(a.clockInLocation),
      a.clockInLocation?.accuracy,
      mapUrl(a.clockOutLocation),
      a.clockOutLocation?.accuracy,
      a.notes,
    ]
      .map(csvCell)
      .join(','),
  );
  return `${BOM}${[HEADERS.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`;
}
