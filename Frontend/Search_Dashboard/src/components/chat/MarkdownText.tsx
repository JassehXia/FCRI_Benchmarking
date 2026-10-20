import { type ReactNode } from 'react'

/**
 * Parses inline formatting: bold (**text**), italic (*text* or _text_), and inline code (`code`).
 * Streaming-safe: handles incomplete tokens gracefully.
 */
function renderInline(text: string): ReactNode[] {
  // Regex matches: code `...`, bold **...**, or italic *...*
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|_[^_]+_)/g
  const parts = text.split(tokenRegex)

  return parts.map((part, index) => {
    if (!part) return null

    // Inline code: `...`
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={index}
          className="px-1 py-0.5 mx-0.5 bg-slate-950/80 text-blue-300 border border-slate-800 rounded font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      )
    }

    // Bold: **...**
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={index} className="font-semibold text-slate-100">
          {part.slice(2, -2)}
        </strong>
      )
    }

    // Italic: *...* or _..._
    if (
      ((part.startsWith('*') && part.endsWith('*')) ||
        (part.startsWith('_') && part.endsWith('_'))) &&
      part.length >= 2
    ) {
      return (
        <em key={index} className="italic text-slate-300">
          {part.slice(1, -1)}
        </em>
      )
    }

    // Normal text
    return <span key={index}>{part}</span>
  })
}

/**
 * Clean, lightweight, zero-dependency Markdown renderer tailored for AI Chat streaming.
 * Handles headings (###), bullet lists (* or -), numbered lists (1.), and paragraphs.
 */
export default function MarkdownText({ content }: { content: string }) {
  if (!content) return null

  // Split lines
  const lines = content.split('\n')
  const elements: ReactNode[] = []
  let currentList: { type: 'ul' | 'ol'; items: ReactNode[] } | null = null

  function flushList() {
    if (currentList) {
      if (currentList.type === 'ul') {
        elements.push(
          <ul key={`list_${elements.length}`} className="my-1.5 space-y-1 pl-4 list-disc marker:text-slate-500">
            {currentList.items.map((item, i) => (
              <li key={i} className="text-slate-200 leading-relaxed text-xs">
                {item}
              </li>
            ))}
          </ul>
        )
      } else {
        elements.push(
          <ol key={`list_${elements.length}`} className="my-1.5 space-y-1 pl-4 list-decimal marker:text-slate-500">
            {currentList.items.map((item, i) => (
              <li key={i} className="text-slate-200 leading-relaxed text-xs">
                {item}
              </li>
            ))}
          </ol>
        )
      }
      currentList = null
    }
  }

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i]
    const trimmed = rawLine.trim()

    // Empty line -> paragraph separator
    if (!trimmed) {
      flushList()
      continue
    }

    // Headings
    if (trimmed.startsWith('### ')) {
      flushList()
      elements.push(
        <h4 key={i} className="text-xs font-bold text-slate-100 uppercase tracking-wider mt-3 mb-1.5 flex items-center gap-1.5">
          {renderInline(trimmed.slice(4))}
        </h4>
      )
      continue
    }
    if (trimmed.startsWith('## ')) {
      flushList()
      elements.push(
        <h3 key={i} className="text-sm font-bold text-slate-100 mt-3 mb-1.5">
          {renderInline(trimmed.slice(3))}
        </h3>
      )
      continue
    }
    if (trimmed.startsWith('# ')) {
      flushList()
      elements.push(
        <h2 key={i} className="text-base font-bold text-white mt-3.5 mb-2">
          {renderInline(trimmed.slice(2))}
        </h2>
      )
      continue
    }

    // Bullet list: * ... or - ... or • ...
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/)
    if (bulletMatch) {
      if (!currentList || currentList.type !== 'ul') {
        flushList()
        currentList = { type: 'ul', items: [] }
      }
      currentList.items.push(renderInline(bulletMatch[1]))
      continue
    }

    // Numbered list: 1. ...
    const numberMatch = trimmed.match(/^(\d+)\.\s+(.*)$/)
    if (numberMatch) {
      if (!currentList || currentList.type !== 'ol') {
        flushList()
        currentList = { type: 'ol', items: [] }
      }
      currentList.items.push(renderInline(numberMatch[2]))
      continue
    }

    // Regular line / paragraph
    flushList()
    elements.push(
      <p key={i} className="text-xs leading-relaxed text-slate-200 mb-1.5 last:mb-0">
        {renderInline(trimmed)}
      </p>
    )
  }

  flushList()

  return <div className="space-y-1">{elements}</div>
}

