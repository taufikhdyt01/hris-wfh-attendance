import { LockOutlined, UserOutlined } from '@ant-design/icons'
import { useMutation } from '@tanstack/react-query'
import { App, Avatar, Button, Card, Col, Descriptions, Flex, Form, Input, Row, Tag, Typography } from 'antd'
import dayjs from 'dayjs'
import { api, errorMessage, TOKEN_KEY } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { PageHeader } from '../components/PageHeader'
import { PasswordInput, STRONG_PASSWORD } from '../components/PasswordInput'
import { useT } from '../i18n/preferences'

interface PasswordForm {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}

export function ProfilePage() {
  const t = useT()
  const { user } = useAuth()
  const { message } = App.useApp()
  const [form] = Form.useForm<PasswordForm>()
  const change = useMutation({
    mutationFn: ({ currentPassword, newPassword }: PasswordForm) => api.changePassword(currentPassword, newPassword),
    onSuccess: ({ accessToken }) => {
      // Other sessions are signed out; keep this one with the token issued for the new password.
      localStorage.setItem(TOKEN_KEY, accessToken)
      message.success(t.profile.changed)
      form.resetFields()
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  if (!user) return null
  return (
    <>
      <PageHeader title={t.profile.title} subtitle={t.profile.subtitle} />
      <Row gutter={[24, 24]}>
        <Col xs={24} lg={14}>
          <Card>
            <Flex align="center" gap={16} style={{ marginBottom: 24 }}>
              <Avatar size={64} icon={<UserOutlined />} style={{ background: '#1d4ed8', flexShrink: 0 }} />
              <div>
                <Typography.Title level={4} style={{ margin: 0 }}>
                  {user.fullName}
                </Typography.Title>
                <Typography.Text type="secondary">
                  {user.position} · {user.department}
                </Typography.Text>
              </div>
            </Flex>
            <Descriptions column={1} bordered size="small">
              <Descriptions.Item label={t.profile.employeeCode}>{user.employeeCode}</Descriptions.Item>
              <Descriptions.Item label={t.app.email}>{user.email}</Descriptions.Item>
              <Descriptions.Item label={t.profile.phone}>{user.phone || '-'}</Descriptions.Item>
              <Descriptions.Item label={t.profile.role}>
                <Tag color={user.role === 'ADMIN' ? 'blue' : 'default'}>{t.roles[user.role]}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t.profile.memberSince}>
                {dayjs(user.createdAt).format('D MMMM YYYY')}
              </Descriptions.Item>
            </Descriptions>
            <Typography.Paragraph type="secondary" style={{ marginTop: 16, marginBottom: 0 }}>
              {t.profile.contactHr}
            </Typography.Paragraph>
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card title={t.profile.changePassword}>
            <Form<PasswordForm> form={form} layout="vertical" requiredMark={false} onFinish={(v) => change.mutate(v)}>
              <Form.Item name="currentPassword" label={t.profile.current} rules={[{ required: true }]}>
                <Input.Password prefix={<LockOutlined />} autoComplete="current-password" />
              </Form.Item>
              <Form.Item
                name="newPassword"
                label={t.profile.new}
                extra={t.password.rule}
                rules={[{ required: true }, { pattern: STRONG_PASSWORD, message: t.password.rule }]}
              >
                <PasswordInput
                  prefix={<LockOutlined />}
                  onGenerate={(password) => form.setFieldValue('confirmPassword', password)}
                />
              </Form.Item>
              <Form.Item
                name="confirmPassword"
                label={t.profile.confirm}
                dependencies={['newPassword']}
                rules={[
                  { required: true },
                  ({ getFieldValue }) => ({
                    validator: (_, value) =>
                      !value || value === getFieldValue('newPassword')
                        ? Promise.resolve()
                        : Promise.reject(new Error(t.profile.mismatch)),
                  }),
                ]}
              >
                <Input.Password prefix={<LockOutlined />} autoComplete="new-password" />
              </Form.Item>
              <Button type="primary" htmlType="submit" block loading={change.isPending}>
                {t.profile.update}
              </Button>
            </Form>
          </Card>
        </Col>
      </Row>
    </>
  )
}
