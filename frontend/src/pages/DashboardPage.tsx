import {
  ArrowRightOutlined,
  ClockCircleOutlined,
  CoffeeOutlined,
  LoginOutlined,
  SolutionOutlined,
  TeamOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, Avatar, Button, Card, Col, Flex, Grid, Row, Statistic, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { useCalendarContext, useMonthAttendance } from '../api/queries'
import { useAuth } from '../auth/AuthContext'
import { summarizeMonth } from '../components/attendance-status'
import { AttendanceTrend } from '../components/AttendanceTrend'
import { companyToday, formatDate, formatMinutes, formatTime } from '../components/format'
import { MonthSummaryCard } from '../components/MonthSummaryCard'
import { PageHeader } from '../components/PageHeader'
import { SimpleList } from '../components/SimpleList'
import { TimeClockCard } from '../components/TimeClockCard'
import { useT } from '../i18n/preferences'

export function DashboardPage() {
  const t = useT()
  const { user } = useAuth()
  const isAdmin = user?.role === 'ADMIN'
  return (
    <>
      <PageHeader
        title={t.dashboard.greeting(dayjs().hour(), user?.fullName.split(' ')[0] ?? '')}
        subtitle={isAdmin ? t.dashboard.teamSubtitle : t.dashboard.mySubtitle}
      />
      <Flex vertical gap={24}>
        {isAdmin ? <TeamOverview /> : <MyOverview />}
      </Flex>
    </>
  )
}

function MyOverview() {
  const t = useT()
  const { user } = useAuth()
  const month = dayjs()
  const today = companyToday()
  const records = useMonthAttendance(month)
  const { ctx, loading } = useCalendarContext(month, user?.createdAt)
  const summary = summarizeMonth(month, records.data ?? [], ctx)
  const recent = (records.data ?? []).slice(0, 5)

  return (
    <>
      <Row gutter={[24, 24]}>
        <Col xs={24} xl={14}>
          <TimeClockCard />
        </Col>
        <Col xs={24} xl={10}>
          <MonthSummaryCard
            title={t.summary.thisMonth(month.format('MMMM'))}
            summary={summary}
            loading={records.isPending || loading}
          />
        </Col>
      </Row>
      <Card
        title={t.dashboard.recent}
        extra={
          <Link to="/attendance">
            {t.dashboard.viewCalendar} <ArrowRightOutlined />
          </Link>
        }
      >
        <SimpleList
          items={recent}
          loading={records.isPending}
          empty={t.dashboard.noAttendanceMonth}
          rowKey={(r) => r.id}
          title={(r) => formatDate(r.attendanceDate)}
          description={(r) => {
            const out = r.clockOutAt
              ? formatTime(r.clockOutAt)
              : r.attendanceDate === today
                ? t.dashboard.inProgress
                : t.dashboard.noClockOut
            return `${formatTime(r.clockInAt)} – ${out} · ${t.dashboard.breakOf(formatMinutes(r.breakMinutes))}`
          }}
          extra={(r) => (
            <Flex gap={8} align="center">
              {r.isLate && <Tag color="error">{t.common.late}</Tag>}
              <Typography.Text strong>{formatMinutes(r.workMinutes)}</Typography.Text>
            </Flex>
          )}
        />
      </Card>
    </>
  )
}

function TeamOverview() {
  const t = useT()
  const dashboard = useQuery({ queryKey: ['dashboard', 'admin'], queryFn: api.adminDashboard, refetchInterval: 60_000 })
  const d = dashboard.data
  const compact = !Grid.useBreakpoint().md
  const stats = [
    { title: t.dashboard.activeEmployees, value: d?.totalEmployees, icon: <TeamOutlined />, color: '#1d4ed8' },
    { title: t.dashboard.clockedIn, value: d?.clockedIn, icon: <LoginOutlined />, color: '#16a34a' },
    { title: t.dashboard.onBreak, value: d?.onBreak, icon: <CoffeeOutlined />, color: '#d97706' },
    { title: t.dashboard.late, value: d?.late, icon: <WarningOutlined />, color: '#dc2626' },
    { title: t.dashboard.notClockedIn, value: d?.notClockedIn.length, icon: <ClockCircleOutlined />, color: '#64748b' },
    { title: t.dashboard.onLeave, value: d?.onLeave.length, icon: <SolutionOutlined />, color: '#0891b2' },
  ]

  return (
    <>
      {d && d.pendingLeaves + d.pendingCorrections > 0 && (
        <Alert
          type="warning"
          showIcon
          title={t.dashboard.pendingTitle(d.pendingLeaves + d.pendingCorrections)}
          description={t.dashboard.pendingDetail(d.pendingLeaves, d.pendingCorrections)}
          action={
            <Link to="/admin/approvals">
              <Button size="small" type="primary">
                {t.dashboard.review}
              </Button>
            </Link>
          }
        />
      )}
      {d && !d.isWorkday && (
        <Alert
          type="info"
          showIcon
          title={d.holiday ? t.dashboard.holidayToday(d.holiday) : t.dashboard.notWorkday}
          description={t.dashboard.notWorkdayDetail}
        />
      )}
      <Row gutter={[16, 16]}>
        {stats.map((s) => (
          <Col key={s.title} xs={12} md={8} xl={4}>
            <Card loading={dashboard.isPending} size={compact ? 'small' : undefined} style={{ height: '100%' }}>
              <Flex align="center" gap={compact ? 10 : 16}>
                <Avatar size={compact ? 36 : 44} icon={s.icon} style={{ background: `${s.color}1a`, color: s.color }} />
                <Statistic title={s.title} value={s.value ?? 0} />
              </Flex>
            </Card>
          </Col>
        ))}
      </Row>
      <Row gutter={[24, 24]}>
        <Col xs={24} xl={14}>
          <TimeClockCard />
        </Col>
        <Col xs={24} xl={10}>
          <Card title={t.dashboard.trend} loading={dashboard.isPending} style={{ height: '100%' }}>
            {d && <AttendanceTrend trend={d.trend} total={d.totalEmployees} />}
          </Card>
        </Col>
      </Row>
      <Row gutter={[24, 24]}>
        <Col xs={24} lg={10}>
          <Card title={t.dashboard.notClockedInYet} loading={dashboard.isPending}>
            <SimpleList
              items={d?.notClockedIn}
              empty={t.dashboard.everyoneIn}
              rowKey={(e) => e.id}
              title={(e) => e.fullName}
              description={(e) => `${e.employeeCode} · ${e.department}`}
            />
            {!!d?.onLeave.length && (
              <>
                <Typography.Title level={5} style={{ marginTop: 16 }}>
                  {t.dashboard.onLeaveToday}
                </Typography.Title>
                <SimpleList
                  items={d.onLeave}
                  empty=""
                  rowKey={(l) => l.id}
                  title={(l) => l.employee?.fullName ?? t.common.unknownEmployee}
                  description={(l) => t.dashboard.leaveUntil(t.leaveType[l.type], dayjs(l.endDate).format('D MMM'))}
                />
              </>
            )}
          </Card>
        </Col>
        <Col xs={24} lg={14}>
          <Card
            title={t.dashboard.todaysAttendance}
            loading={dashboard.isPending}
            extra={
              <Link to="/admin/attendance">
                {t.dashboard.fullReport} <ArrowRightOutlined />
              </Link>
            }
          >
            <SimpleList
              items={d?.today}
              empty={t.dashboard.nobodyIn}
              rowKey={(r) => r.id}
              title={(r) => r.employee?.fullName ?? t.common.unknownEmployee}
              description={(r) => (
                <>
                  {t.dashboard.inAt(formatTime(r.clockInAt))} {r.isLate && <Tag color="error">{t.common.late}</Tag>}
                </>
              )}
              extra={(r) =>
                r.clockOutAt ? (
                  <Tag color="success">{t.dashboard.outAt(formatTime(r.clockOutAt))}</Tag>
                ) : r.breaks.some((b) => !b.endedAt) ? (
                  <Tag color="warning">{t.common.onBreak}</Tag>
                ) : (
                  <Tag color="processing">{t.common.working}</Tag>
                )
              }
            />
          </Card>
        </Col>
      </Row>
    </>
  )
}
