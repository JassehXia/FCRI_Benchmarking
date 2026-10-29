import { CircleHelp, Search } from 'lucide-react'
import type { WindowId } from '../../types/workspace'
import { ALL_WINDOWS } from './windowRegistry'

interface CommandPaletteProps {
  isOpen: boolean
  onClose: () => void
  commandSearch: string
  setCommandSearch: (q: string) => void
  onOpenWindow: (id: WindowId, pane?: 1 | 2) => void
  onShowTutorial: () => void
}

export default function CommandPalette({
  isOpen,
  onClose,
  commandSearch,
  setCommandSearch,
  onOpenWindow,
  onShowTutorial,
}: CommandPaletteProps) {
  if (!isOpen) return null

  const filteredWindows = ALL_WINDOWS.filter(w =>
    w.title.toLowerCase().includes(commandSearch.toLowerCase()) ||
    (w.description && w.description.toLowerCase().includes(commandSearch.toLowerCase()))
  )
  const query = commandSearch.trim().toLowerCase()
  const showTutorialItem = !query || 'show tutorial help tour'.includes(query)

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 bg-black/50 backdrop-blur-2xs"
      onClick={onClose}
    >
      <div
        className="bg-slate-950 border border-slate-800 rounded-xl shadow-2xl w-full max-w-lg p-2.5 overflow-hidden text-xs"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 mb-2">
          <Search className="w-3.5 h-3.5 text-slate-500" />
          <input
            autoFocus
            type="text"
            placeholder="Type to switch window, search make/model, or ask copilot..."
            value={commandSearch}
            onChange={e => setCommandSearch(e.target.value)}
            className="w-full bg-transparent text-white focus:outline-none text-xs font-mono"
          />
        </div>
        <div className="max-h-60 overflow-y-auto space-y-1">
          <p className="text-[10px] text-slate-500 uppercase font-mono px-2 py-1">
            Workbench Windows
          </p>
          {filteredWindows.map(win => {
            const { Icon } = win
            return (
              <div
                key={win.id}
                onClick={() => {
                  onOpenWindow(win.id)
                  onClose()
                }}
                className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-900 text-slate-200 hover:text-white cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-3.5 h-3.5 text-blue-400" />
                  <span className="font-medium">{win.title}</span>
                </span>
                <span className="text-[10px] opacity-60 font-mono text-slate-400">Open Window</span>
              </div>
            )
          })}
          {showTutorialItem && (
            <>
              <p className="text-[10px] text-slate-500 uppercase font-mono px-2 py-1">Help</p>
              <div
                onClick={onShowTutorial}
                className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-900 text-slate-200 hover:text-white cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <CircleHelp className="w-3.5 h-3.5 text-blue-400" />
                  <span className="font-medium">Show Tutorial</span>
                </span>
                <span className="text-[10px] opacity-60 font-mono text-slate-400">Walkthrough</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

