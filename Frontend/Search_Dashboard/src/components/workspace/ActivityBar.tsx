import { Bot, FolderCode, SlidersHorizontal, FileSearch, PanelLeft } from 'lucide-react'
import type { ActivityId } from '../../types/workspace'

interface ActivityBarProps {
  activeActivity: ActivityId
  setActiveActivity: (act: ActivityId) => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  totalRows?: number
  hasOpenTabs?: boolean
}

export default function ActivityBar({
  activeActivity,
  setActiveActivity,
  sidebarOpen,
  setSidebarOpen,
  totalRows,
  hasOpenTabs,
}: ActivityBarProps) {
  function handleSelect(id: ActivityId) {
    if (!hasOpenTabs && id === 'chat') {
      setActiveActivity('chat')
      setSidebarOpen(false)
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
        <button
          onClick={() => handleSelect('chat')}
          className={`p-2 rounded-lg hover:text-white hover:bg-slate-900 transition-colors cursor-pointer ${
            (!hasOpenTabs && activeActivity === 'chat') || (activeActivity === 'chat' && sidebarOpen)
              ? 'text-blue-400 bg-blue-500/15'
              : 'text-slate-400'
          }`}
          title="Automotive Benchmark AI Copilot"
        >
          <Bot className="w-4 h-4" />
        </button>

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
