import { X, Columns2 } from 'lucide-react'
import type { WindowId } from '../../types/workspace'
import { ALL_WINDOWS } from '../workspace/windowRegistry'

interface ExplorerSidebarProps {
  openTabsPane1: WindowId[]
  openTabsPane2: WindowId[]
  splitMode: 'none' | 'horizontal' | 'vertical'
  onOpenWindow: (windowId: WindowId, pane?: 1 | 2, split?: boolean) => void
  onOpenAllWindows: (pane?: 1 | 2) => void
  onClose: () => void
  totalRows?: number
  totalMakes?: number
}

export default function ExplorerSidebar({
  openTabsPane1,
  openTabsPane2,
  splitMode,
  onOpenWindow,
  onOpenAllWindows,
  onClose,
  totalRows,
  totalMakes,
}: ExplorerSidebarProps) {
  return (
    <div className="h-full flex flex-col text-xs select-none bg-slate-950 text-slate-300">
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 font-semibold text-slate-200 uppercase tracking-wider text-[11px] font-mono flex items-center justify-between">
        <span>Workbench Windows</span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => onOpenAllWindows(1)}
            className="text-[10px] text-blue-400 hover:underline cursor-pointer"
          >
            Open All
          </button>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
            title="Close Side Bar (Ctrl+B)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
      <div className="p-3 space-y-1.5 overflow-y-auto flex-1">
        <p className="text-[10px] text-slate-500 uppercase tracking-wider font-mono mb-2">
          Available Panes (Click to pull up)
        </p>
        {ALL_WINDOWS.map(win => {
          const { Icon } = win
          const isOpen =
            openTabsPane1.includes(win.id) ||
            (splitMode !== 'none' && openTabsPane2.includes(win.id))
          return (
            <div
              key={win.id}
              className="flex items-center justify-between p-2 rounded-lg hover:bg-slate-900 border border-transparent hover:border-slate-800 cursor-pointer group transition-colors"
              onClick={() => onOpenWindow(win.id, 1)}
            >
              <div className="flex items-center gap-2.5">
                <Icon className={`w-4 h-4 ${isOpen ? 'text-blue-400' : 'text-slate-500'}`} />
                <div>
                  <div className={`font-medium ${isOpen ? 'text-white' : 'text-slate-400'}`}>
                    {win.title}
                  </div>
                  {win.description && (
                    <div className="text-[10px] text-slate-500 truncate max-w-[180px]">
                      {win.description}
                    </div>
                  )}
                </div>
                {isOpen && (
                  <span className="text-[9px] bg-blue-500/20 text-blue-300 px-1.5 py-0.2 rounded font-mono ml-1">
                    OPEN
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={e => {
                    e.stopPropagation()
                    onOpenWindow(win.id, 1)
                  }}
                  className="px-2 py-0.5 text-[10px] bg-slate-800 hover:bg-blue-600 text-white rounded cursor-pointer transition-colors"
                  title="Open in Main Pane"
                >
                  Open
                </button>
                <button
                  onClick={e => {
                    e.stopPropagation()
                    onOpenWindow(win.id, 2, true)
                  }}
                  className="px-2 py-0.5 text-[10px] bg-slate-800 hover:bg-blue-600 text-white rounded cursor-pointer flex items-center gap-1 transition-colors"
                  title="Split Right into Pane 2"
                >
                  <Columns2 className="w-2.5 h-2.5" />
                  <span>Split</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-auto p-3 border-t border-slate-800 bg-slate-900/60">
        <p className="text-[10px] text-slate-500 uppercase tracking-wider font-mono mb-1">
          Active Database Matrix
        </p>
        <p className="text-xs text-slate-200 font-semibold font-mono">
          Supabase: <span className="text-emerald-400">fcri_features</span>
        </p>
        <p className="text-[11px] text-slate-400 mt-0.5">{totalRows ?? 710} vehicle trims across {totalMakes ?? 22} OEM makes</p>
      </div>
    </div>
  )
}
