import { useState } from 'react'
import { ToolExecution, ExecutionStatus } from '../../types'

const STATUS_CONFIG: Record<ExecutionStatus, { label: string; color: string; pulse?: boolean }> = {
  pending: { label: '等待中', color: 'bg-yellow-400/20 text-yellow-600 dark:text-yellow-400' },
  confirmed: { label: '已确认', color: 'bg-blue-400/20 text-blue-600 dark:text-blue-400' },
  running: { label: '运行中', color: 'bg-blue-400/20 text-blue-600 dark:text-blue-400', pulse: true },
  success: { label: '成功', color: 'bg-green-400/20 text-green-600 dark:text-green-400' },
  failed: { label: '失败', color: 'bg-red-400/20 text-red-600 dark:text-red-400' },
  aborted: { label: '已中止', color: 'bg-slate-400/20 text-slate-500 dark:text-slate-400' },
}

function truncateParams(json: string, max = 50): string {
  try {
    const text = typeof json === 'string' ? json : JSON.stringify(json)
    return text.length > max ? text.slice(0, max) + '…' : text
  } catch {
    return ''
  }
}

function formatParams(json: string): string {
  try {
    return JSON.stringify(JSON.parse(json), null, 2)
  } catch {
    return json || ''
  }
}

function formatDuration(ms: number | null): string {
  if (ms == null) return ''
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

interface ExecutionEntryProps {
  execution: ToolExecution
}

export function ExecutionEntry({ execution }: ExecutionEntryProps) {
  const [expanded, setExpanded] = useState(false)
  const cfg = STATUS_CONFIG[execution.resultStatus] ?? STATUS_CONFIG.pending

  return (
    <div
      className="rounded-md bg-slate-50/80 dark:bg-slate-800/40 transition-colors"
    >
      {/* Collapsed row */}
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 text-xs py-1.5 px-2 cursor-pointer hover:bg-slate-100/80 dark:hover:bg-slate-700/40 rounded-md transition-colors"
      >
        {/* Expand indicator */}
        <svg
          className={`w-3 h-3 text-slate-400 shrink-0 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
        </svg>

        {/* Tool name */}
        <span className="font-mono font-medium text-slate-700 dark:text-slate-300 shrink-0">
          {execution.toolName}
        </span>

        {/* Params summary */}
        <span className="text-slate-400 dark:text-slate-500 truncate flex-1 min-w-0 text-left">
          {truncateParams(execution.parametersJson)}
        </span>

        {/* Duration */}
        {execution.durationMs != null && (
          <span className="text-slate-400 dark:text-slate-500 shrink-0">
            {formatDuration(execution.durationMs)}
          </span>
        )}

        {/* Status badge */}
        <span
          className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${cfg.color} ${cfg.pulse ? 'animate-pulse' : ''}`}
        >
          {cfg.label}
        </span>
      </button>

      {/* Expanded details */}
      {expanded && (
        <div className="px-3 pb-2 pt-1 border-t border-slate-200/40 dark:border-slate-700/40 space-y-2">
          {/* Full parameters */}
          <div>
            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">参数</p>
            <pre className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-900/40 rounded p-2 overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
              {formatParams(execution.parametersJson)}
            </pre>
          </div>

          {/* Error message (only for failed) */}
          {execution.resultStatus === 'failed' && execution.errorMessage && (
            <div>
              <p className="text-[10px] font-medium text-red-500 dark:text-red-400 mb-1">错误</p>
              <p className="text-[11px] text-red-600 dark:text-red-400 bg-red-50/80 dark:bg-red-900/20 rounded p-2 break-all">
                {execution.errorMessage}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
