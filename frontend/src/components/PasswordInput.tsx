import { ThunderboltOutlined } from '@ant-design/icons'
import { App, Button, Input, Space } from 'antd'
import { useState, type ReactNode } from 'react'
import { useT } from '../i18n/preferences'

/** Same rule as the API: 8-64 characters with lower and upper case letters, a number and a symbol. */
// oxlint-disable-next-line react/only-export-components -- the rule belongs next to the input that enforces it
export const STRONG_PASSWORD = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/

// Look-alike characters (0/O, 1/l/I) are left out so a generated password is easy to read out.
const SETS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#$%^&*-_=+?']

const randomIndex = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n

/** A random password with at least one character from every set, from the browser's secure generator. */
// oxlint-disable-next-line react/only-export-components
export function generatePassword(length = 14): string {
  const all = SETS.join('')
  const chars = [...SETS.map((set) => set[randomIndex(set.length)])]
  while (chars.length < length) chars.push(all[randomIndex(all.length)])
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

interface Props {
  id?: string
  value?: string
  onChange?: (value: string) => void
  /** Called with a generated password, e.g. to fill a confirmation field too */
  onGenerate?: (password: string) => void
  prefix?: ReactNode
}

/** Password field with a "Generate" button that fills, reveals and copies a strong password. */
export function PasswordInput({ id, value, onChange, onGenerate, prefix }: Props) {
  const t = useT()
  const { message } = App.useApp()
  const [visible, setVisible] = useState(false)

  const generate = () => {
    const password = generatePassword()
    onChange?.(password)
    onGenerate?.(password)
    setVisible(true)
    navigator.clipboard?.writeText(password).then(
      () => message.success(t.password.copied),
      () => message.info(t.password.generated),
    )
  }

  return (
    <Space.Compact style={{ width: '100%' }}>
      <Input.Password
        id={id}
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        visibilityToggle={{ visible, onVisibleChange: setVisible }}
        autoComplete="new-password"
        prefix={prefix}
      />
      <Button icon={<ThunderboltOutlined />} onClick={generate}>
        {t.password.generate}
      </Button>
    </Space.Compact>
  )
}
