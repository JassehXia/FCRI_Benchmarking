import { Bot, FolderCode, SlidersHorizontal, FileSearch, PanelLeft } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { ActivityId } from '../../types/workspace'

interface ActivityBarProps {
  activeActivity: ActivityId
  setActiveActivity: (act: ActivityId) => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  totalRows?: number
  hasOpenTabs?: boolean
  chatLandingOpen?: boolean
  onShowChatLanding?: () => void
  showChatHint?: boolean
  onDismissChatHint?: () => void
}

export default function ActivityBar({
  activeActivity,
  setActiveActivity,
  sidebarOpen,
  setSidebarOpen,
  totalRows,
  hasOpenTabs,
  chatLandingOpen,
  onShowChatLanding,
  showChatHint,
  onDismissChatHint,
}: ActivityBarProps) {
  // The hint closes on its X or on any click elsewhere on the screen.
  const hintRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!showChatHint) return
    const dismiss = (e: MouseEvent) => {
      if (!hintRef.current?.contains(e.target as Node)) onDismissChatHint?.()
    }
    document.addEventListener('mousedown', dismiss)
    return () => document.removeEventListener('mousedown', dismiss)
  }, [showChatHint, onDismissChatHint])

  function handleSelect(id: ActivityId) {
    if (id === 'chat') onDismissChatHint?.()
    if (!hasOpenTabs && id === 'chat') {
      setActiveActivity('chat')
      setSidebarOpen(false)
      onShowChatLanding?.()
      return
    }
    if (activeActivity === id && sidebarOpen) {
      setSidebarOpen(false)
    } else {
      setActiveActivity(id)
      setSidebarOpen(true)
    }
  }

  return (
    <nav className="w-12 bg-slate-950 flex flex-col items-center py-2 text-slate-500 select-none shrink-0 z-20 border-r border-slate-800">
      <div className="flex flex-col items-center space-y-2 w-full">
        {/* Toggle Sidebar Button */}
        <button
          onClick={() => setSidebarOpen(prev => !prev)}
          className={`p-2 rounded-lg hover:text-white hover:bg-slate-900 transition-colors cursor-pointer ${
            sidebarOpen ? 'text-blue-400 bg-blue-500/10' : 'text-slate-400'
          }`}
          title="Toggle Side Bar (Ctrl+B)"
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="w-6 h-px bg-slate-800 my-1" />

        {/* AI Copilot Chat */}
        <div ref={hintRef} className="relative">
          <button
            onClick={() => handleSelect('chat')}
            className={`p-2 rounded-lg hover:text-white hover:bg-slate-900 transition-colors cursor-pointer ${
              chatLandingOpen || (activeActivity === 'chat' && sidebarOpen)
                ? 'text-blue-400 bg-blue-500/15'
                : showChatHint
                ? 'text-blue-400 ring-2 ring-blue-500/60'
                : 'text-slate-400'
            }`}
            title="Automotive Benchmark AI Copilot"
          >
            <Bot className="w-4 h-4" />
          </button>

          {/* Reminder after the chat closes itself: it is still one click away */}
          {showChatHint && (
            <div
              role="status"
              className="absolute left-full top-1/2 -translate-y-1/2 ml-3 z-50 flex items-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 pl-3 pr-1.5 py-1.5 text-xs text-white shadow-lg animate-in fade-in"
            >
              <span className="absolute -left-1.5 top-1/2 -translate-y-1/2 h-3 w-3 rotate-45 bg-blue-600" aria-hidden="true" />
              <button type="button" onClick={() => handleSelect('chat')} className="relative cursor-pointer font-medium">
                Copilot is still here. Click to chat
              </button>
              <button
                type="button"
                onClick={onDismissChatHint}
                aria-label="Dismiss"
                className="relative rounded px-1 text-white/80 hover:text-white cursor-pointer"
              >
                ×
              </button>
            </div>
          )}
        </div>

        {/* Workspace Windows Explorer */}
        <button
          onClick={() => handleSelect('explorer')}
          className={`p-2 rounded-lg hover:text-white hover:bg-slate-900 transition-colors cursor-pointer ${
            activeActivity === 'explorer' && sidebarOpen ? 'text-blue-400 bg-blue-500/15' : 'text-slate-400'
          }`}
          title="Workbench Windows"
        >
          <FolderCode className="w-4 h-4" />
        </button>

        {/* Global Cascading Filters & Presets */}
        <button
          onClick={() => handleSelect('filters')}
          className={`p-2 rounded-lg hover:text-white hover:bg-slate-900 transition-colors cursor-pointer ${
            activeActivity === 'filters' && sidebarOpen ? 'text-blue-400 bg-blue-500/15' : 'text-slate-400'
          }`}
          title="Cascading Filters & Presets"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        {/* Verified Quote Citations Inspector */}
        <button
          onClick={() => handleSelect('evidence')}
          className={`p-2 rounded-lg hover:text-white hover:bg-slate-900 transition-colors cursor-pointer ${
            activeActivity === 'evidence' && sidebarOpen ? 'text-blue-400 bg-blue-500/15' : 'text-slate-400'
          }`}
          title="Evidence & Citations Inspector"
        >
          <FileSearch className="w-4 h-4" />
        </button>
      </div>

      <div className="mt-auto flex flex-col items-center space-y-1 text-[10px] text-slate-500 font-mono">
        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
          {totalRows ?? 710}
        </span>
        <span className="text-[9px] text-slate-600">2025</span>
      </div>
    </nav>
  )
}
