import { History, ArrowLeft, MessageSquare, Trash2 } from 'lucide-react'
import type { SavedSession } from './types'
import UserName from '../../UserName'

export default function ChatHistoryDrawer({
  sessions,
  scope,
  onScopeChange,
  myId,
  currentSessionId,
  onOpenSession,
  onDeleteSession,
  onBackToChat,
}: {
  sessions: SavedSession[]
  /** 'mine': the signed-in account's chats. 'everyone': every account's chats combined, each with who had it. */
  scope: 'mine' | 'everyone'
  onScopeChange: (scope: 'mine' | 'everyone') => void
  myId: string | null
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
          <span>History</span>
        </span>
        <div className="flex items-center rounded-md border border-slate-700/80 p-0.5 text-[11px]" role="tablist" aria-label="Whose chats">
          {(['mine', 'everyone'] as const).map(option => (
            <button
              key={option}
              role="tab"
              aria-selected={scope === option}
              onClick={() => onScopeChange(option)}
              className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                scope === option ? 'bg-blue-600/40 text-blue-100' : 'text-slate-400 hover:text-slate-200'
              }`}
              title={option === 'mine' ? 'Only your chats' : "Everyone's chats combined"}
            >
              {option === 'mine' ? 'Mine' : 'Everyone'}
            </button>
          ))}
        </div>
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
          <p className="text-xs">No saved chats yet.</p>
          <p className="text-[11px] mt-1 text-slate-600">
            {scope === 'mine'
              ? 'Your chats are saved here automatically. Switch to Everyone to see all chats combined.'
              : 'Chats from everyone using the app are saved here automatically.'}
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
                {scope === 'everyone' && (
                  <>
                    {s.owner_name
                      ? <UserName name={s.owner_name} color={s.owner_color ?? undefined} className="font-sans" />
                      : <span className="font-sans">Unknown</span>}
                    <span>•</span>
                  </>
                )}
                <span>
                  {new Date(s.updated_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                </span>
                <span>•</span>
                <span>
                  {s.message_count} msg{s.message_count !== 1 ? 's' : ''}
                </span>
              </div>
            </div>

            {(scope === 'mine' || !s.owner_id || s.owner_id === myId) && <button
              onClick={e => onDeleteSession(e, s.session_id)}
              className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
              title="Delete chat session"
            >
              <Trash2 className="w-3 h-3" />
            </button>}
          </div>
        ))
      )}
    </div>
  )
}

