import { useEffect } from 'react'
import { useExecutionStore } from '../../stores/executionStore'

function getSensitivityBadge(toolName: string): { label: string; classes: string } {
  const lower = toolName.toLowerCase()
  if (/execute|run|shell|bash|cmd/.test(lower)) {
    return { label: '执行级', classes: 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400' }
  }
  if (/write|create|delete|remove|update|save|mkdir|rename/.test(lower)) {
    return { label: '写入级', classes: 'bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400' }
  }
  return { label: '读取级', classes: 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400' }
}

function formatParamValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return '—'
  return JSON.stringify(value)
}

function isPathLike(value: string): boolean {
  return /^[/~]|^[A-Za-z]:\\/.test(value) || value.includes('/')
}

export function ConfirmationDialog() {
  const { pendingConfirmation, confirmExecution, rejectExecution } = useExecutionStore()

  useEffect(() => {
    if (!pendingConfirmation) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') rejectExecution(pendingConfirmation.executionId)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [pendingConfirmation, rejectExecution])

  if (!pendingConfirmation) return null

  const { executionId, toolName, params, previewMarkdown } = pendingConfirmation

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) {
      rejectExecution(executionId)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onClick={handleBackdropClick}
    >
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden border border-slate-200/60 dark:border-slate-700/60">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/60 dark:border-slate-700/60">
          <div className="flex items-center gap-2 mb-1">
            <h2 className="text-base font-semibold text-slate-800 dark:text-slate-100">
              确认操作
            </h2>
            {(() => {
              const badge = getSensitivityBadge(toolName)
              return (
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${badge.classes}`}>
                  {badge.label}
                </span>
              )
            })()}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
            {toolName}
          </p>
        </div>

        {/* Body */}
        <div className="px-5 py-4 space-y-3 max-h-80 overflow-y-auto">
          {/* Preview markdown */}
          <div>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
              操作预览
            </p>
            <pre className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 rounded-lg p-3 whitespace-pre-wrap break-words leading-relaxed border border-slate-200/40 dark:border-slate-700/40">
              {previewMarkdown}
            </pre>
          </div>

          {/* Params summary */}
          {Object.keys(params).length > 0 && (
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                参数
              </p>
              <div className="rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200/40 dark:border-slate-700/40 divide-y divide-slate-200/40 dark:divide-slate-700/40 overflow-hidden">
                {Object.entries(params).map(([key, value]) => {
                  const strVal = formatParamValue(value)
                  const truncated = strVal.length > 100 ? strVal.slice(0, 100) + '…' : strVal
                  const isPath = typeof value === 'string' && isPathLike(value)
                  return (
                    <div key={key} className="flex items-start gap-2 px-3 py-2">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0 min-w-[80px]">{key}</span>
                      <div className="flex items-center gap-1 min-w-0">
                        {isPath && (
                          <svg className="w-3 h-3 text-slate-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                          </svg>
                        )}
                        <span className="text-xs text-slate-700 dark:text-slate-300 font-mono break-all">{truncated}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-end gap-2">
          <button
            onClick={() => rejectExecution(executionId)}
            className="px-4 py-1.5 text-sm font-medium rounded-lg text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors cursor-pointer"
          >
            拒绝
          </button>
          <button
            onClick={() => confirmExecution(executionId)}
            className="px-4 py-1.5 text-sm font-medium rounded-lg text-white bg-green-600 hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-500 transition-colors cursor-pointer"
          >
            确认执行
          </button>
        </div>
      </div>
    </div>
  )
}
