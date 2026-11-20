// The base page, shown when the app is opened (a moving background behind it, see DotsBackground / GlowBackground): the Honda logo front and center, and below it "Continue with …" for
// each account used on this computer before, and "Add account" (name and contact details, no password).
// Picking an account plays a short transition (the others fade, the chosen one comes forward), then the app opens.
import { useState } from 'react'
import { ChevronRight, Plus, X } from 'lucide-react'
import { useTheme } from './theme'
import { initials, inkFor, removeAccount, saveAccount, signIn, useAccounts } from './profile'
import ProfileForm from './ProfileForm'
import UserName from './UserName'
import GlowBackground from './GlowBackground'
import DotsBackground from './DotsBackground'

// Base page backgrounds being compared: the dot wave (default) or the soft glow (?bg=glow)
const BACKGROUND = new URLSearchParams(window.location.search).get('bg') === 'glow' ? 'glow' : 'dots'

const LEAVE_MS = 1100 // the wave blurs and the card comes forward, then the page fades out; then the app
const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export default function SignInScreen({ overApp = false, onEnter }: {
  /** Shown over the running app (the Honda logo): the app is kept, so its tabs are still there afterwards */
  overApp?: boolean
  /** Called once the chosen account is signed in and the transition has played */
  onEnter?: () => void
} = {}) {
  const accounts = useAccounts()
  // The dot ribbon sits on a white page in either theme, so the base page uses its light colors then
  const themeLight = useTheme() === 'light'
  const light = BACKGROUND === 'dots' || themeLight
  const [adding, setAdding] = useState(false)
  // The account being opened, while the transition plays
  const [leaving, setLeaving] = useState<string | null>(null)
  const showForm = (adding || accounts.length === 0) && !leaving
  const open = (id: string) => {
    if (leaving) return
    if (reducedMotion()) { signIn(id); return onEnter?.() }
    setLeaving(id)
    window.setTimeout(() => { signIn(id); onEnter?.() }, LEAVE_MS)
  }

  return <div className={`sign-in-page ${light ? 'is-light' : 'is-dark'}${BACKGROUND === 'dots' ? ' is-white' : ''}${leaving ? ' is-leaving' : ''}${overApp ? ' is-over-app' : ''}`}>
    {BACKGROUND === 'glow' ? <GlowBackground tone={light ? 'light' : 'dark'} /> : <DotsBackground paused={!!leaving} />}
    <main className="sign-in-main">
      <header className="sign-in-brand">
        <img src="/honda-logo.svg" alt="Honda" onError={e => { e.currentTarget.hidden = true; (e.currentTarget.nextElementSibling as HTMLElement | null)?.removeAttribute('hidden') }} />
        <span hidden className="honda-wordmark">HONDA</span>
        <span className="sign-in-rule" aria-hidden="true" />
        <h1>FCRI Benchmarking Studio</h1>
        <p>Seating benchmark workspace</p>
      </header>

      {showForm ? (
        <div className="sign-in-form sign-in-glass">
          <ProfileForm light={light}
            title={accounts.length ? 'Add an account' : 'Create your account'}
            submitLabel="Continue"
            onSave={p => { const id = saveAccount(p); setAdding(false); open(id) }}
            onCancel={accounts.length ? () => setAdding(false) : undefined} />
        </div>
      ) : <div className="sign-in-options">
        <ul className="sign-in-accounts">
          {accounts.map(a => <li key={a.id} className={leaving === a.id ? 'is-chosen' : ''}>
            <button type="button" className="sign-in-account sign-in-glass" onClick={() => open(a.id)} disabled={!!leaving}>
              <span className="sign-in-avatar" style={{ background: a.color, color: inkFor(a.color), ['--ring' as string]: a.color }}>{initials(a.name)}</span>
              <span className="min-w-0 flex-1 text-left">
                <span className="sign-in-account-name">Continue with <UserName name={a.name} color={a.color} /></span>
                {(a.emails[0] || a.phones[0]) && <span className="sign-in-account-detail">{a.emails[0] || a.phones[0]}</span>}
              </span>
              <ChevronRight className="sign-in-chevron w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
            {!leaving && <button type="button" className="sign-in-remove" aria-label={`Remove ${a.name} from this browser`} title="Remove from this browser"
              onClick={() => { if (confirm(`Remove ${a.name}'s account from this browser?`)) removeAccount(a.id) }}>
              <X className="w-3.5 h-3.5" />
            </button>}
          </li>)}
        </ul>
        <button type="button" className="sign-in-add" onClick={() => setAdding(true)} disabled={!!leaving}>
          <span className="sign-in-add-icon"><Plus className="w-3.5 h-3.5" aria-hidden="true" /></span>Add another account
        </button>
      </div>}
      <p className="sign-in-note">Accounts are saved in this browser only · No password needed</p>
    </main>
  </div>
}
