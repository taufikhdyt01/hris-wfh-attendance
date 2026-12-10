import { AttendanceView } from '@app/common';
import { attendanceCsv, csvCell } from './attendance-csv';

describe('csvCell()', () => {
  it('quotes values and escapes embedded quotes', () => {
    expect(csvCell('Budi "B" Santoso')).toBe('"Budi ""B"" Santoso"');
    expect(csvCell(null)).toBe('""');
    expect(csvCell(42)).toBe('"42"');
  });

  it('neutralises spreadsheet formulas from user input', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('@SUM(A1)')).toBe(`"'@SUM(A1)"`);
  });
});

describe('attendanceCsv()', () => {
  it('adds a map link and accuracy for each recorded location', () => {
    const csv = attendanceCsv([
      {
        attendanceDate: '2026-12-10',
        clockInAt: '2026-12-10T02:00:00.000Z',
        clockOutAt: null,
        isLate: false,
        breakMinutes: 0,
        workMinutes: null,
        notes: null,
        clockInLocation: { latitude: -6.2, longitude: 106.8, accuracy: 500 },
        clockOutLocation: null,
      } as unknown as AttendanceView,
    ]);
    const [header, row] = csv.slice(1).split('\r\n');
    expect(header).toContain('"Clock-in Location","Clock-in Accuracy (m)"');
    expect(row).toContain(
      '"https://www.openstreetmap.org/?mlat=-6.2&mlon=106.8#map=17/-6.2/106.8","500","",""',
    );
  });
});
