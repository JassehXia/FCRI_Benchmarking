import { History, ArrowLeft, MessageSquare, Trash2 } from 'lucide-react'
import type { SavedSession } from './types'

export default function ChatHistoryDrawer({
  sessions,
  currentSessionId,
  onOpenSession,
  onDeleteSession,
  onBackToChat,
}: {
  sessions: SavedSession[]
  currentSessionId: string
  onOpenSession: (sessionId: string) => void
  onDeleteSession: (e: React.MouseEvent, sessionId: string) => void
  onBackToChat: () => void
}) {
  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-2 select-text">
      <div className="flex items-center justify-between pb-2 border-b border-slate-800/80 mb-2">
        <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-blue-400" />
          <span>Saved Chat Sessions</span>
        </span>
        <button
          onClick={onBackToChat}
          className="text-[11px] text-slate-400 hover:text-slate-200 flex items-center gap-1 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-3 h-3" />
          <span>Back to Chat</span>
        </button>
      </div>

      {sessions.length === 0 ? (
        <div className="text-center py-8 text-slate-500">
          <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-40" />
          <p className="text-xs">No saved chat sessions yet.</p>
          <p className="text-[11px] mt-1 text-slate-600">
            Start asking questions and your chats will be saved here automatically.
          </p>
        </div>
      ) : (
        sessions.map(s => (
          <div
            key={s.session_id}
            onClick={() => onOpenSession(s.session_id)}
            className={`p-2.5 rounded-lg border transition-all cursor-pointer flex items-center justify-between group ${
              s.session_id === currentSessionId
                ? 'bg-blue-950/40 border-blue-600/60 text-white shadow-xs'
                : 'bg-slate-900/80 hover:bg-slate-800/80 border-slate-800 text-slate-300'
            }`}
          >
            <div className="flex-1 min-w-0 pr-2">
              <div className="flex items-center gap-1.5">
                <MessageSquare className="w-3 h-3 text-blue-400 shrink-0" />
                <span className="font-medium text-xs truncate">
                  {s.title || 'Untitled Session'}
                </span>
                {s.session_id === currentSessionId && (
                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-500/30 text-blue-300 font-mono">
                    Active
                  </span>
                )}
              </div>
              <div className="text-[10px] text-slate-500 flex items-center gap-2 mt-1 font-mono">
                <span>
                  {new Date(s.updated_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                </span>
                <span>•</span>
                <span>
                  {s.message_count} msg{s.message_count !== 1 ? 's' : ''}
                </span>
              </div>
            </div>

            <button
              onClick={e => onDeleteSession(e, s.session_id)}
              className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
              title="Delete chat session"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))
      )}
    </div>
  )
}

