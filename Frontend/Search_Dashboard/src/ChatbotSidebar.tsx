import { useState, useRef, useEffect } from 'react'
import { Bot, History, Plus, X, Sparkles } from 'lucide-react'
import type { WindowId, WindowConfig } from './types/workspace'
import type { Row } from './features'
import {
  type ChatAction,
  type ScrapeConfirmData,
  type ChatMessage,
  type SavedSession,
  DEFAULT_WELCOME_MSG,
} from './components/chat/types'
import ChatMessageItem from './components/chat/ChatMessageItem'
import ChatHistoryDrawer from './components/chat/ChatHistoryDrawer'
import ChatInputBox from './components/chat/ChatInputBox'

export type { ChatAction, ScrapeConfirmData, ChatMessage, SavedSession }


export default function ChatbotSidebar({
  rows,
  onOpenWindow,
  onApplyFilter,
  onClose,
  workspaceContext,
  onRefreshData,
  onOpenSuggestions,
  isLanding = false,
}: {
  rows: Row[]
  onOpenWindow: (windowId: WindowId, split?: boolean, config?: WindowConfig) => void
  onApplyFilter: (make?: string, model?: string) => void
  onClose?: () => void
  workspaceContext?: {
    active_window?: string | null
    split_mode?: string
    focused_vehicle?: Record<string, unknown> | null
    global_filters?: Record<string, unknown>
  }
  onRefreshData?: () => void
  /** Opens every window an answer suggests at once (the step from the landing chat into the workspace). */
  onOpenSuggestions?: (actions: ChatAction[]) => void
  isLanding?: boolean
}) {
  // 1. Persistent Session ID via localStorage
  const [sessionId, setSessionId] = useState<string>(() => {
    try {
      const stored = localStorage.getItem('fcri_active_chat_session')
      if (stored) return stored
      const newId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      localStorage.setItem('fcri_active_chat_session', newId)
      return newId
    } catch {
      return `sess_${Date.now()}`
    }
  })

  // 2. Saved Sessions Index
  const [sessions, setSessions] = useState<SavedSession[]>(() => {
    try {
      const stored = localStorage.getItem('fcri_chat_sessions_index')
      return stored ? JSON.parse(stored) : []
    } catch {
      return []
    }
  })

  const [showHistoryView, setShowHistoryView] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const stored = localStorage.getItem(`fcri_chat_msgs_${sessionId}`)
      if (stored) {
        const parsed = JSON.parse(stored)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {}
    return [DEFAULT_WELCOME_MSG]
  })
  const [isTyping, setIsTyping] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const fcriRowCount = rows.filter(r => r.data_source === 'scraped').length || rows.length

  // Save active session ID & sessions list to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('fcri_active_chat_session', sessionId)
    } catch {
      // ignore
    }
  }, [sessionId])

  useEffect(() => {
    try {
      localStorage.setItem('fcri_chat_sessions_index', JSON.stringify(sessions))
    } catch {
      // ignore
    }
  }, [sessions])

  // Cache messages of active session to localStorage
  useEffect(() => {
    try {
      if (messages.length > 1 || (messages.length === 1 && messages[0].id !== 'welcome')) {
        localStorage.setItem(`fcri_chat_msgs_${sessionId}`, JSON.stringify(messages))
      }
    } catch {
      // ignore
    }
  }, [messages, sessionId])

  // Load session messages
  useEffect(() => {
    let cancelled = false
    async function loadHistory() {
      try {
        const res = await fetch(`/api/chat/history?session_id=${encodeURIComponent(sessionId)}`)
        if (res.ok) {
          const data = await res.json()
          if (!cancelled && Array.isArray(data.messages) && data.messages.length > 0) {
            const mapped: ChatMessage[] = data.messages.map((m: any) => ({
              id: m.id || `msg_${Date.now()}_${Math.random()}`,
              sender: m.sender as 'user' | 'assistant',
              text: m.content || '',
              timestamp: m.created_at
                ? new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : '',
              dataHighlights: m.data_highlights,
              actions: m.actions,
              clarification: m.metadata?.clarification,
              scrapeConfirm: m.metadata?.scrape_confirm,
            }))
            setMessages(mapped)
            return
          }
        }
      } catch {
        // fallback
      }

      try {
        const local = localStorage.getItem(`fcri_chat_msgs_${sessionId}`)
        if (local && !cancelled) {
          const parsed = JSON.parse(local)
          if (Array.isArray(parsed) && parsed.length > 0) {
            setMessages(parsed)
            return
          }
        }
      } catch {
        // ignore
      }

      if (!cancelled) {
        setMessages([DEFAULT_WELCOME_MSG])
      }
    }

    loadHistory()
    return () => {
      cancelled = true
    }
  }, [sessionId])

  async function refreshSessionsList() {
    try {
      const res = await fetch('/api/chat/sessions')
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.sessions)) {
          setSessions(prev => {
            const map = new Map<string, SavedSession>()
            for (const s of data.sessions) {
              map.set(s.session_id, s)
            }
            for (const s of prev) {
              if (!map.has(s.session_id)) {
                map.set(s.session_id, s)
              }
            }
            return Array.from(map.values()).sort(
              (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
            )
          })
        }
      }
    } catch {
      // silent catch
    }
  }

  useEffect(() => {
    refreshSessionsList()
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isTyping])

  // Moving between the landing page and the sidebar redraws the list; keep the latest answer in view.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ block: 'end' })
  }, [isLanding])

  function handleStartNewChat() {
    const newId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    setSessionId(newId)
    setMessages([DEFAULT_WELCOME_MSG])
    setShowHistoryView(false)
  }

  function handleOpenSession(sid: string) {
    setSessionId(sid)
    setShowHistoryView(false)
  }

  async function handleDeleteSession(e: React.MouseEvent, sid: string) {
    e.stopPropagation()
    try {
      await fetch(`/api/chat/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' })
    } catch {
      // ignore
    }
    try {
      localStorage.removeItem(`fcri_chat_msgs_${sid}`)
    } catch {
      // ignore
    }
    setSessions(prev => prev.filter(s => s.session_id !== sid))
    if (sessionId === sid) {
      handleStartNewChat()
    }
  }

  function updateSessionIndex(firstUserPrompt: string) {
    const title = firstUserPrompt.slice(0, 42) + (firstUserPrompt.length > 42 ? '…' : '')
    setSessions(prev => {
      const existing = prev.find(s => s.session_id === sessionId)
      const now = new Date().toISOString()
      if (existing) {
        return prev.map(s =>
          s.session_id === sessionId
            ? { ...s, updated_at: now, message_count: s.message_count + 1 }
            : s
        )
      } else {
        return [
          {
            session_id: sessionId,
            title,
            last_message: firstUserPrompt,
            updated_at: now,
            message_count: 1,
          },
          ...prev,
        ]
      }
    })
  }

  async function handleSend(userQuery?: string) {
    const q = (userQuery ?? '').trim()
    if (!q || isTyping) return

    updateSessionIndex(q)

    // Capture recent conversational history to guarantee multi-turn continuity
    const recentHistory = messages
      .filter(m => m.id !== 'welcome' && m.text.trim())
      .slice(-8)
      .map(m => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text,
      }))

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      sender: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    const botMsgId = `b_${Date.now()}`
    const placeholderBotMsg: ChatMessage = {
      id: botMsgId,
      sender: 'assistant',
      text: '',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }

    setMessages(prev => [...prev, userMsg, placeholderBotMsg])
    setIsTyping(true)

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({
          message: q,
          session_id: sessionId,
          workspace_context: workspaceContext || null,
          recent_history: recentHistory,
        }),
      })

      if (!response.ok) throw new Error(`HTTP error ${response.status}`)
      if (!response.body) throw new Error('ReadableStream not supported')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let streamBuffer = ''

      while (true) {
        const { value, done } = await reader.read()
        if (done) break

        streamBuffer += decoder.decode(value, { stream: true })
        const events = streamBuffer.split('\n\n')
        streamBuffer = events.pop() || ''

        for (const rawEvent of events) {
          if (!rawEvent.trim()) continue
          const lines = rawEvent.split('\n')
          let eventType = 'message'
          let eventData = ''

          for (const line of lines) {
            if (line.startsWith('event: ')) eventType = line.slice(7).trim()
            else if (line.startsWith('data: ')) eventData = line.slice(6).trim()
          }

          if (eventType === 'delta') {
            try {
              const { text } = JSON.parse(eventData)
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, text: m.text + text } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'highlights') {
            try {
              const highlights = JSON.parse(eventData)
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, dataHighlights: highlights } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'actions') {
            try {
              const actions = JSON.parse(eventData) as ChatAction[]
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, actions } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'clarification') {
            try {
              const clarification = JSON.parse(eventData)
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, clarification } : m))
              )
            } catch {
              // ignore
            }
          } else if (eventType === 'scrape_confirm') {
            try {
              const scrapeConfirm = JSON.parse(eventData) as ScrapeConfirmData
              setMessages(prev =>
                prev.map(m => (m.id === botMsgId ? { ...m, scrapeConfirm } : m))
              )
            } catch {
              // ignore
            }
          }
        }
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err)
      setMessages(prev =>
        prev.map(m =>
          m.id === botMsgId
            ? {
                ...m,
                text:
                  m.text ||
                  `Sorry, I encountered an issue connecting to the chat service (${errorMsg}). Please verify that the backend is running.`,
              }
            : m
        )
      )
    } finally {
      setIsTyping(false)
    }
  }

  async function handleStartScrape(msgId: string, confirmData: ScrapeConfirmData) {
    try {
      const res = await fetch('/api/agent/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brand: confirmData.brand,
          model: confirmData.model,
          site_url: confirmData.url || `https://www.${confirmData.brand.toLowerCase()}.com`,
          years: [confirmData.year || 2026],
          allow_paid_calls: true,
          max_model_calls: confirmData.call_budget || 16,
        }),
      })

      if (!res.ok) {
        const errorText = await res.text()
        let errorDetail = errorText
        try {
          const parsed = JSON.parse(errorText)
          errorDetail = parsed.detail || parsed.message || errorText
        } catch {
          // ignore
        }
        throw new Error(errorDetail || `Collection rejected (HTTP ${res.status})`)
      }

      const { run_id } = await res.json()

      setMessages(prev =>
        prev.map(m =>
          m.id === msgId
            ? {
                ...m,
                scrapeJob: {
                  run_id,
                  status: 'queued',
                  phase: 'Starting autonomous agent...',
                  complete: false,
                },
              }
            : m
        )
      )

      pollScrapeProgress(msgId, run_id)
    } catch (err: unknown) {
      const errStr = err instanceof Error ? err.message : String(err)
      setMessages(prev =>
        prev.map(m =>
          m.id === msgId
            ? {
                ...m,
                scrapeJob: {
                  run_id: 0,
                  status: 'failed',
                  phase: `Could not launch scrape run: ${errStr}`,
                  error: errStr,
                  complete: true,
                },
              }
            : m
        )
      )
    }
  }

  function handleCancelScrape(msgId: string) {
    setMessages(prev =>
      prev.map(m =>
        m.id === msgId
          ? {
              ...m,
              scrapeConfirm: undefined,
              text: m.text + '\n\n*(Scraping run was cancelled by user)*',
            }
          : m
      )
    )
  }

  function pollScrapeProgress(msgId: string, runId: number) {
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/agent/collections/${runId}`)
        if (!res.ok) return

        const data = await res.json()
        const status = data.status || 'processing'
        const phase = data.phase || 'Navigating official portal...'
        const steps = data.steps || 0
        const isDone = ['success', 'partial', 'failed', 'error'].includes(status)

        setMessages(prev =>
          prev.map(m =>
            m.id === msgId
              ? {
                  ...m,
                  scrapeJob: {
                    run_id: runId,
                    status,
                    phase: isDone
                      ? status === 'success'
                        ? 'Scrape complete! Trim data written to fcri_features.'
                        : `Finished with status: ${status}`
                      : phase,
                    steps,
                    complete: isDone,
                    error: data.error,
                  },
                }
              : m
          )
        )

        if (isDone) {
          clearInterval(interval)
          if (status === 'success' || status === 'partial') {
            onRefreshData?.()
          }
        }
      } catch {
        // silent polling catch
      }
    }, 2000)
  }

  // The newest answer's suggested windows, offered as one step into the workspace.
  const latestAnswer = [...messages].reverse().find(m => m.sender === 'assistant' && m.id !== 'welcome')
  const suggestions = !isTyping && latestAnswer?.actions?.length ? latestAnswer.actions : []

  if (isLanding) {
    return (
      <div className="h-full flex flex-col bg-slate-950 text-slate-200 font-sans select-none overflow-hidden">
        {/* Landing Top Header */}
        <div className="px-6 py-3 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Bot className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100 text-sm tracking-wide">
                  Automotive Benchmarking Copilot
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-900/40 text-blue-300 border border-blue-700/50">
                  AI Studio
                </span>
              </div>
              <div className="text-[11px] text-slate-400 hidden sm:block">
                Autonomous Seating Intelligence & Head-to-Head Ergonomic Benchmarking
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Trims count badge */}
            <div className="hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
              <span>{fcriRowCount} trims active</span>
              <span className="text-slate-600">·</span>
              <span className="text-emerald-400/90 font-medium">fcri_features verified</span>
            </div>

            <button
              onClick={() => {
                setShowHistoryView(prev => !prev)
                refreshSessionsList()
              }}
              className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                showHistoryView
                  ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900 border border-slate-800'
              }`}
              title="Saved chats and history"
            >
              <History className="w-3.5 h-3.5" />
              <span>History</span>
              {sessions.length > 0 && (
                <span className="ml-1 text-[10px] px-1.5 bg-slate-800 rounded-full text-slate-300 font-mono">
                  {sessions.length}
                </span>
              )}
            </button>

            <button
              onClick={handleStartNewChat}
              className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer px-2.5 py-1 rounded-lg hover:bg-slate-900 border border-slate-800 transition-colors"
              title="Start new chat session"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Chat</span>
            </button>
          </div>
        </div>

        {/* Landing Body */}
        {showHistoryView ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full">
            <ChatHistoryDrawer
              sessions={sessions}
              currentSessionId={sessionId}
              onOpenSession={handleOpenSession}
              onDeleteSession={handleDeleteSession}
              onBackToChat={() => setShowHistoryView(false)}
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 select-text">
            <div className="max-w-3xl mx-auto space-y-6">
              {/* Chat Messages */}
              {messages.map(msg => (
                <ChatMessageItem
                  key={msg.id}
                  msg={msg}
                  onOpenWindow={onOpenWindow}
                  onStartScrape={handleStartScrape}
                  onCancelScrape={handleCancelScrape}
                />
              ))}

              {isTyping && (
                <div className="flex items-center gap-2 text-xs text-slate-400 italic font-mono px-2 py-1">
                  <Sparkles className="w-4 h-4 animate-pulse text-blue-400" />
                  <span className="animate-pulse">Consulting fcri_features & reasoning…</span>
                </div>
              )}

              {suggestions.length > 0 && onOpenSuggestions && (
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-blue-950/40 border border-blue-800/60">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-blue-200">Continue in the workspace</p>
                    <p className="text-[11px] text-slate-400 truncate">
                      Opens {suggestions.length} window{suggestions.length === 1 ? '' : 's'}: {suggestions.map(a => a.label).join(' · ')}
                    </p>
                  </div>
                  <button
                    onClick={() => onOpenSuggestions(suggestions)}
                    className="shrink-0 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium cursor-pointer transition-colors"
                  >
                    Open workspace →
                  </button>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* Input Form */}
        <ChatInputBox
          onSend={q => {
            if (showHistoryView) setShowHistoryView(false)
            handleSend(q)
          }}
          isTyping={isTyping}
          isLanding={true}
        />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-slate-950 text-slate-200 font-sans text-xs select-none">
      {/* Sidebar Header */}
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-blue-400" />
          <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px] font-mono">
            Benchmarking Copilot
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              setShowHistoryView(prev => !prev)
              refreshSessionsList()
            }}
            className={`flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded cursor-pointer transition-colors ${
              showHistoryView
                ? 'bg-blue-600/30 text-blue-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title="Saved chats and history"
          >
            <History className="w-3 h-3" />
            <span>History</span>
            {sessions.length > 0 && (
              <span className="ml-0.5 text-[9px] px-1 bg-slate-800 rounded-full text-slate-300 font-mono">
                {sessions.length}
              </span>
            )}
          </button>

          <button
            onClick={handleStartNewChat}
            className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer px-1.5 py-0.5 rounded hover:bg-slate-800 transition-colors"
            title="Start new chat session"
          >
            <Plus className="w-3 h-3" />
            <span>New</span>
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded cursor-pointer transition-colors ml-1"
              title="Close Side Bar (Ctrl+B)"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Dataset Context Badge */}
      <div className="px-3 py-1.5 bg-slate-950 border-b border-slate-800/80 flex items-center justify-between text-[10px] text-slate-400 font-mono shrink-0">
        <span className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
          <span>{fcriRowCount} trims active</span>
        </span>
        <span className="text-emerald-500/90 font-medium">fcri_features (verified)</span>
      </div>

      {/* Main Content Area */}
      {showHistoryView ? (
        <ChatHistoryDrawer
          sessions={sessions}
          currentSessionId={sessionId}
          onOpenSession={handleOpenSession}
          onDeleteSession={handleDeleteSession}
          onBackToChat={() => setShowHistoryView(false)}
        />
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3.5 select-text">
          {messages.map(msg => (
            <ChatMessageItem
              key={msg.id}
              msg={msg}
              onOpenWindow={onOpenWindow}
              onStartScrape={handleStartScrape}
              onCancelScrape={handleCancelScrape}
            />
          ))}

          {isTyping && (
            <div className="flex items-center gap-1.5 text-xs text-slate-400 italic font-mono px-1">
              <Sparkles className="w-3.5 h-3.5 animate-pulse text-blue-400" />
              <span className="animate-pulse">Consulting fcri_features & reasoning…</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      )}

      {/* Input Form */}
      <ChatInputBox
        onSend={q => {
          if (showHistoryView) setShowHistoryView(false)
          handleSend(q)
        }}
        isTyping={isTyping}
      />
    </div>
  )
}
