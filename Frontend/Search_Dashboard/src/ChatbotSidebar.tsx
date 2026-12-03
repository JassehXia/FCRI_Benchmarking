import { useState, useRef, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { Bot, Globe, History, Maximize2, Minimize2, X, Sparkles } from 'lucide-react'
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
import StartScrapeModal, { type ScrapeForm } from './components/chat/StartScrapeModal'
import { SCRAPE_LIMITS, scrapeProblems } from './components/chat/scrapeRules'
import { useProfile } from './profile'
import { claimHistoryLoad, currentSessionId, jobFor, newSessionId, setIsTyping, setMessages, setSessionId, trackScrape, useChatState, useScrapeJobs } from './components/chat/chatStore'

export type { ChatAction, ScrapeConfirmData, ChatMessage, SavedSession }


export type ScrapeRequest = { id: number, form: ScrapeForm }
let lastScrapeRequest = 0

export default function ChatbotSidebar({
  rows,
  onOpenWindow,
  onApplyFilter,
  onClose,
  workspaceContext,
  isLanding = false,
  scrapeRequest,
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
  isLanding?: boolean
  /** A scrape asked for outside the chat (Database trim form → "Save & scrape the rest"); runs like the Start Scrape form. */
  scrapeRequest?: ScrapeRequest | null
}) {
  // Each page load starts a fresh chat session (saved sessions remain in History). Session, messages and
  // running scrapes are kept in chatStore, so they survive the panel closing.
  const { sessionId, messages: stored, isTyping } = useChatState()
  // Scrape messages show their run's latest progress, which chatStore keeps polling while the chat is closed
  const jobs = useScrapeJobs()
  const messages = useMemo(() => stored.map(m => {
    const scrapeJob = jobFor(m, sessionId, jobs)
    return scrapeJob === m.scrapeJob ? m : { ...m, scrapeJob }
  }), [stored, sessionId, jobs])

  // 2. Saved sessions: the signed-in account's own chats (History), kept per account in this browser and merged with
  // the server's copy, plus everyone's chats combined (the Everyone view of History).
  const me = useProfile()
  const meId = me?.id ?? 'guest'
  const indexKey = `fcri_chat_sessions_index_${meId}`
  const readIndex = (key: string): SavedSession[] => {
    try {
      const stored = localStorage.getItem(key)
      return stored ? JSON.parse(stored) : []
    } catch {
      return []
    }
  }
  const [sessions, setSessions] = useState<SavedSession[]>(() => readIndex(indexKey))
  const [everyoneSessions, setEveryoneSessions] = useState<SavedSession[]>([])
  const [historyScope, setHistoryScope] = useState<'mine' | 'everyone'>('mine')
  // Everyone's chats from the server, plus this account's newest ones the server has not listed yet
  const everyoneView = useMemo(() => {
    const listed = new Set(everyoneSessions.map(s => s.session_id))
    return [...sessions.filter(s => !listed.has(s.session_id)), ...everyoneSessions]
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
  }, [sessions, everyoneSessions])

  const [showHistoryView, setShowHistoryView] = useState(false)
  // Docked chat blown up to the whole window; Escape shrinks it back
  const [fullscreen, setFullscreen] = useState(false)
  useEffect(() => {
    if (!fullscreen) return
    const shrink = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullscreen(false) }
    window.addEventListener('keydown', shrink)
    return () => window.removeEventListener('keydown', shrink)
  }, [fullscreen])
  const messagesEndRef = useRef<HTMLDivElement>(null)

  const fcriRowCount = rows.filter(r => r.data_source === 'scraped').length || rows.length

  // Start Scrape form (button above the text box in both chat views); suggestions come from the loaded rows
  const [showScrapeForm, setShowScrapeForm] = useState(false)
  useEffect(() => {
    if (!scrapeRequest || scrapeRequest.id <= lastScrapeRequest) return
    lastScrapeRequest = scrapeRequest.id  // once, even if the sidebar remounts with the same request
    handleFormScrape(scrapeRequest.form).catch((err: unknown) => {
      const vehicle = `${scrapeRequest.form.year} ${scrapeRequest.form.brand} ${scrapeRequest.form.model}`
      setMessages(prev => [...prev, {
        id: `s_${Date.now()}`,
        sender: 'assistant',
        text: `Could not start the scrape for **${vehicle}**: ${err instanceof Error ? err.message : String(err)}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      }])
    })
  }, [scrapeRequest])
  const distinct = (key: string) => [...new Set(rows.map(r => String(r[key] ?? '').trim()).filter(Boolean))].sort()
  const scrapeMakes = useMemo(() => distinct('maker'), [rows])
  const scrapeSegments = useMemo(() => distinct('class'), [rows])

  // Save the history index locally (per account) so it remains available during the session.
  const sessionsKey = useRef(indexKey)
  useEffect(() => {
    try {
      localStorage.setItem(sessionsKey.current, JSON.stringify(sessions))
    } catch {
      // ignore
    }
  }, [sessions])

  // Switching accounts shows that account's history and starts it a fresh chat, so one person's conversation never
  // carries on under someone else's name.
  useEffect(() => {
    if (sessionsKey.current === indexKey) return
    sessionsKey.current = indexKey
    setSessions(readIndex(indexKey))
    handleStartNewChat()
    refreshSessionsList()
  }, [indexKey])

  // Cache messages of active session to localStorage
  useEffect(() => {
    try {
      if (stored.length > 1 || (stored.length === 1 && stored[0].id !== 'welcome')) {
        localStorage.setItem(`fcri_chat_msgs_${sessionId}`, JSON.stringify(stored))
      }
    } catch {
      // ignore
    }
  }, [stored, sessionId])

  // Load session messages when a session is opened (not when the panel remounts, which would drop scrape progress)
  useEffect(() => {
    if (!claimHistoryLoad(sessionId)) return
    const cancelled = () => currentSessionId() !== sessionId
    async function loadHistory() {
      try {
        const cached = JSON.parse(localStorage.getItem(`fcri_chat_msgs_${sessionId}`) ?? 'null')
        if (Array.isArray(cached) && cached.length) return setMessages(cached)
      } catch {
        // no usable copy in this browser
      }
      try {
        const res = await fetch(`/api/chat/history?session_id=${encodeURIComponent(sessionId)}`)
        if (res.ok) {
          const data = await res.json()
          if (!cancelled() && Array.isArray(data.messages) && data.messages.length > 0) {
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

      if (!cancelled()) {
        setMessages([DEFAULT_WELCOME_MSG])
      }
    }

    loadHistory()
  }, [sessionId])

  async function refreshSessionsList() {
    const byNewest = (list: SavedSession[]) =>
      list.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    try {
      const res = await fetch('/api/chat/sessions')
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.sessions)) setEveryoneSessions(byNewest(data.sessions))
      }
    } catch {
      // silent catch
    }
    if (!me) return
    const asked = me.id
    try {
      const res = await fetch(`/api/chat/sessions?owner_id=${encodeURIComponent(asked)}`)
      if (res.ok) {
        const data = await res.json()
        if (Array.isArray(data.sessions) && sessionsKey.current === `fcri_chat_sessions_index_${asked}`) {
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

  function handleStartNewChat() {
    const newId = newSessionId()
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
    setEveryoneSessions(prev => prev.filter(s => s.session_id !== sid))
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
            owner_id: me?.id ?? null,
            owner_name: me?.name ?? null,
            owner_color: me?.color ?? null,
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
          owner: me ? { id: me.id, name: me.name, color: me.color } : null,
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

  /** Queues a collection run and returns its id; throws with the backend's reason if it is rejected. */
  async function postCollection(request: Record<string, unknown>): Promise<number> {
    const res = await fetch('/api/agent/collect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })

    if (!res.ok) {
      const errorText = await res.text()
      let errorDetail = errorText
      try {
        const parsed = JSON.parse(errorText)
        errorDetail = parsed.detail || parsed.message || errorText
        // FastAPI validation errors arrive as a list of {loc, msg}
        if (Array.isArray(errorDetail)) errorDetail = errorDetail.map((d: { msg?: string }) => d.msg).join('; ')
      } catch {
        // ignore
      }
      throw new Error(errorDetail || `Collection rejected (HTTP ${res.status})`)
    }

    const { run_id } = await res.json()
    return run_id
  }

  async function handleStartScrape(msgId: string, confirmData: ScrapeConfirmData) {
    try {
      const problems = scrapeProblems(confirmData)
      if (problems.length) throw new Error(problems.join(' '))
      const run_id = await postCollection({
        brand: confirmData.brand,
        model: confirmData.model,
        market: confirmData.market,
        site_url: confirmData.url,
        years: [confirmData.year],
        collect_verbatims: confirmData.collect_verbatims !== false,
        verbatim_urls: confirmData.verbatim_urls ?? [],
        allow_paid_calls: true,
        ...SCRAPE_LIMITS,
      })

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

      trackScrape(run_id, msgId, { brand: confirmData.brand, model: confirmData.model, year: confirmData.year })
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

  /** Start Scrape form: the run is queued first, so a rejected request stays in the form instead of the chat. */
  async function handleFormScrape(form: ScrapeForm) {
    // The starting page comes from the same lookup the chatbot uses (saved vehicle list, else the brand's site);
    // the agent navigates from there and its domain becomes the run's official-site lock.
    const lookup = await fetch(`/api/agent/suggest-url?brand=${encodeURIComponent(form.brand)}&model=${encodeURIComponent(form.model)}`)
    if (!lookup.ok) throw new Error(`Could not look up the manufacturer site (HTTP ${lookup.status}).`)
    const { url, segment, market: siteMarket } = (await lookup.json()) as { url: string; segment: string | null; market: string }
    const market = form.market || siteMarket
    const problems = scrapeProblems({ ...form, url, market })
    if (problems.length) throw new Error(problems.join(' '))

    const run_id = await postCollection({
      brand: form.brand,
      model: form.model,
      market,
      site_url: url,
      years: [form.year],
      segment: form.segment || segment || null,
      allow_paid_calls: true,
      ...SCRAPE_LIMITS,
      max_model_calls: form.callBudget,
      web_search: form.webSearch,
      fill_missing_only: form.fillMissingOnly,
      collect_verbatims: form.collectVerbatims !== false,
      verbatim_urls: (form.verbatimUrls ?? '').split('\n').map(u => u.trim()).filter(Boolean),
    })

    const msgId = `s_${Date.now()}`
    const vehicle = `${form.year} ${form.brand} ${form.model}`
    setShowHistoryView(false)
    setMessages(prev => [
      ...prev,
      {
        id: msgId,
        sender: 'assistant',
        text: `Started a scrape for **${vehicle}**. The agent starts at ${url} and finds the official pages from there.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        scrapeConfirm: { brand: form.brand, model: form.model, year: form.year, url, market, call_budget: form.callBudget },
        scrapeJob: { run_id, status: 'queued', phase: 'Starting autonomous agent...', complete: false },
      },
    ])
    trackScrape(run_id, msgId, { brand: form.brand, model: form.model, year: form.year })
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

  const scrapeFormModal = (
    <StartScrapeModal
      open={showScrapeForm}
      onClose={() => setShowScrapeForm(false)}
      onSubmit={handleFormScrape}
      makes={scrapeMakes}
      segments={scrapeSegments}
    />
  )

  if (isLanding) {
    return (
      <div className="h-full flex flex-col bg-slate-950 text-slate-200 font-sans select-none overflow-hidden">
        {scrapeFormModal}
        {/* Landing Top Header */}
        <div className="px-6 py-3 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Bot className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-100 text-sm tracking-wide">
                  Adam
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">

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
              title="Your saved chats (switch to Everyone to see all chats combined)"
              data-tour="chat-history"
            >
              <History className="w-3.5 h-3.5" />
              <span>History</span>
              {sessions.length > 0 && (
                <span className="ml-1 text-[10px] px-1.5 bg-slate-800 rounded-full text-slate-300 font-mono">
                  {sessions.length}
                </span>
              )}
            </button>

            {onClose && (
              <button
                onClick={onClose}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-900 rounded-lg cursor-pointer transition-colors"
                title="Close chat"
                aria-label="Close chat"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Landing Body */}
        {showHistoryView ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-4xl mx-auto w-full">
            <ChatHistoryDrawer
              sessions={historyScope === 'mine' ? sessions : everyoneView}
              scope={historyScope}
              onScopeChange={setHistoryScope}
              myId={me?.id ?? null}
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

              <div ref={messagesEndRef} />
            </div>
          </div>
        )}

        {/* Input Form, with Start Scrape above the text box */}
        <ChatInputBox
          toolbar={
            <button
              type="button"
              onClick={() => setShowScrapeForm(true)}
              data-tour="chat-scrape"
              className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-600/10 px-2.5 py-1 text-xs text-emerald-200 cursor-pointer transition-colors hover:border-emerald-400/60 hover:bg-emerald-600/20"
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>Start Scrape</span>
            </button>
          }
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

  // Docked chat: full screen covers everything below the app's title bar (Escape or the shrink button returns it
  // to the side bar)
  const titleBarBottom = fullscreen ? document.querySelector('.theme-titlebar')?.getBoundingClientRect().bottom ?? 0 : 0
  const docked = (
    <div style={fullscreen ? { top: titleBarBottom } : undefined} className={`${fullscreen ? 'adam-fullscreen fixed inset-x-0 bottom-0 z-[90]' : 'h-full'} flex flex-col bg-slate-950 text-slate-200 font-sans text-xs select-none`}>
      {scrapeFormModal}
      {/* Sidebar Header */}
      <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5">
          <Bot className="w-4 h-4 text-blue-400" />
          <span className="font-semibold text-slate-100 uppercase tracking-wider text-[11px] font-mono">
            Adam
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
            title="Your saved chats (switch to Everyone to see all chats combined)"
            data-tour="chat-history"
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
            onClick={() => setFullscreen(value => !value)}
            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded cursor-pointer transition-colors ml-1"
            title={fullscreen ? 'Shrink back to the side bar (Esc)' : 'Full screen'}
            data-tour="chat-fullscreen"
            aria-label={fullscreen ? 'Shrink Adam' : 'Make Adam full screen'}
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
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


      {/* Main Content Area */}
      {showHistoryView ? (
        <ChatHistoryDrawer
          sessions={historyScope === 'mine' ? sessions : everyoneView}
          scope={historyScope}
          onScopeChange={setHistoryScope}
          myId={me?.id ?? null}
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

      {/* Input Form, with Start Scrape above the text box */}
      <ChatInputBox
        toolbar={
          <button
            type="button"
            onClick={() => setShowScrapeForm(true)}
            data-tour="chat-scrape"
            className="flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-600/10 px-2 py-0.5 text-[11px] text-emerald-200 cursor-pointer transition-colors hover:border-emerald-400/60 hover:bg-emerald-600/20"
          >
            <Globe className="h-3 w-3 shrink-0 text-emerald-400" />
            <span>Start Scrape</span>
          </button>
        }
        onSend={q => {
          if (showHistoryView) setShowHistoryView(false)
          handleSend(q)
        }}
        isTyping={isTyping}
      />
    </div>
  )
  return fullscreen ? createPortal(docked, document.body) : docked
}
