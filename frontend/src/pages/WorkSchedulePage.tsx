import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Flex,
  Form,
  Grid,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Row,
  Select,
  Skeleton,
  Table,
  TimePicker,
  Tooltip,
  Typography,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { companyTime } from '../components/format'
import { useState } from 'react'
import { api, errorMessage } from '../api/client'
import { useHolidays, useSchedule } from '../api/queries'
import type { Holiday, WorkSchedule } from '../api/types'
import { PageHeader } from '../components/PageHeader'
import type { Dictionary } from '../i18n/en'
import { useT } from '../i18n/preferences'

/** Monday first, as in an office week; values are 0 = Sunday ... 6 = Saturday. */
const dayOptions = (t: Dictionary) => [1, 2, 3, 4, 5, 6, 0].map((value) => ({ value, label: t.weekdays[value] }))

/** Admin HRD settings: working hours, late tolerance, working days and public holidays. */
export function WorkSchedulePage() {
  const t = useT()
  return (
    <>
      <PageHeader title={t.schedule.title} subtitle={t.schedule.subtitle} />
      <Row gutter={[24, 24]}>
        <Col xs={24} xl={9}>
          <ScheduleForm />
        </Col>
        <Col xs={24} xl={15}>
          <HolidayList />
        </Col>
      </Row>
    </>
  )
}

interface ScheduleFormValues {
  workStartTime: Dayjs
  lateToleranceMinutes: number
  workDays: number[]
}

function ScheduleForm() {
  const t = useT()
  const { message } = App.useApp()
  const queryClient = useQueryClient()
  const schedule = useSchedule()
  const save = useMutation({
    mutationFn: (v: ScheduleFormValues) => api.updateSchedule({ ...v, workStartTime: v.workStartTime.format('HH:mm') }),
    onSuccess: (data: WorkSchedule) => {
      queryClient.setQueryData(['schedule'], data)
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      message.success(t.schedule.saved)
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  return (
    <Card title={t.schedule.workingHours}>
      {schedule.data ? (
        <Form<ScheduleFormValues>
          layout="vertical"
          requiredMark={false}
          initialValues={{ ...schedule.data, workStartTime: dayjs(schedule.data.workStartTime, 'HH:mm') }}
          onFinish={(v) => save.mutate(v)}
        >
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="workStartTime" label={t.schedule.startsAt} rules={[{ required: true }]}>
                <TimePicker format="HH:mm" minuteStep={5} style={{ width: '100%' }} allowClear={false} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="lateToleranceMinutes"
                label={t.schedule.tolerance}
                rules={[{ required: true }]}
                tooltip={t.schedule.toleranceHint}
              >
                <InputNumber min={0} max={240} suffix={t.schedule.minutes} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name="workDays"
            label={t.schedule.workingDays}
            rules={[{ required: true, type: 'array', min: 1, message: t.schedule.workingDaysRequired }]}
            extra={t.schedule.workingDaysHint}
          >
            <Checkbox.Group
              options={dayOptions(t)}
              style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}
            />
          </Form.Item>
          <Flex justify="space-between" align="center">
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {t.schedule.lastUpdated(companyTime(schedule.data.updatedAt).format('D MMM YYYY HH:mm'))}
            </Typography.Text>
            <Button type="primary" htmlType="submit" loading={save.isPending}>
              {t.schedule.saveSchedule}
            </Button>
          </Flex>
        </Form>
      ) : (
        <Skeleton active />
      )}
    </Card>
  )
}

function HolidayList() {
  const t = useT()
  const { message } = App.useApp()
  const queryClient = useQueryClient()
  const wide = Grid.useBreakpoint().md
  const [year, setYear] = useState(dayjs().year())
  const [editing, setEditing] = useState<Holiday | 'new' | null>(null)
  const holidays = useHolidays(`${year}-01-01`, `${year}-12-31`)
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['holidays'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }
  const remove = useMutation({
    mutationFn: api.deleteHoliday,
    onSuccess: () => {
      message.success(t.schedule.removed)
      refresh()
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  const controls = (
    <Flex gap={8}>
      <Select
        value={year}
        onChange={setYear}
        options={[-1, 0, 1].map((d) => ({ value: dayjs().year() + d, label: dayjs().year() + d }))}
        style={{ width: 96 }}
      />
      <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
        {t.schedule.addHoliday}
      </Button>
    </Flex>
  )

  return (
    // On phones the controls move into the body so the card title is not cut off.
    <Card title={t.schedule.holidays} extra={wide && controls} styles={{ body: { padding: 0 } }}>
      {!wide && <div style={{ padding: 16 }}>{controls}</div>}
      <Table<Holiday>
        rowKey="id"
        loading={holidays.isFetching}
        dataSource={holidays.data}
        pagination={false}
        locale={{ emptyText: t.schedule.noHolidays(year) }}
        columns={[
          {
            title: t.common.date,
            dataIndex: 'date',
            width: 180,
            render: (d: string) => dayjs(d).format('ddd, D MMM YYYY'),
          },
          { title: t.schedule.holiday, dataIndex: 'name' },
          {
            title: t.common.actions,
            key: 'actions',
            width: 100,
            render: (_, h) => (
              <Flex gap={4}>
                <Tooltip title={t.common.edit}>
                  <Button
                    type="text"
                    icon={<EditOutlined />}
                    aria-label={`${t.common.edit} ${h.name}`}
                    onClick={() => setEditing(h)}
                  />
                </Tooltip>
                <Popconfirm
                  title={t.schedule.removeTitle}
                  description={t.schedule.removeConfirm(h.name)}
                  okText={t.common.remove}
                  cancelText={t.common.cancel}
                  okButtonProps={{ danger: true }}
                  onConfirm={() => remove.mutateAsync(h.id)}
                >
                  <Button type="text" danger icon={<DeleteOutlined />} aria-label={`${t.common.remove} ${h.name}`} />
                </Popconfirm>
              </Flex>
            ),
          },
        ]}
      />
      {editing && (
        <HolidayModal holiday={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />
      )}
    </Card>
  )
}

function HolidayModal({
  holiday,
  onClose,
  onSaved,
}: {
  holiday: Holiday | null
  onClose: () => void
  onSaved: () => void
}) {
  const { message } = App.useApp()
  const t = useT()
  const [form] = Form.useForm<{ date: Dayjs; name: string }>()
  const save = useMutation({
    mutationFn: ({ date, name }: { date: Dayjs; name: string }) => {
      const input = { date: date.format('YYYY-MM-DD'), name: name.trim() }
      return holiday ? api.updateHoliday(holiday.id, input) : api.createHoliday(input)
    },
    onSuccess: () => {
      message.success(holiday ? t.schedule.updated : t.schedule.added)
      onSaved()
      onClose()
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  return (
    <Modal
      open
      title={holiday ? t.schedule.editHoliday : t.schedule.addHoliday}
      okText={t.common.save}
      cancelText={t.common.cancel}
      onCancel={onClose}
      onOk={() => form.submit()}
      okButtonProps={{ loading: save.isPending }}
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={holiday ? { date: dayjs(holiday.date), name: holiday.name } : undefined}
        onFinish={(v) => save.mutate(v)}
      >
        <Form.Item name="date" label={t.common.date} rules={[{ required: true, message: t.schedule.chooseDate }]}>
          <DatePicker style={{ width: '100%' }} format="ddd, D MMM YYYY" />
        </Form.Item>
        <Form.Item name="name" label={t.schedule.name} rules={[{ required: true, min: 2, max: 100 }]}>
          <Input placeholder={t.schedule.namePlaceholder} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
