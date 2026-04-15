import { useState } from 'react'
import { Citation } from '../../types'

interface Props {
  citations: Citation[]
}

export function CitationBlock({ citations }: Props) {
  const [expanded, setExpanded] = useState(true)
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null)
  const [openIdx, setOpenIdx] = useState<number | null>(null)

  if (citations.length === 0) return null

  const copy = async (text: string, idx: number) => {
    await navigator.clipboard.writeText(text)
    setCopiedIdx(idx)
    setTimeout(() => setCopiedIdx(null), 1500)
  }

  return (
    <div className="mt-2 border border-slate-200 dark:border-slate-700/60 rounded-xl overflow-hidden text-sm">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors duration-150 cursor-pointer"
      >
        <span className="flex items-center gap-1.5 font-medium text-xs">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
          </svg>
          知识库来源 ({citations.length})
        </span>
        <svg
          className={`w-3.5 h-3.5 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {expanded && (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {citations.map((c, i) => (
            <div key={i} className="px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-blue-600 dark:text-blue-400 truncate">
                  来源{i + 1}: {c.filename}{c.page != null ? ` · 第${c.page}页` : ''}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => copy(c.chunkText, i)}
                    className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {copiedIdx === i ? '✓ 已复制' : '复制'}
                  </button>
                  <button
                    onClick={() => setOpenIdx(openIdx === i ? null : i)}
                    className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    {openIdx === i ? '收起' : '展开'}
                  </button>
                </div>
              </div>
              {openIdx === i && (
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2.5 whitespace-pre-wrap leading-relaxed">
                  {c.chunkText}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
