import { useState } from 'react'
import { useFloatStore } from '../stores/floatStore'

export function FloatResponse() {
  const { answer, isStreaming, copyAnswer } = useFloatStore()
  const [copied, setCopied] = useState(false)

  if (!answer && !isStreaming) return null

  const handleCopy = async () => {
    await copyAnswer()
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="relative flex-1 min-h-0 overflow-y-auto rounded-xl bg-white/60 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 p-3">
      {/* 复制按钮 */}
      {answer && !isStreaming && (
        <button
          onClick={handleCopy}
          title="复制回答"
          className="absolute top-2 right-2 flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors cursor-pointer"
        >
          {copied ? (
            <>
              <svg className="w-3.5 h-3.5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              已复制
            </>
          ) : (
            <>
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
              </svg>
              复制
            </>
          )}
        </button>
      )}

      <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed pr-16">
        {answer}
        {isStreaming && (
          <span className="inline-block w-1.5 h-4 ml-0.5 bg-blue-500 animate-pulse rounded-sm align-middle" />
        )}
      </p>
    </div>
  )
}
