import { useState } from 'react'

// ── Segment types ──────────────────────────────────────────────────

export type Segment =
  | { type: 'thinking'; content: string; isStreaming: boolean }
  | { type: 'text'; content: string }

/**
 * Parse raw LLM content into an ordered list of thinking/text segments.
 * Handles any number of <think>…</think> blocks in any position.
 */
export function parseSegments(content: string): Segment[] {
  const segments: Segment[] = []
  let remaining = content

  while (remaining.length > 0) {
    const thinkStart = remaining.indexOf('<think>')

    if (thinkStart === -1) {
      // No more <think> tags — rest is plain text
      segments.push({ type: 'text', content: remaining })
      break
    }

    // Text before this <think> block
    if (thinkStart > 0) {
      const before = remaining.slice(0, thinkStart)
      if (before.trim()) segments.push({ type: 'text', content: before })
    }

    const afterOpen = remaining.slice(thinkStart + 7) // skip '<think>'
    const thinkEnd = afterOpen.indexOf('</think>')

    if (thinkEnd === -1) {
      // Unclosed block — still streaming inside <think>
      segments.push({ type: 'thinking', content: afterOpen, isStreaming: true })
      break
    }

    // Closed block
    segments.push({
      type: 'thinking',
      content: afterOpen.slice(0, thinkEnd).trim(),
      isStreaming: false,
    })
    remaining = afterOpen.slice(thinkEnd + 8) // skip '</think>'
  }

  return segments
}

/**
 * Backward-compat helper: returns the first thinking block + joined text.
 * Kept for any code that still calls it, but prefer parseSegments directly.
 */
export function parseThinking(content: string): {
  thinking: string | null
  answer: string
  isThinking: boolean
} {
  const segs = parseSegments(content)
  const thinkSeg = segs.find((s): s is Extract<Segment, { type: 'thinking' }> => s.type === 'thinking')
  const answer = segs
    .filter((s): s is Extract<Segment, { type: 'text' }> => s.type === 'text')
    .map((s) => s.content)
    .join('\n\n')
    .trim()

  if (!thinkSeg) return { thinking: null, answer: content, isThinking: false }
  return { thinking: thinkSeg.content, answer, isThinking: thinkSeg.isStreaming }
}

// ── ThinkingBlock component ────────────────────────────────────────

interface ThinkingBlockProps {
  thinking: string
  isThinking?: boolean
  defaultExpanded?: boolean
}

export function ThinkingBlock({
  thinking,
  isThinking = false,
  defaultExpanded = false,
}: ThinkingBlockProps) {
  const [expanded, setExpanded] = useState(defaultExpanded)

  return (
    <div className="mb-2.5 rounded-xl border border-violet-200/70 dark:border-violet-800/50 bg-violet-50/60 dark:bg-violet-950/30 overflow-hidden text-[13px]">
      {/* Header */}
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-violet-100/50 dark:hover:bg-violet-900/30 transition-colors"
      >
        <svg
          className={`w-3.5 h-3.5 shrink-0 ${isThinking ? 'text-violet-500 animate-pulse' : 'text-violet-400 dark:text-violet-500'}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8}
            d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
        </svg>

        <span className={`font-medium ${isThinking ? 'text-violet-600 dark:text-violet-400' : 'text-violet-500 dark:text-violet-400'}`}>
          {isThinking ? '思考中…' : '思考过程'}
        </span>

        {isThinking && (
          <span className="flex gap-1 items-center ml-0.5">
            <span className="w-1 h-1 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-1 h-1 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-1 h-1 bg-violet-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
          </span>
        )}

        <svg
          className={`w-3.5 h-3.5 ml-auto text-violet-400 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Body */}
      {expanded && (
        <div className="px-3 pb-3 pt-0.5 border-t border-violet-200/60 dark:border-violet-800/40">
          <p className="whitespace-pre-wrap text-violet-700/80 dark:text-violet-300/70 leading-relaxed">
            {thinking}
            {isThinking && (
              <span className="inline-block w-0.5 h-3.5 bg-violet-400 animate-pulse ml-0.5 align-middle rounded-full" />
            )}
          </p>
        </div>
      )}
    </div>
  )
}
