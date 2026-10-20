import { useState } from 'react'
import { Send } from 'lucide-react'

export default function ChatInputBox({
  onSend,
  isTyping,
}: {
  onSend: (query?: string) => void
  isTyping: boolean
}) {
  const [input, setInput] = useState('')

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!input.trim() || isTyping) return
    onSend(input)
    setInput('')
  }

  return (
    <div className="p-2.5 bg-slate-900 border-t border-slate-800 shrink-0">
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Ask Copilot about seats, trims, or find a vehicle..."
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
