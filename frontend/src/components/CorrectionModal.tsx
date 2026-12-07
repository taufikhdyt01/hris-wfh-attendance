import { useMutation, useQueryClient } from '@tanstack/react-query'
import { App, Form, Input, Modal, TimePicker, Typography } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { api, errorMessage } from '../api/client'
import type { Attendance } from '../api/types'
import { useT } from '../i18n/preferences'
import { APP_TIMEZONE, formatDate, formatTime } from './format'

interface Values {
  time: Dayjs
  reason: string
}

/** Asks admin HRD to fill in the clock-out an employee forgot on a past day. */
export function CorrectionModal({ record, onClose }: { record: Attendance; onClose: () => void }) {
  const t = useT()
  const { message } = App.useApp()
  const queryClient = useQueryClient()
  const [form] = Form.useForm<Values>()
  const submit = useMutation({
    mutationFn: ({ time, reason }: Values) => {
      const clockOut = dayjs.tz(`${record.attendanceDate} ${time.format('HH:mm')}`, APP_TIMEZONE)
      // A clock-out earlier than the clock-in on the same date means the shift ran past midnight.
      const at = clockOut.isAfter(record.clockInAt) ? clockOut : clockOut.add(1, 'day')
      return api.createCorrection({ attendanceId: record.id, clockOutAt: at.toISOString(), reason: reason.trim() })
    },
    onSuccess: () => {
      message.success(t.correction.sent)
      queryClient.invalidateQueries({ queryKey: ['corrections'] })
      onClose()
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  return (
    <Modal
      open
      title={t.correction.title}
      okText={t.common.sendRequest}
      cancelText={t.common.cancel}
      onCancel={onClose}
      onOk={() => form.submit()}
      okButtonProps={{ loading: submit.isPending }}
    >
      <Typography.Paragraph type="secondary">
        {t.correction.intro(formatDate(record.attendanceDate), formatTime(record.clockInAt))}
      </Typography.Paragraph>
      <Form form={form} layout="vertical" requiredMark={false} onFinish={(v) => submit.mutate(v)}>
        <Form.Item name="time" label={t.correction.time} rules={[{ required: true, message: t.correction.chooseTime }]}>
          <TimePicker format="HH:mm" minuteStep={5} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="reason" label={t.common.reason} rules={[{ required: true, min: 5, max: 500 }]}>
          <Input.TextArea rows={3} showCount maxLength={500} placeholder={t.correction.placeholder} />
        </Form.Item>
      </Form>
    </Modal>
  )
}
