// Accounts on this computer: name, emails, phones and a color, saved in the browser (no password, nothing on the
// server). The sign-in page lists them ("Continue with …"); the one picked is signed in for this browser tab, so
// opening the app again (a new tab or window) starts at the sign-in page, while reloading keeps you signed in.
import { useSyncExternalStore } from 'react'

export type Profile = { name: string; emails: string[]; phones: string[]; color: string }
export type Account = Profile & { id: string; lastUsed: number }

export const RED = '#c0392b'
export const EMPTY_PROFILE: Profile = { name: '', emails: [], phones: [], color: RED }

const ACCOUNTS_KEY = 'fcri.accounts.v1'
const OLD_PROFILE_KEY = 'fcri.profile.v1' // the single profile saved before accounts existed
const SIGNED_IN_KEY = 'fcri.signedIn' // sessionStorage: the account signed in on this tab
const CHANGED = 'fcri:accounts-changed'
const HEX = /^#[0-9a-f]{6}$/i

const clean = (p: Record<string, unknown>): Profile => ({
  name: String(p.name ?? ''),
  emails: Array.isArray(p.emails) ? p.emails.map(String) : [],
  phones: Array.isArray(p.phones) ? p.phones.map(String) : [],
  color: typeof p.color === 'string' && HEX.test(p.color) ? p.color : RED,
})
const get = (store: Storage, key: string) => { try { return store.getItem(key) } catch { return null } }
const set = (store: Storage, key: string, value: string | null) => {
  try { value == null ? store.removeItem(key) : store.setItem(key, value) } catch { /* storage unavailable */ }
}

let cached: { raw: string | null; accounts: Account[] } = { raw: '\u0000', accounts: [] }
function readAccounts(): Account[] {
  let raw = get(localStorage, ACCOUNTS_KEY)
  // The profile saved before accounts existed becomes the first account
  if (raw == null && get(localStorage, OLD_PROFILE_KEY)) {
    try {
      const old = clean(JSON.parse(get(localStorage, OLD_PROFILE_KEY)!))
      if (old.name) { raw = JSON.stringify([{ ...old, id: newId(), lastUsed: Date.now() }]); set(localStorage, ACCOUNTS_KEY, raw) }
    } catch { /* unreadable: ignore */ }
    set(localStorage, OLD_PROFILE_KEY, null)
  }
  if (raw === cached.raw) return cached.accounts
  let accounts: Account[] = []
  try {
    const list = raw ? JSON.parse(raw) : []
    if (Array.isArray(list)) accounts = list.filter(a => a && typeof a === 'object' && a.id)
      .map(a => ({ ...clean(a), id: String(a.id), lastUsed: Number(a.lastUsed) || 0 }))
      .sort((a, b) => b.lastUsed - a.lastUsed)
  } catch { /* unreadable: no accounts */ }
  cached = { raw, accounts }
  return accounts
}
const writeAccounts = (accounts: Account[]) => { set(localStorage, ACCOUNTS_KEY, JSON.stringify(accounts)); changed() }
const changed = () => window.dispatchEvent(new Event(CHANGED))
const newId = () => `acct_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange)
  window.addEventListener('storage', onChange) // another tab changed the accounts
  return () => { window.removeEventListener(CHANGED, onChange); window.removeEventListener('storage', onChange) }
}
const signedInId = () => get(sessionStorage, SIGNED_IN_KEY)
const readCurrent = () => { const id = signedInId(); return readAccounts().find(a => a.id === id) ?? null }

/** Every account saved on this computer, most recently used first. */
export const useAccounts = () => useSyncExternalStore(subscribe, readAccounts, () => [])
/** The signed-in account, or null on the sign-in page. */
export const useProfile = () => useSyncExternalStore(subscribe, readCurrent, () => null)
/** The signed-in account right now, for code outside React (e.g. noting who started a scrape). */
export const currentProfile = readCurrent

/** Adds an account (no id) or updates one; returns its id. */
export function saveAccount(profile: Profile, id?: string) {
  const accounts = readAccounts()
  const existing = id ? accounts.find(a => a.id === id) : undefined
  const account: Account = { ...profile, id: existing?.id ?? newId(), lastUsed: existing?.lastUsed ?? Date.now() }
  writeAccounts(existing ? accounts.map(a => (a.id === account.id ? account : a)) : [account, ...accounts])
  return account.id
}
export function removeAccount(id: string) {
  writeAccounts(readAccounts().filter(a => a.id !== id))
  if (signedInId() === id) signOut()
}
export function signIn(id: string) {
  writeAccounts(readAccounts().map(a => (a.id === id ? { ...a, lastUsed: Date.now() } : a)))
  set(sessionStorage, SIGNED_IN_KEY, id)
  changed()
}
/** Shows the home screen over the app (the Honda logo, Switch account); the app keeps running underneath, so
 * picking an account returns to it with its tabs as they were. */
export const HOME_SCREEN = 'fcri:home-screen'
export const goToHomeScreen = () => window.dispatchEvent(new Event(HOME_SCREEN))
export function signOut() {
  set(sessionStorage, SIGNED_IN_KEY, null)
  changed()
}

export const initials = (name: string) => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join('')
/** White or near-black text, whichever is easier to read on this color (for initials inside a circle). */
export function inkFor(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.063 ? '#fff' : '#1f1f1f'
}
