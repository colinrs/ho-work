import { parseSegments } from './ThinkingBlock'

interface Props {
  content: string
}

export function StreamingMessage({ content }: Props) {
  const segments = parseSegments(content)
  // Only show text segments; thinking blocks are filtered out
  const textSegments = segments.filter((s) => s.type === 'text')
  const hasText = textSegments.some((s) => s.content.trim().length > 0)

  return (
    <div className="flex gap-3">
      {/* Avatar */}
      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-surface-100 to-surface-200 dark:from-slate-700 dark:to-slate-800 flex items-center justify-center mt-1 shadow-sm">
        <svg className="w-4 h-4 text-slate-500 dark:text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
        </svg>
      </div>

      {/* Content */}
      <div className="max-w-[75%] flex flex-col items-start">
        {/* Label */}
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">AI</span>
          <span className="flex items-center gap-1 text-[10px] text-primary-500">
            <span className="w-1.5 h-1.5 bg-primary-400 rounded-full animate-pulse" />
            正在生成...
          </span>
        </div>

        {/* Bubble */}
        <div className="relative px-4 py-3 rounded-2xl rounded-tl-md bg-white dark:bg-slate-800/90 text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed shadow-soft border border-slate-100/80 dark:border-slate-700/50 w-full">
          {/* Tail decoration */}
          <div
            className="absolute top-0 -left-1.5 w-3 h-3 bg-white dark:bg-slate-800 rounded-bl-lg"
            style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
          />

          {!hasText ? (
            /* Nothing visible yet (only thinking or empty) — show dots */
            <span className="flex gap-2 items-center h-5 px-1">
              <span className="w-2 h-2 bg-primary-300 dark:bg-primary-500 rounded-full thinking-dot" />
              <span className="w-2 h-2 bg-primary-300 dark:bg-primary-500 rounded-full thinking-dot" />
              <span className="w-2 h-2 bg-primary-300 dark:bg-primary-500 rounded-full thinking-dot" />
            </span>
          ) : (
            textSegments.map((seg, i) => {
              const isLast = i === textSegments.length - 1
              return (
                <span key={i} className="whitespace-pre-wrap">
                  {seg.content}
                  {isLast && (
                    <span className="inline-block w-0.5 h-4 bg-primary-400 animate-pulse ml-0.5 align-middle rounded-full" />
                  )}
                </span>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
