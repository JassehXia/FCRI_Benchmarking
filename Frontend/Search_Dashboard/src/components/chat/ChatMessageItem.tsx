import { useEffect, useState, type ReactNode } from 'react'
import UserName from '../../UserName'
import VerbatimOptions from './VerbatimOptions'
import {
  Bot,
  User,
  Sparkles,
  ChevronRight,
  Database,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  FileText,
  Table2,
  Trophy,
  LineChart,
  DollarSign,
  MessageSquareQuote,
} from 'lucide-react'
import type { WindowId, WindowConfig } from '../../types/workspace'
import type { ChatMessage, ScrapeConfirmData } from './types'
import MarkdownText from './MarkdownText'
import { SCRAPE_LIMITS, hostOf, scrapeProblems } from './scrapeRules'

export function renderActionIcon(icon?: string): ReactNode {
  switch (icon) {
    case 'split':
    case 'trophy':
      return <Trophy className="w-3.5 h-3.5 text-amber-400 shrink-0" />
    case 'chart':
      return <LineChart className="w-3.5 h-3.5 text-blue-400 shrink-0" />
    case 'file':
      return <FileText className="w-3.5 h-3.5 text-purple-400 shrink-0" />
    case 'table':
      return <Table2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
    case 'dollar':
      return <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
    case 'quote':
      return <MessageSquareQuote className="w-3.5 h-3.5 text-rose-400 shrink-0" />
    case 'rescrape':
      return <RefreshCw className="w-3.5 h-3.5 text-teal-400 shrink-0" />
    default:
      return <ChevronRight className="w-3.5 h-3.5 text-blue-400 shrink-0" />
  }
}

export default function ChatMessageItem({
  msg,
  onOpenWindow,
  onStartScrape,
  onCancelScrape,
}: {
  msg: ChatMessage
  onOpenWindow: (windowId: WindowId, split?: boolean, config?: WindowConfig) => void
  onStartScrape: (msgId: string, confirmData: ScrapeConfirmData) => void
  onCancelScrape: (msgId: string) => void
}) {
  const [collectVerbatims, setCollectVerbatims] = useState(msg.scrapeConfirm?.collect_verbatims !== false)
  const [verbatimUrls, setVerbatimUrls] = useState(msg.scrapeConfirm?.verbatim_urls?.join('\n') ?? '')
  useEffect(() => {
    setCollectVerbatims(msg.scrapeConfirm?.collect_verbatims !== false)
    setVerbatimUrls(msg.scrapeConfirm?.verbatim_urls?.join('\n') ?? '')
  }, [msg.scrapeConfirm])
  return (
    <div className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
      {/* Sender Header */}
      <div className="flex items-center gap-1.5 mb-1 text-[10px] text-slate-500 font-mono">
        {msg.sender === 'user' ? (
          <span className="flex items-center gap-1 text-slate-300">
            <User className="w-2.5 h-2.5" />
            <UserName />
          </span>
        ) : (
          <span className="flex items-center gap-1 text-blue-400">
            <Bot className="w-2.5 h-2.5" />
            <span>Adam</span>
          </span>
        )}
        <span>•</span>
        <span>{msg.timestamp}</span>
      </div>

      {/* Bubble Container */}
      <div
        className={`p-3 rounded-xl max-w-[95%] leading-relaxed ${
          msg.sender === 'user'
            ? 'bg-blue-600 text-white rounded-br-xs shadow-md'
            : 'bg-slate-900 text-slate-200 border border-slate-800 rounded-bl-xs shadow-md'
        }`}
      >
        {msg.sender === 'user' ? (
          <div className="whitespace-pre-wrap text-xs">{msg.text}</div>
        ) : (
          <MarkdownText content={msg.text} />
        )}

        {/* Golden Highlight Card */}
        {msg.dataHighlights && (
          <div className="mt-2.5 pt-2.5 border-t border-slate-800 text-[11px] bg-slate-950/70 p-2.5 rounded-lg border border-amber-900/40">
            <p className="font-semibold text-amber-400 mb-1 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{msg.dataHighlights.title}</span>
            </p>
            <ul className="space-y-1 text-slate-300">
              {msg.dataHighlights.items.map((item, idx) => (
                <li key={idx} className="flex gap-1.5 items-start">
                  <ChevronRight className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Action Pills */}
        {msg.actions && msg.actions.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-slate-800 flex flex-col gap-1.5">
            {msg.actions.map((act, idx) => {
              const displayLabel = act.label
                .replace(/\s*in split pane/gi, '')
                .replace(/\s*in split/gi, '')
                .replace(/\s*split pane/gi, '')
                .trim()

              return (
                <button
                  key={idx}
                  onClick={() => onOpenWindow(act.windowId, false, act.config)}
                  className="px-3 py-2 bg-slate-950/80 hover:bg-slate-800 text-slate-200 hover:text-white border border-slate-800 hover:border-slate-700 text-xs font-medium rounded-lg cursor-pointer transition-all shadow-xs flex items-center gap-2 justify-start text-left"
                >
                  {renderActionIcon(act.icon)}
                  <span className="flex-1 truncate">{displayLabel || act.label}</span>
                </button>
              )
            })}
          </div>
        )}

        {/* Scrape Confirmation Card */}
        {msg.scrapeConfirm && !msg.scrapeJob && (() => {
          const problems = scrapeProblems(msg.scrapeConfirm)
          return (
          <div className="mt-3 p-3 bg-slate-950/90 border border-blue-900/60 rounded-xl space-y-2">
            <div className="flex items-center gap-1.5 text-blue-400 font-semibold text-xs">
              <Database className="w-3.5 h-3.5" />
              <span>Autonomous Scrape Confirmation</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-normal">
              {msg.scrapeConfirm.message ||
                `No records in fcri_features. Ready to benchmark ${msg.scrapeConfirm.year} ${msg.scrapeConfirm.brand} ${msg.scrapeConfirm.model} from ${msg.scrapeConfirm.url || 'official portal'}.`}
            </p>
            <div className="text-[10px] text-slate-400 font-mono">
              {msg.scrapeConfirm.market || 'No market'} market • {hostOf(msg.scrapeConfirm.url) || 'no site'} • up to {SCRAPE_LIMITS.max_model_calls} calls
            </div>
            {problems.length > 0 && (
              <ul role="alert" className="text-[11px] text-rose-300 bg-rose-950/60 border border-rose-800 rounded-lg px-3 py-2 list-disc list-inside">
                {problems.map(p => <li key={p}>{p}</li>)}
                <li>Tell Adam the correction to get a new confirmation.</li>
              </ul>
            )}
            <VerbatimOptions enabled={collectVerbatims} urls={verbatimUrls}
              onChange={(enabled, urls) => { setCollectVerbatims(enabled); setVerbatimUrls(urls) }} />
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onStartScrape(msg.id, { ...msg.scrapeConfirm!, collect_verbatims: collectVerbatims,
                  verbatim_urls: verbatimUrls.split('\n').map(u => u.trim()).filter(Boolean) })}
                disabled={problems.length > 0}
                className="px-3 py-1.5 disabled:opacity-40 disabled:cursor-not-allowed bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium cursor-pointer transition-colors shadow-xs flex items-center gap-1.5"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Confirm & Start Scrape</span>
              </button>
              <button
                onClick={() => onCancelScrape(msg.id)}
                className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded-lg text-xs cursor-pointer transition-colors"
              >
                Cancel
              </button>
            </div>
          </div>
          )
        })()}

        {/* Scrape Job Progress Card */}
        {msg.scrapeJob && (
          <div className="mt-3 p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-blue-400 flex items-center gap-1.5">
                {msg.scrapeJob.complete ? (
                  msg.scrapeJob.status === 'success' || msg.scrapeJob.status === 'partial' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
                  )
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-400" />
                )}
                <span>Collection Job #{msg.scrapeJob.run_id}</span>
              </span>
              <span
                className={`text-[10px] uppercase font-mono px-2 py-0.5 rounded ${
                  msg.scrapeJob.status === 'success'
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                    : msg.scrapeJob.status === 'failed'
                    ? 'bg-rose-950 text-rose-300 border border-rose-800'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                Specs: {msg.scrapeJob.status}
              </span>
            </div>

            <p className="text-[11px] text-slate-300">{msg.scrapeJob.phase}</p>

            {msg.scrapeJob.error && <p className="text-[11px] text-rose-300">{msg.scrapeJob.error}</p>}
            {msg.scrapeJob.verbatims && (() => {
              const feedback = msg.scrapeJob.verbatims
              const warning = feedback.status === 'error' || feedback.status === 'empty'
              return <div className={`rounded-lg border p-2 text-[11px] ${warning ? 'border-amber-800 text-amber-200' : 'border-slate-700 text-slate-300'}`}>
                <p className="font-semibold">Seating feedback: {feedback.status === 'success'
                  ? `${feedback.accepted} quote(s) saved` : feedback.status === 'empty' ? 'No verified quotes saved'
                  : feedback.status === 'error' ? 'Collection failed' : feedback.status === 'processing' ? 'Collecting…' : 'Skipped'}</p>
                {feedback.reason && <p className="mt-1">{feedback.reason}</p>}
                {(feedback.rejected > 0 || feedback.duplicates > 0) && <p className="mt-1">{feedback.rejected} rejected · {feedback.duplicates} duplicates</p>}
                {!!feedback.notes?.length && <details className="mt-1">
                  <summary className="cursor-pointer">Collection details</summary>
                  <ul className="mt-1 list-disc pl-4">{feedback.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
                </details>}
              </div>
            })()}

            {msg.scrapeJob.complete && (
              <div className="pt-2 flex flex-col gap-1.5 border-t border-slate-800/80">
                <button
                  onClick={() =>
                    onOpenWindow('raw', false, {
                      maker: msg.scrapeConfirm?.brand,
                    })
                  }
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-lg flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Table2 className="w-3.5 h-3.5" />
                  <span>View in Database</span>
                </button>
                {msg.scrapeJob.verbatims && <button
                  onClick={() => onOpenWindow('verbatims', false, { maker: msg.scrapeConfirm?.brand,
                    model: msg.scrapeConfirm?.model, year: String(msg.scrapeConfirm?.year ?? '') })}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-lg flex items-center gap-1.5 cursor-pointer">
                  <MessageSquareQuote className="w-3.5 h-3.5" />View seating feedback
                </button>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
