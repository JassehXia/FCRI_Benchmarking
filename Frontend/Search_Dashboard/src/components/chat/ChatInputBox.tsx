import { useState, type ReactNode } from 'react'
import { Send, Sparkles } from 'lucide-react'

export default function ChatInputBox({
  onSend,
  isTyping,
  isLanding,
  toolbar,
}: {
  onSend: (query?: string) => void
  isTyping: boolean
  isLanding?: boolean
  /** Buttons shown just above the text box, inside the same panel. */
  toolbar?: ReactNode
}) {
  const [input, setInput] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!input.trim() || isTyping) return
    onSend(input)
    setInput('')
  }

  if (isLanding) {
    return (
      <div className="p-4 bg-slate-950/90 border-t border-slate-800/80 shrink-0">
        <div className="max-w-3xl mx-auto w-full">
          {toolbar && <div className="flex items-center gap-2 mb-2.5">{toolbar}</div>}
          <form onSubmit={handleSubmit} data-tour="chat-input" className="relative flex items-center">
            <input
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="Ask Adam about seating, head-to-head shootouts, or market penetration..."
              className="w-full bg-slate-900 text-white border border-slate-700/80 focus:border-blue-500 rounded-xl pl-4 pr-24 py-3 text-sm focus:outline-none placeholder:text-slate-500 shadow-lg focus:ring-1 focus:ring-blue-500/50"
            />
            <button
              type="submit"
              disabled={!input.trim() || isTyping}
              className="absolute right-2 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg font-medium text-xs cursor-pointer shadow-md flex items-center gap-1.5 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
          <div className="flex items-center justify-between text-[11px] text-slate-500 mt-2 px-1">
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-blue-400" />
              <span>Adam queries 700+ verified vehicle trims in real time</span>
            </span>
            <span className="font-mono text-[10px]">Press Enter to send</span>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="p-2.5 bg-slate-900 border-t border-slate-800 shrink-0">
      {toolbar && <div className="flex items-center gap-1.5 mb-2">{toolbar}</div>}
      <form onSubmit={handleSubmit} data-tour="chat-input" className="flex items-center gap-1.5">
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Ask Adam about seats, trims, or find a vehicle..."
          className="flex-1 bg-slate-950 text-white border border-slate-800 focus:border-blue-500 rounded-lg px-3 py-1.5 text-xs focus:outline-none placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={!input.trim() || isTyping}
          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg font-medium text-xs cursor-pointer shadow-xs flex items-center gap-1 transition-colors"
        >
          <Send className="w-3 h-3" />
          <span>Send</span>
        </button>
      </form>
    </div>
  )
}
