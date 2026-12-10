import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  App,
  AutoComplete,
  Button,
  Card,
  Col,
  Flex,
  Form,
  Input,
  Modal,
  Popconfirm,
  Row,
  Select,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  type TableProps,
} from 'antd'
import { useState } from 'react'
import { api, errorMessage } from '../api/client'
import type { Employee, EmployeeInput, Role } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { PageHeader } from '../components/PageHeader'
import { PasswordInput, STRONG_PASSWORD } from '../components/PasswordInput'
import type { Dictionary } from '../i18n/en'
import { useT } from '../i18n/preferences'

const roleOptions = (t: Dictionary) => [
  { value: 'EMPLOYEE', label: t.roles.EMPLOYEE },
  { value: 'ADMIN', label: t.roles.ADMIN },
]

export function EmployeesPage() {
  const t = useT()
  const { user } = useAuth()
  const { message } = App.useApp()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<Role>()
  const [position, setPosition] = useState<string>()
  const [department, setDepartment] = useState<string>()
  const [paging, setPaging] = useState({ page: 1, limit: 10 })
  const [editing, setEditing] = useState<Employee | 'new' | null>(null)
  const params = { ...paging, search: search || undefined, role, position, department }
  const fieldOptions = useQuery({ queryKey: ['employees', 'field-options'], queryFn: api.employeeFieldOptions })
  /** Every filter change starts again from the first page. */
  const filterBy =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setPaging((p) => ({ ...p, page: 1 }))
    }

  const list = useQuery({
    queryKey: ['employees', params],
    queryFn: () => api.employees(params),
    placeholderData: keepPreviousData,
  })

  const remove = useMutation({
    mutationFn: api.deleteEmployee,
    onSuccess: () => {
      message.success(t.employees.deleted)
      queryClient.invalidateQueries({ queryKey: ['employees'] })
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  const columns: TableProps<Employee>['columns'] = [
    { title: t.employees.code, dataIndex: 'employeeCode', width: 100 },
    {
      title: t.common.employee,
      key: 'name',
      render: (_, e) => (
        <Flex vertical>
          <Typography.Text strong>{e.fullName}</Typography.Text>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {e.email}
          </Typography.Text>
        </Flex>
      ),
    },
    {
      title: t.employees.position,
      key: 'position',
      responsive: ['md'],
      render: (_, e) => (
        <Flex vertical>
          <span>{e.position}</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {e.department}
          </Typography.Text>
        </Flex>
      ),
    },
    {
      title: t.employees.phone,
      responsive: ['md'],
      dataIndex: 'phone',
      render: (v: string | null) => v || '-',
      width: 140,
    },
    {
      title: t.employees.role,
      dataIndex: 'role',
      width: 110,
      render: (r: Role) => <Tag color={r === 'ADMIN' ? 'blue' : 'default'}>{t.roles[r]}</Tag>,
    },
    {
      title: t.common.status,
      dataIndex: 'isActive',
      width: 90,
      render: (active: boolean) => (
        <Tag color={active ? 'success' : 'error'}>{active ? t.employees.active : t.employees.inactive}</Tag>
      ),
    },
    {
      title: t.common.actions,
      key: 'actions',
      width: 100,
      fixed: 'right',
      render: (_, e) => (
        <Flex gap={4}>
          <Tooltip title={t.common.edit}>
            <Button
              type="text"
              icon={<EditOutlined />}
              aria-label={t.employees.editAria(e.fullName)}
              onClick={() => setEditing(e)}
            />
          </Tooltip>
          <Popconfirm
            title={t.employees.deleteTitle}
            description={t.employees.deleteConfirm(e.fullName)}
            okText={t.common.delete}
            cancelText={t.common.cancel}
            okButtonProps={{ danger: true }}
            onConfirm={() => remove.mutateAsync(e.id)}
            disabled={e.id === user?.id}
          >
            <Tooltip title={e.id === user?.id ? t.employees.cannotDeleteSelf : t.common.delete}>
              <Button
                type="text"
                danger
                icon={<DeleteOutlined />}
                aria-label={t.employees.deleteAria(e.fullName)}
                disabled={e.id === user?.id}
              />
            </Tooltip>
          </Popconfirm>
        </Flex>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title={t.employees.title}
        subtitle={t.employees.subtitle}
        extra={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing('new')}>
            {t.employees.add}
          </Button>
        }
      />
      <Card styles={{ body: { padding: 0 } }}>
        <Flex gap={12} wrap style={{ padding: 16 }}>
          <Input.Search
            allowClear
            placeholder={t.employees.search}
            style={{ maxWidth: 320 }}
            onSearch={(value) => {
              setSearch(value.trim())
              setPaging((p) => ({ ...p, page: 1 }))
            }}
          />
          <Select
            allowClear
            placeholder={t.employees.allRoles}
            style={{ width: 160 }}
            options={roleOptions(t)}
            value={role}
            onChange={filterBy(setRole)}
          />
          <Select
            allowClear
            showSearch
            placeholder={t.employees.allPositions}
            style={{ width: 200 }}
            options={suggestions(fieldOptions.data?.positions)}
            value={position}
            onChange={filterBy(setPosition)}
          />
          <Select
            allowClear
            showSearch
            placeholder={t.employees.allDepartments}
            style={{ width: 200 }}
            options={suggestions(fieldOptions.data?.departments)}
            value={department}
            onChange={filterBy(setDepartment)}
          />
        </Flex>
        <Table<Employee>
          rowKey="id"
          columns={columns}
          dataSource={list.data?.data}
          loading={list.isFetching}
          scroll={{ x: 900 }}
          pagination={{
            current: list.data?.page ?? 1,
            pageSize: list.data?.limit ?? 10,
            total: list.data?.total ?? 0,
            showSizeChanger: true,
            showTotal: (total) => t.employees.count(total),
            onChange: (page, limit) => setPaging({ page, limit }),
          }}
        />
      </Card>
      {editing && (
        <EmployeeFormModal
          employee={editing === 'new' ? null : editing}
          isSelf={editing !== 'new' && editing.id === user?.id}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

function EmployeeFormModal({
  employee,
  isSelf,
  onClose,
}: {
  employee: Employee | null
  isSelf: boolean
  onClose: () => void
}) {
  const t = useT()
  const [form] = Form.useForm<EmployeeInput>()
  const { message } = App.useApp()
  const queryClient = useQueryClient()

  // Existing positions and departments, so the same names are reused instead of retyped.
  const fieldOptions = useQuery({ queryKey: ['employees', 'field-options'], queryFn: api.employeeFieldOptions })

  const save = useMutation({
    mutationFn: (values: EmployeeInput) => {
      const input = { ...values, phone: values.phone?.trim() || null, password: values.password || undefined }
      return employee ? api.updateEmployee(employee.id, input) : api.createEmployee(input)
    },
    onSuccess: () => {
      message.success(employee ? t.employees.updated : t.employees.added)
      queryClient.invalidateQueries({ queryKey: ['employees'] })
      onClose()
    },
    onError: (err) => message.error(errorMessage(err)),
  })

  return (
    <Modal
      open
      title={employee ? t.employees.editTitle(employee.fullName) : t.employees.add}
      okText={employee ? t.employees.saveChanges : t.employees.add}
      cancelText={t.common.cancel}
      onCancel={onClose}
      onOk={() => form.submit()}
      okButtonProps={{ loading: save.isPending }}
      width={640}
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark="optional"
        initialValues={employee ?? { role: 'EMPLOYEE', isActive: true }}
        onFinish={(values) => save.mutate(values)}
      >
        <Row gutter={16}>
          <Col xs={24} sm={10}>
            <Form.Item
              name="employeeCode"
              label={t.employees.employeeCode}
              normalize={(v: string) => v?.toUpperCase()}
              rules={[
                { required: true, message: t.employees.codeRequired },
                { pattern: /^[A-Z0-9-]{3,20}$/, message: t.employees.codeFormat },
              ]}
            >
              <Input placeholder="EMP002" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={14}>
            <Form.Item name="fullName" label={t.employees.fullName} rules={[{ required: true, min: 2, max: 100 }]}>
              <Input placeholder="Siti Aminah" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="email" label={t.app.email} rules={[{ required: true, type: 'email', max: 100 }]}>
              <Input placeholder="name@company.com" autoComplete="off" />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item
              name="password"
              label={t.app.password}
              extra={employee ? `${t.employees.keepPassword}. ${t.password.rule}.` : t.password.rule}
              rules={[
                { required: !employee, message: t.employees.passwordRequired },
                { pattern: STRONG_PASSWORD, message: t.password.rule },
              ]}
            >
              <PasswordInput />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="position" label={t.employees.position} rules={[{ required: true, min: 2, max: 100 }]}>
              <AutoComplete
                options={suggestions(fieldOptions.data?.positions)}
                filterOption={matches}
                placeholder="Software Engineer"
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item name="department" label={t.employees.department} rules={[{ required: true, min: 2, max: 100 }]}>
              <AutoComplete
                options={suggestions(fieldOptions.data?.departments)}
                filterOption={matches}
                placeholder="Information Technology"
              />
            </Form.Item>
          </Col>
          <Col xs={24} sm={12}>
            <Form.Item
              name="phone"
              label={t.employees.phone}
              rules={[{ pattern: /^\+?[0-9\s-]{8,20}$/, message: t.employees.phoneFormat }]}
            >
              <Input placeholder="0812 3456 7890" />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item name="role" label={t.employees.role} rules={[{ required: true }]}>
              <Select options={roleOptions(t)} disabled={isSelf} />
            </Form.Item>
          </Col>
          <Col xs={12} sm={6}>
            <Form.Item name="isActive" label={t.employees.active} valuePropName="checked">
              <Switch disabled={isSelf} />
            </Form.Item>
          </Col>
        </Row>
      </Form>
    </Modal>
  )
}

const suggestions = (values: string[] | undefined) => values?.map((value) => ({ value }))

/** Case-insensitive "contains" match for AutoComplete suggestions. */
const matches = (input: string, option?: { value: string }) =>
  !!option?.value.toLowerCase().includes(input.trim().toLowerCase())
