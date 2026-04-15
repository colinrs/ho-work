import { useState } from 'react'
import { useArtifactStore, Artifact } from '../../stores/artifactStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'
import { useExecutionStore } from '../../stores/executionStore'

function FileIcon({ type }: { type: Artifact['type'] }) {
  if (type === 'image') {
    return (
      <svg className="w-4 h-4 text-purple-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    )
  }
  if (type === 'pdf') {
    return (
      <svg className="w-4 h-4 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z" />
      </svg>
    )
  }
  return (
    <svg className="w-4 h-4 text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  )
}

function ArtifactPreview({ artifact }: { artifact: Artifact }) {
  const [expanded, setExpanded] = useState(false)

  if (artifact.type === 'image') {
    return (
      <div className="mt-2 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
        <img src={`file://${artifact.path}`} alt={artifact.filename} className="w-full object-cover max-h-40" />
      </div>
    )
  }

  if ((artifact.type === 'code' || artifact.type === 'text') && artifact.content) {
    const preview = expanded ? artifact.content : artifact.content.slice(0, 300)
    const truncated = !expanded && artifact.content.length > 300
    return (
      <div className="mt-2">
        <pre className="text-[10px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 rounded-lg p-2 overflow-x-auto whitespace-pre-wrap break-all">
          {preview}{truncated && '…'}
        </pre>
        {truncated && (
          <button onClick={() => setExpanded(true)} className="text-[10px] text-primary-500 hover:text-primary-600 mt-1">
            展开全部
          </button>
        )}
      </div>
    )
  }

  return null
}

function ToolStatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    pending: 'bg-slate-100 dark:bg-slate-700 text-slate-500',
    running: 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400',
    success: 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400',
    failed: 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400',
    aborted: 'bg-slate-100 dark:bg-slate-700 text-slate-500',
  }
  const labels: Record<string, string> = {
    pending: '待执行', running: '执行中', success: '成功', failed: '失败', aborted: '中止',
  }
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${colors[status] ?? 'bg-slate-100 text-slate-500'}`}>
      {labels[status] ?? status}
    </span>
  )
}

export function ArtifactSidebar() {
  const { setArtifactSidebarOpen } = useUIStore()
  const { activeSessionId } = useSessionStore()
  const { artifacts } = useArtifactStore()
  const { executions } = useExecutionStore()

  const [openSections, setOpenSections] = useState({ artifacts: true, tools: true })
  const [expandedArtifactId, setExpandedArtifactId] = useState<string | null>(null)

  const sessionArtifacts = activeSessionId ? (artifacts[activeSessionId] ?? []) : []
  const sessionExecutions = activeSessionId ? (executions[activeSessionId] ?? []) : []
  const recentExecutions = sessionExecutions.slice(-10).reverse()

  const toggleSection = (key: 'artifacts' | 'tools') => {
    setOpenSections((s) => ({ ...s, [key]: !s[key] }))
  }

  return (
    <div className="flex flex-col w-[280px] shrink-0 h-full border-l border-slate-200/60 dark:border-slate-800/60 bg-surface-50 dark:bg-dark-bg">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/60 dark:border-slate-800/60 shrink-0">
        <span className="text-sm font-medium text-slate-700 dark:text-slate-200">产物</span>
        <button
          onClick={() => setArtifactSidebarOpen(false)}
          className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Artifacts section */}
        <div>
          <button
            onClick={() => toggleSection('artifacts')}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <span>产物文件 ({sessionArtifacts.length})</span>
            <svg
              className={`w-3.5 h-3.5 transition-transform ${openSections.artifacts ? '' : '-rotate-90'}`}
              fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {openSections.artifacts && (
            <div className="px-3 pb-2 space-y-2">
              {sessionArtifacts.length === 0 ? (
                <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center py-4">
                  暂无产物文件
                </p>
              ) : (
                sessionArtifacts.map((artifact) => {
                  const isExpanded = expandedArtifactId === artifact.id
                  return (
                  <div
                    key={artifact.id}
                    className="rounded-lg bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60 overflow-hidden"
                  >
                    <button
                      className="w-full flex items-center gap-2 p-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-700/40 transition-colors"
                      onClick={() => setExpandedArtifactId(isExpanded ? null : artifact.id)}
                    >
                      <FileIcon type={artifact.type} />
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate flex-1">
                        {artifact.filename}
                      </span>
                      <svg
                        className={`w-3 h-3 text-slate-400 shrink-0 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        fill="none" stroke="currentColor" viewBox="0 0 24 24"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>
                    {isExpanded && (
                      <div className="px-2.5 pb-2.5">
                        <p className="text-[10px] text-slate-400 dark:text-slate-500 mb-1 font-mono truncate">
                          {artifact.path}
                        </p>
                        <ArtifactPreview artifact={artifact} />
                      </div>
                    )}
                  </div>
                  )
                })
              )}
            </div>
          )}
        </div>

        <div className="border-t border-slate-200/40 dark:border-slate-800/40" />

        {/* Tool executions section */}
        <div>
          <button
            onClick={() => toggleSection('tools')}
            className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <span>工具执行 ({sessionExecutions.length})</span>
            <svg
              className={`w-3.5 h-3.5 transition-transform ${openSections.tools ? '' : '-rotate-90'}`}
              fill="none" stroke="currentColor" viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {openSections.tools && (
            <div className="px-3 pb-2 space-y-1.5">
              {recentExecutions.length === 0 ? (
                <p className="text-[11px] text-slate-400 dark:text-slate-500 text-center py-4">
                  暂无工具执行记录
                </p>
              ) : (
                recentExecutions.map((exec) => (
                  <div
                    key={exec.id}
                    className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-800/60 border border-slate-200/60 dark:border-slate-700/60"
                  >
                    <span className="text-xs font-mono text-slate-600 dark:text-slate-300 truncate flex-1">
                      {exec.toolName}
                    </span>
                    <ToolStatusBadge status={exec.resultStatus ?? 'pending'} />
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
