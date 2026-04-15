import { useState } from 'react'
import { useExecutionStore } from '../../stores/executionStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useWorkflowStore } from '../../stores/workflowStore'
import { ExecutionStatus } from '../../types'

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

function formatDuration(ms: number | null): string {
  if (ms == null) return ''
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

// ── Workflow Intervention Panel ───────────────────────────────────

function WorkflowTab() {
  const { workflows, runtimes, activeWorkflowId, controlWorkflow, setActiveWorkflow, subscribeToWorkflow } =
    useWorkflowStore()

  const runningWorkflows = workflows.filter((w) =>
    w.status === 'running' || w.status === 'paused' ||
    runtimes[w.id]?.status === 'running' || runtimes[w.id]?.status === 'paused'
  )

  if (runningWorkflows.length === 0) {
    return (
      <p className="text-xs text-slate-400 dark:text-slate-500 py-3 text-center">
        暂无运行中的工作流
      </p>
    )
  }

  return (
    <div className="space-y-2">
      {runningWorkflows.map((wf) => {
        const rt = runtimes[wf.id]
        const status = rt?.status ?? wf.status
        const failedNodeId = rt?.failedNodeId
        const completedCount = Object.values(rt?.nodeStates ?? {}).filter((s) => s.status === 'completed').length
        const totalNodes = (() => {
          try { return JSON.parse(wf.graphJson).nodes?.length ?? 0 } catch { return 0 }
        })()

        const statusColor = status === 'running' ? 'text-blue-500' : status === 'paused' ? 'text-amber-500' : 'text-slate-400'
        const statusLabel = status === 'running' ? '执行中' : status === 'paused' ? '已暂停' : status

        return (
          <div
            key={wf.id}
            className={`rounded-lg border px-3 py-2 ${
              activeWorkflowId === wf.id
                ? 'border-primary-300 dark:border-primary-700 bg-primary-50/60 dark:bg-primary-900/20'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40'
            }`}
          >
            <div
              className="flex items-center gap-2 cursor-pointer mb-1.5"
              onClick={() => { setActiveWorkflow(wf.id); subscribeToWorkflow(wf.id) }}
            >
              {status === 'running' && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse shrink-0" />}
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate flex-1">{wf.name}</span>
              <span className={`text-[10px] font-medium ${statusColor}`}>{statusLabel}</span>
            </div>

            {totalNodes > 0 && (
              <div className="mb-1.5">
                <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                  <span>进度</span>
                  <span>{completedCount}/{totalNodes}</span>
                </div>
                <div className="h-1 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-primary-400 rounded-full transition-all duration-300"
                    style={{ width: totalNodes > 0 ? `${(completedCount / totalNodes) * 100}%` : '0%' }}
                  />
                </div>
              </div>
            )}

            <div className="flex gap-1.5 flex-wrap">
              {status === 'running' && (
                <button
                  onClick={() => controlWorkflow(wf.id, 'pause')}
                  className="text-[10px] px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400 rounded hover:bg-amber-200 transition-colors"
                >
                  暂停
                </button>
              )}
              {status === 'paused' && (
                <button
                  onClick={() => controlWorkflow(wf.id, 'resume')}
                  className="text-[10px] px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded hover:bg-blue-200 transition-colors"
                >
                  继续
                </button>
              )}
              {(status === 'running' || status === 'paused') && (
                <button
                  onClick={() => controlWorkflow(wf.id, 'cancel')}
                  className="text-[10px] px-2 py-0.5 bg-red-100 dark:bg-red-900/30 text-red-500 dark:text-red-400 rounded hover:bg-red-200 transition-colors"
                >
                  取消
                </button>
              )}
              {status === 'failed' && failedNodeId && (
                <button
                  onClick={() => controlWorkflow(wf.id, 'retry', failedNodeId)}
                  className="text-[10px] px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-400 rounded hover:bg-green-200 transition-colors"
                >
                  重试
                </button>
              )}
              {status === 'failed' && failedNodeId && (
                <button
                  onClick={() => controlWorkflow(wf.id, 'skip', failedNodeId)}
                  className="text-[10px] px-2 py-0.5 bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 rounded hover:bg-slate-200 transition-colors"
                >
                  跳过
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────

type ConsoleTab = 'tools' | 'workflow'

export function ExecutionConsole() {
  const { activeSessionId } = useSessionStore()
  const { executions, consoleExpanded, toggleConsole, exportLog } = useExecutionStore()
  const { workflows, runtimes } = useWorkflowStore()
  const [activeTab, setActiveTab] = useState<ConsoleTab>('tools')

  const sessionExecs = activeSessionId ? (executions[activeSessionId] ?? []) : []
  const runningCount = workflows.filter((w) => {
    const s = runtimes[w.id]?.status ?? w.status
    return s === 'running' || s === 'paused'
  }).length

  const handleExport = () => {
    if (activeSessionId) exportLog(activeSessionId)
  }

  return (
    <div className="border-t border-slate-200/60 dark:border-slate-700/60 bg-white/60 dark:bg-dark-surface/60 backdrop-blur-sm">
      {/* Header */}
      <div className="flex items-center">
        <button
          onClick={toggleConsole}
          className="flex-1 flex items-center gap-2 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <svg
            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${consoleExpanded ? 'rotate-90' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
          <span className="font-medium text-slate-700 dark:text-slate-300">执行控制台</span>
          {runningCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-full animate-pulse">
              {runningCount} 运行中
            </span>
          )}
        </button>
        {consoleExpanded && activeTab === 'tools' && sessionExecs.length > 0 && (
          <button
            onClick={handleExport}
            className="text-xs text-primary-500 hover:text-primary-600 dark:text-primary-400 px-3 py-2 cursor-pointer"
            aria-label="导出工具调用日志"
          >
            导出
          </button>
        )}
      </div>

      {/* Expanded content */}
      {consoleExpanded && (
        <>
          {/* Tabs */}
          <div className="flex border-b border-slate-200/40 dark:border-slate-700/40 px-4">
            <button
              onClick={() => setActiveTab('tools')}
              className={`py-1.5 mr-4 text-xs font-medium border-b-2 transition-colors ${
                activeTab === 'tools'
                  ? 'border-primary-400 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700'
              }`}
            >
              工具调用 {sessionExecs.length > 0 && `(${sessionExecs.length})`}
            </button>
            <button
              onClick={() => setActiveTab('workflow')}
              className={`py-1.5 text-xs font-medium border-b-2 transition-colors ${
                activeTab === 'workflow'
                  ? 'border-primary-400 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-700'
              }`}
            >
              工作流干预 {runningCount > 0 && `(${runningCount})`}
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto px-4 pb-3 pt-2">
            {activeTab === 'tools' && (
              sessionExecs.length === 0 ? (
                <p className="text-xs text-slate-400 dark:text-slate-500 py-3 text-center">
                  暂无工具调用记录
                </p>
              ) : (
                <div className="space-y-1.5">
                  {sessionExecs.map((exec) => {
                    const cfg = STATUS_CONFIG[exec.resultStatus] ?? STATUS_CONFIG.pending
                    return (
                      <div
                        key={exec.id}
                        className="flex items-center gap-2 text-xs py-1.5 px-2 rounded-md bg-slate-50/80 dark:bg-slate-800/40"
                      >
                        <span className="font-mono font-medium text-slate-700 dark:text-slate-300 shrink-0">
                          {exec.toolName}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500 truncate flex-1 min-w-0">
                          {truncateParams(exec.parametersJson)}
                        </span>
                        {exec.durationMs != null && (
                          <span className="text-slate-400 dark:text-slate-500 shrink-0">
                            {formatDuration(exec.durationMs)}
                          </span>
                        )}
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-medium ${cfg.color} ${cfg.pulse ? 'animate-pulse' : ''}`}
                        >
                          {cfg.label}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )
            )}
            {activeTab === 'workflow' && <WorkflowTab />}
          </div>
        </>
      )}
    </div>
  )
}
