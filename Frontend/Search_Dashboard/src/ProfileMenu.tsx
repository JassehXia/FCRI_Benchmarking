// Profile: a circle in the top-right corner of the title bar (after Slides), in the signed-in account's color with its
// initials. Click it to edit the account (name, color, emails, phones), switch to another account or remove it.
// Edits save with Save, or by clicking anywhere off the panel; Cancel or Escape leaves them unsaved.
// Accounts are saved in this browser only (see profile.ts).
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { User } from 'lucide-react'
import { useTheme } from './theme'
import { goToHomeScreen, initials, inkFor, removeAccount, saveAccount, useProfile } from './profile'
import ProfileForm from './ProfileForm'

export default function ProfileMenu() {
  const profile = useProfile()
  const light = useTheme() === 'light'
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Saves the edits the way Save does: closes when they are valid, stays open showing what to fix when not
  const saveAndClose = () => formRef.current?.requestSubmit()
  const [anchor, setAnchor] = useState({ top: 0, right: 0 })

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (r) setAnchor({ top: r.bottom + 8, right: Math.max(16, window.innerWidth - r.right) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])
  useEffect(() => {
    if (!open) return
    // Clicking off the panel saves the edits
    const close = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !panelRef.current?.contains(t)) saveAndClose() }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])

  if (!profile) return null
  const muted = light ? '#6b6b6b' : '#94a3b8'
  const link = 'text-[11px] cursor-pointer hover:underline'

  return <div ref={ref} className="relative">
    <button type="button" data-tour="profile-button" onClick={() => (open ? saveAndClose() : setOpen(true))} aria-expanded={open} aria-label={`Profile: ${profile.name}`} title={profile.name}
      className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold cursor-pointer transition-all border shadow-xs"
      style={{ background: profile.color, borderColor: profile.color, color: inkFor(profile.color) }}>
      {initials(profile.name) || <User className="w-3.5 h-3.5" aria-hidden="true" />}
    </button>
    {open && createPortal(<div ref={panelRef} role="dialog" aria-label="Profile"
      className="fixed w-[min(320px,calc(100vw-32px))] max-h-[80vh] overflow-auto rounded-xl p-4 shadow-2xl z-[1000]"
      style={{ top: anchor.top, right: anchor.right, ...(light
        ? { background: '#fff', border: '1px solid #e5e5e5', boxShadow: '0 20px 40px -15px rgba(0,0,0,0.2)', color: '#1f1f1f' }
        : { background: 'rgba(10, 15, 29, 0.95)', backdropFilter: 'blur(16px)', border: '1px solid rgba(255,255,255,0.12)', boxShadow: '0 20px 40px -15px rgba(0,0,0,0.7)', color: '#e2e8f0' }) }}>
      <ProfileForm key={profile.id} formRef={formRef} initial={profile} light={light} title="Your profile" subtitle="Saved in this browser only."
        onSave={p => { saveAccount(p, profile.id); setOpen(false) }} onCancel={() => setOpen(false)}
        footer={<>
          <button type="button" className={link} style={{ color: muted }} onClick={() => { setOpen(false); goToHomeScreen() }}>Switch account</button>
          <button type="button" className={link} style={{ color: muted }}
            onClick={() => { if (confirm(`Remove ${profile.name}'s account from this browser?`)) { setOpen(false); removeAccount(profile.id) } }}>Remove</button>
        </>} />
    </div>, document.body)}
  </div>
}
