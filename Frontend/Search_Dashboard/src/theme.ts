// Workspace theme (dark, the original look, or light, matching the tab views), kept on <html data-theme> and in localStorage.
import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'

const KEY = 'fcri.theme'
const listeners = new Set<() => void>()

function read(): Theme {
  try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark' } catch { return 'dark' }
}

let theme = read()
document.documentElement.dataset.theme = theme

export function setTheme(next: Theme) {
  theme = next
  document.documentElement.dataset.theme = next
  try { localStorage.setItem(KEY, next) } catch { /* private window: theme lasts for this visit only */ }
  listeners.forEach(l => l())
}

export function useTheme() {
  return useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => theme)
}
