import { Moon, Sun } from 'lucide-react'
import { setTheme, useTheme } from './theme'

/** Title-bar switch between the dark workspace and the light (white, gray, Honda red) one. */
export default function ThemeToggle() {
  const theme = useTheme()
  const light = theme === 'light'
  return (
    <button
      type="button"
      data-tour="theme-toggle"
      onClick={() => setTheme(light ? 'dark' : 'light')}
      aria-label={light ? 'Switch to dark theme' : 'Switch to light theme'}
      title={light ? 'Switch to dark theme' : 'Switch to light theme'}
      className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 cursor-pointer whitespace-nowrap transition-colors"
    >
      {light ? <Sun className="h-3.5 w-3.5 text-blue-400" /> : <Moon className="h-3.5 w-3.5 text-blue-400" />}
      <span className="tracking-wide">{light ? 'Light' : 'Dark'}</span>
    </button>
  )
}
