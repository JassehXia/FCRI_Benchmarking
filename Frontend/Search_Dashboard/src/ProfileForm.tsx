// The account form (name, emails, phones), shared by the sign-in page ("Add account") and the profile circle's panel
// (edit your account). The color is changed by clicking the circle at the top, which opens a color wheel.
import { useState, type ReactNode, type Ref } from 'react'
import { Palette, Plus, User, X } from 'lucide-react'
import { EMPTY_PROFILE, RED, initials, inkFor, type Profile } from './profile'
import ColorWheel from './ColorWheel'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^[+()\-.\s\d]{7,}$/

export default function ProfileForm({ initial, light, title, subtitle, submitLabel = 'Save', onSave, onCancel, footer, formRef }: {
  initial?: Profile | null
  light: boolean
  title: string
  subtitle?: string
  submitLabel?: string
  onSave: (profile: Profile) => void
  onCancel?: () => void
  /** Extra links at the start of the button row (e.g. Remove, Switch account) */
  footer?: ReactNode
  /** The form element, so the panel can save it when clicked off (form.requestSubmit()) */
  formRef?: Ref<HTMLFormElement>
}) {
  // One empty email and phone line to fill in when there are none yet
  const [draft, setDraft] = useState<Profile>(() => {
    const p = initial ?? EMPTY_PROFILE
    return { ...p, emails: p.emails.length ? [...p.emails] : [''], phones: p.phones.length ? [...p.phones] : [''] }
  })
  const [error, setError] = useState('')
  const [wheelOpen, setWheelOpen] = useState(false)

  const setList = (kind: 'emails' | 'phones', i: number, value: string) =>
    setDraft(d => ({ ...d, [kind]: d[kind].map((v, j) => (j === i ? value : v)) }))
  const addLine = (kind: 'emails' | 'phones') => setDraft(d => ({ ...d, [kind]: [...d[kind], ''] }))
  const removeLine = (kind: 'emails' | 'phones', i: number) =>
    setDraft(d => ({ ...d, [kind]: d[kind].length > 1 ? d[kind].filter((_, j) => j !== i) : [''] }))

  function save(e: React.FormEvent) {
    e.preventDefault()
    const clean: Profile = {
      name: draft.name.trim(),
      emails: draft.emails.map(v => v.trim()).filter(Boolean),
      phones: draft.phones.map(v => v.trim()).filter(Boolean),
      color: draft.color,
    }
    if (!clean.name) return setError('Add your name.')
    const badEmail = clean.emails.find(v => !EMAIL.test(v))
    if (badEmail) return setError(`“${badEmail}” doesn't look like an email address.`)
    const badPhone = clean.phones.find(v => !PHONE.test(v))
    if (badPhone) return setError(`“${badPhone}” doesn't look like a phone number.`)
    onSave(clean)
  }

  const field = 'w-full min-w-0 rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/40'
  const fieldStyle = { fontFamily: 'var(--font-sans)', ...(light ? { background: '#fff', borderColor: '#d4d4d4', color: '#1f1f1f' } : { background: 'rgba(15, 23, 42, 0.8)', borderColor: 'rgba(255,255,255,0.12)', color: '#e2e8f0' }) }
  const muted = light ? '#6b6b6b' : '#94a3b8'
  const labelClass = 'block text-[11px] font-semibold uppercase tracking-wider mb-1.5'

  const list = (kind: 'emails' | 'phones', label: string, type: string, placeholder: string) => <div>
    <span className={labelClass} style={{ color: muted }}>{label}</span>
    <div className="space-y-1.5">
      {draft[kind].map((v, i) => <div key={i} className="flex items-center gap-1.5">
        <input type={type} value={v} onChange={e => setList(kind, i, e.target.value)} placeholder={placeholder}
          aria-label={`${label} ${i + 1}`} className={field} style={fieldStyle} autoComplete={type === 'email' ? 'email' : 'tel'} />
        {(draft[kind].length > 1 || v) && <button type="button" onClick={() => removeLine(kind, i)} aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}
          className="p-1 rounded-md cursor-pointer hover:opacity-70" style={{ color: muted }}><X className="w-3.5 h-3.5" /></button>}
      </div>)}
    </div>
    <button type="button" onClick={() => addLine(kind)} className="mt-1.5 flex items-center gap-1 text-[11px] font-medium cursor-pointer hover:underline" style={{ color: light ? RED : '#fca5a5' }}>
      <Plus className="w-3 h-3" aria-hidden="true" />Add another
    </button>
  </div>

  return <form ref={formRef} onSubmit={save} onChange={() => setError('')} className="space-y-4 text-xs text-left" noValidate>
    <div className="pb-3" style={{ borderBottom: `1px solid ${light ? '#eee' : 'rgba(255,255,255,0.1)'}` }}>
      <div className="flex items-center gap-3">
        {/* The circle is the color control: click it for the color wheel */}
        <button type="button" onClick={() => setWheelOpen(o => !o)} aria-expanded={wheelOpen} aria-label="Change color" title="Change color"
          className="profile-color-button relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold cursor-pointer"
          style={{ background: draft.color, color: inkFor(draft.color) }}>
          {initials(draft.name) || <User className="w-4 h-4" aria-hidden="true" />}
          <span className="profile-color-badge" aria-hidden="true"><Palette className="w-2.5 h-2.5" /></span>
        </button>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-[11px]" style={{ color: muted }}>{wheelOpen ? 'Pick a color, then click the circle again.' : `${subtitle ? `${subtitle} ` : ''}Click the circle to change its color.`}</p>
        </div>
      </div>
      {wheelOpen && <div className="mt-3 rounded-xl p-3" style={{ background: light ? '#f7f7f8' : 'rgba(255,255,255,0.04)' }}>
        <ColorWheel value={draft.color} onChange={color => setDraft(d => ({ ...d, color }))} light={light} />
      </div>}
    </div>
    <div>
      <label className={labelClass} style={{ color: muted }} htmlFor="profile-name">Name</label>
      <input id="profile-name" autoFocus value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
        placeholder="First and last name" className={field} style={fieldStyle} autoComplete="name" />
    </div>
    {list('emails', 'Email', 'email', 'name@example.com')}
    {list('phones', 'Phone', 'tel', '(555) 123-4567')}
    {error && <p role="alert" className="text-[11px] font-medium" style={{ color: light ? RED : '#fca5a5' }}>{error}</p>}
    <div className="flex items-center gap-2 pt-1">
      <div className="mr-auto flex items-center gap-3">{footer}</div>
      {onCancel && <button type="button" onClick={onCancel} className="rounded-lg border px-3 py-1.5 font-medium cursor-pointer"
        style={light ? { borderColor: '#d4d4d4', color: '#333' } : { borderColor: 'rgba(255,255,255,0.15)', color: '#cbd5e1' }}>Cancel</button>}
      <button type="submit" className="rounded-lg px-3 py-1.5 font-semibold cursor-pointer" style={{ background: RED, color: '#fff' }}>{submitLabel}</button>
    </div>
  </form>
}
