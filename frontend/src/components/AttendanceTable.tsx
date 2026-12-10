import { EnvironmentOutlined } from '@ant-design/icons'
import { Flex, Table, Tag, Typography, type TableProps } from 'antd'
import type { Attendance, GeoLocation, Paginated } from '../api/types'
import { useT } from '../i18n/preferences'
import { formatDate, formatMinutes, formatTime, liveDurations } from './format'
import { PhotoPreview } from './PhotoPreview'
import { mapUrl } from './useGeolocation'

/** Small map link for one clock event, with the browser-reported accuracy as a tooltip. */
function MapLink({ location, label }: { location: GeoLocation | null; label: string }) {
  if (!location) return null
  return (
    <a
      href={mapUrl(location)}
      target="_blank"
      rel="noreferrer"
      title={location.accuracy === null ? undefined : `±${location.accuracy} m`}
    >
      <EnvironmentOutlined /> {label}
    </a>
  )
}

interface Props {
  result: Paginated<Attendance> | undefined
  loading: boolean
  showEmployee?: boolean
  onPageChange: (page: number, limit: number) => void
}

/** Read-only attendance list shared by "My attendance" and the admin attendance report. */
export function AttendanceTable({ result, loading, showEmployee, onPageChange }: Props) {
  const t = useT()
  const employeeColumn: NonNullable<TableProps<Attendance>['columns']>[number] = {
    title: t.common.employee,
    key: 'employee',
    render: (_, row) =>
      row.employee ? (
        <Flex vertical>
          <Typography.Text strong>{row.employee.fullName}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.employee.employeeCode} · {row.employee.department}
          </Typography.Text>
        </Flex>
      ) : (
        <Typography.Text type="secondary">{t.common.unknownEmployee}</Typography.Text>
      ),
  }
  const columns: TableProps<Attendance>['columns'] = [
    { title: t.common.date, dataIndex: 'attendanceDate', render: formatDate, width: 140 },
    ...(showEmployee ? [employeeColumn] : []),
    {
      title: t.common.clockIn,
      key: 'clockIn',
      width: 110,
      render: (_, row) => (
        <Flex gap={6} align="center">
          {formatTime(row.clockInAt)}
          {row.isLate && <Tag color="error">{t.common.late}</Tag>}
        </Flex>
      ),
    },
    {
      title: t.common.clockOut,
      key: 'clockOut',
      width: 120,
      render: (_, row) => {
        if (row.clockOutAt) return formatTime(row.clockOutAt)
        if (!row.inProgress) {
          return <Tag color="warning">{t.common.noClockOut}</Tag>
        }
        return liveDurations(row).onBreak ? (
          <Tag color="warning">{t.common.onBreak}</Tag>
        ) : (
          <Tag color="processing">{t.common.working}</Tag>
        )
      },
    },
    {
      title: t.common.break,
      key: 'break',
      responsive: ['md'],
      width: 110,
      render: (_, row) => (row.breaks.length ? `${formatMinutes(row.breakMinutes)} (${row.breaks.length}x)` : '-'),
    },
    { title: t.common.workTime, dataIndex: 'workMinutes', width: 100, render: formatMinutes },
    {
      title: t.common.photos,
      key: 'photos',
      responsive: ['md'],
      width: 130,
      render: (_, row) => (
        <Flex gap={8}>
          <PhotoPreview file={row.clockInPhoto} label={t.common.in} />
          <PhotoPreview file={row.clockOutPhoto} label={t.common.out} />
        </Flex>
      ),
    },
    {
      title: t.common.location,
      key: 'location',
      responsive: ['md'],
      width: 140,
      render: (_, row) =>
        row.clockInLocation || row.clockOutLocation ? (
          <Flex gap={10}>
            <MapLink location={row.clockInLocation} label={t.common.in} />
            <MapLink location={row.clockOutLocation} label={t.common.out} />
          </Flex>
        ) : (
          '-'
        ),
    },
    {
      title: t.common.notes,
      responsive: ['md'],
      dataIndex: 'notes',
      ellipsis: true,
      render: (v: string | null) => v || '-',
    },
  ]

  return (
    <Table<Attendance>
      rowKey="id"
      columns={columns}
      dataSource={result?.data}
      loading={loading}
      scroll={{ x: 1140 }}
      pagination={{
        current: result?.page ?? 1,
        pageSize: result?.limit ?? 10,
        total: result?.total ?? 0,
        showSizeChanger: true,
        showTotal: (total) => t.common.records(total),
        onChange: onPageChange,
      }}
    />
  )
}
