import { useEffect, useState } from 'react'
import { useWorkflowStore } from '../../stores/workflowStore'
import { useUIStore } from '../../stores/uiStore'
import { WorkflowViewer } from './WorkflowViewer'
import { API_BASE } from '../../config'

// ── Planner View ──────────────────────────────────────────────────

function PlannerView() {
  const { planner, confirmAndSavePlan, dismissPlan, startWorkflow, subscribeToWorkflow, setActiveWorkflow } =
    useWorkflowStore()
  const { closeWorkflowPanel } = useUIStore()

  const handleConfirm = async () => {
    const id = await confirmAndSavePlan()
    if (id) {
      startWorkflow(id)
      subscribeToWorkflow(id)
      setActiveWorkflow(id)
    }
  }

  if (planner.isPlanning) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-10 text-center">
        <div className="w-10 h-10 border-2 border-primary-400 border-t-transparent rounded-full animate-spin" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">规划中…</p>
          <p className="text-xs text-slate-400 dark:text-slate-500 max-w-xs">{planner.thinkingStep}</p>
        </div>
      </div>
    )
  }

  if (planner.clarificationQuestions?.length) {
    return (
      <div className="space-y-4 p-4">
        <p className="text-sm font-medium text-amber-600 dark:text-amber-400">需要澄清以下问题：</p>
        <ul className="space-y-2">
          {planner.clarificationQuestions.map((q, i) => (
            <li key={i} className="text-sm text-slate-600 dark:text-slate-300 bg-amber-50 dark:bg-amber-900/20 rounded-lg px-3 py-2">
              {i + 1}. {q}
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-400 dark:text-slate-500">请在输入框补充相关信息后重新提交。</p>
        <button
          onClick={dismissPlan}
          className="text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
        >
          关闭
        </button>
      </div>
    )
  }

  if (planner.error) {
    return (
      <div className="space-y-4 p-4">
        <p className="text-sm text-red-500 dark:text-red-400">{planner.error}</p>
        <button
          onClick={dismissPlan}
          className="text-sm text-slate-500 hover:text-slate-700 dark:text-slate-400"
        >
          关闭
        </button>
      </div>
    )
  }

  if (planner.dag) {
    return (
      <div className="flex flex-col gap-4 h-full">
        <div className="flex-1 min-h-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
          <WorkflowViewer graph={planner.dag} />
        </div>
        <div className="flex gap-2 px-1 shrink-0">
          <button
            onClick={handleConfirm}
            className="flex-1 py-2 bg-primary-400 hover:bg-primary-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            确认并执行
          </button>
          <button
            onClick={dismissPlan}
            className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-sm rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            取消
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 text-center text-slate-400 dark:text-slate-500">
      <svg className="w-10 h-10" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
      </svg>
      <p className="text-sm">在对话框中输入任务目标后自动规划</p>
      <button
        onClick={closeWorkflowPanel}
        className="text-sm text-primary-500 hover:text-primary-600"
      >
        关闭
      </button>
    </div>
  )
}

// ── Running Workflow View ─────────────────────────────────────────

function WorkflowRunView({ workflowId }: { workflowId: string }) {
  const { workflows, runtimes, controlWorkflow, subscribeToWorkflow, unsubscribeFromWorkflow } =
    useWorkflowStore()

  const workflow = workflows.find((w) => w.id === workflowId)
  const runtime = runtimes[workflowId]

  useEffect(() => {
    subscribeToWorkflow(workflowId)
    return () => unsubscribeFromWorkflow(workflowId)
  }, [workflowId])

  if (!workflow) return null

  const graph = (() => {
    try { return JSON.parse(workflow.graphJson) } catch { return null }
  })()

  const status = runtime?.status ?? workflow.status
  const rawNodeStates = runtime?.nodeStates ?? {}
  const nodeStatuses = Object.fromEntries(
    Object.entries(rawNodeStates).map(([id, state]) => [id, state.status])
  )
  const agentLog = runtime?.agentLog ?? []
  const failedNodeId = runtime?.failedNodeId

  const statusColors: Record<string, string> = {
    idle: 'text-slate-400',
    running: 'text-blue-500',
    paused: 'text-amber-500',
    completed: 'text-green-500',
    failed: 'text-red-500',
    cancelled: 'text-slate-400',
  }

  const statusLabels: Record<string, string> = {
    idle: '待执行',
    running: '执行中',
    paused: '已暂停',
    completed: '已完成',
    failed: '执行失败',
    cancelled: '已取消',
  }

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Status bar */}
      <div className="flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          {status === 'running' && <span className="w-2 h-2 rounded-full bg-blue-400 animate-pulse" />}
          <span className={`text-sm font-medium ${statusColors[status] ?? 'text-slate-500'}`}>
            {statusLabels[status] ?? status}
          </span>
          <span className="text-xs text-slate-400 dark:text-slate-500 truncate max-w-[140px]">{workflow.name}</span>
        </div>
        <div className="flex gap-1.5">
          {status === 'running' && (
            <button
              onClick={() => controlWorkflow(workflowId, 'pause')}
              className="px-2.5 py-1 text-xs text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-md hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors"
            >
              暂停
            </button>
          )}
          {status === 'paused' && (
            <button
              onClick={() => controlWorkflow(workflowId, 'resume')}
              className="px-2.5 py-1 text-xs text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 rounded-md hover:bg-blue-100 transition-colors"
            >
              继续
            </button>
          )}
          {(status === 'running' || status === 'paused') && (
            <button
              onClick={() => controlWorkflow(workflowId, 'cancel')}
              className="px-2.5 py-1 text-xs text-red-500 bg-red-50 dark:bg-red-900/20 rounded-md hover:bg-red-100 dark:hover:bg-red-900/40 transition-colors"
            >
              取消
            </button>
          )}
          {status === 'failed' && failedNodeId && (
            <button
              onClick={() => controlWorkflow(workflowId, 'retry', failedNodeId)}
              className="px-2.5 py-1 text-xs text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/20 rounded-md hover:bg-green-100 transition-colors"
            >
              重试失败节点
            </button>
          )}
        </div>
      </div>

      {/* DAG viewer */}
      {graph && (
        <div className="flex-1 min-h-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
          <WorkflowViewer graph={graph} nodeStatuses={nodeStatuses} />
        </div>
      )}

      {/* Agent log */}
      {agentLog.length > 0 && (
        <div className="shrink-0 max-h-32 overflow-y-auto space-y-1">
          {[...agentLog].reverse().slice(0, 20).map((entry, i) => (
            <div key={i} className="text-[10px] flex gap-2 text-slate-500 dark:text-slate-400">
              <span className={`shrink-0 font-medium ${
                entry.type === 'agent_failed' ? 'text-red-400' :
                entry.type === 'agent_result' ? 'text-green-500' :
                'text-blue-400'
              }`}>
                {entry.agentName ?? entry.type}
              </span>
              <span className="truncate">{entry.task ?? entry.error ?? ''}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Workflow List View ────────────────────────────────────────────

function WorkflowListView() {
  const { workflows, loadWorkflows, setActiveWorkflow, subscribeToWorkflow, startWorkflow, planWorkflow } =
    useWorkflowStore()
  const [loading, setLoading] = useState(false)
  const [goalInput, setGoalInput] = useState('')
  const [planning, setPlanning] = useState(false)

  useEffect(() => {
    setLoading(true)
    loadWorkflows().finally(() => setLoading(false))
  }, [])

  const handlePlan = async () => {
    if (!goalInput.trim() || planning) return
    setPlanning(true)
    try {
      await planWorkflow(goalInput.trim())
      setGoalInput('')
    } finally {
      setPlanning(false)
    }
  }

  const handleDelete = async (id: string) => {
    await fetch(`${API_BASE}/workflows/${id}`, { method: 'DELETE' })
    loadWorkflows()
  }

  const statusDot: Record<string, string> = {
    idle: 'bg-slate-300',
    running: 'bg-blue-400 animate-pulse',
    paused: 'bg-amber-400',
    completed: 'bg-green-400',
    failed: 'bg-red-400',
    cancelled: 'bg-slate-300',
  }

  return (
    <div className="space-y-3">
      {/* Goal input for direct planning */}
      <div className="flex gap-2">
        <input
          value={goalInput}
          onChange={(e) => setGoalInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handlePlan()}
          placeholder="描述你的目标，AI 将自动规划工作流..."
          className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200 placeholder-slate-400"
          disabled={planning}
        />
        <button
          onClick={handlePlan}
          disabled={!goalInput.trim() || planning}
          className="px-3 py-2 text-xs bg-primary-400 hover:bg-primary-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg transition-colors shrink-0"
        >
          {planning ? (
            <span className="w-3.5 h-3.5 border-2 border-white/50 border-t-white rounded-full animate-spin block" />
          ) : '规划'}
        </button>
      </div>

      {loading && <div className="py-4 text-center text-xs text-slate-400">加载中…</div>}

      {!loading && workflows.length === 0 && (
        <div className="py-4 text-center text-xs text-slate-400 dark:text-slate-500">
          暂无工作流记录
        </div>
      )}

      <div className="space-y-1.5">
      {workflows.map((wf) => (
        <div
          key={wf.id}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-700/60 cursor-pointer group transition-colors"
          onClick={() => { setActiveWorkflow(wf.id); subscribeToWorkflow(wf.id) }}
        >
          <span className={`w-2 h-2 rounded-full shrink-0 ${statusDot[wf.status] ?? 'bg-slate-300'}`} />
          <span className="text-xs font-medium text-slate-700 dark:text-slate-200 truncate flex-1">{wf.name}</span>
          {wf.status === 'idle' && (
            <button
              onClick={(e) => { e.stopPropagation(); startWorkflow(wf.id); subscribeToWorkflow(wf.id); setActiveWorkflow(wf.id) }}
              className="text-[10px] px-2 py-0.5 bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 rounded opacity-0 group-hover:opacity-100 transition-opacity"
            >
              执行
            </button>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); handleDelete(wf.id) }}
            className="text-slate-300 dark:text-slate-600 hover:text-red-400 dark:hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all"
            title="删除"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </button>
        </div>
      ))}
      </div>
    </div>
  )
}

// ── Main Panel ────────────────────────────────────────────────────

type Tab = 'planner' | 'active' | 'history'

export function WorkflowPanel() {
  const { closeWorkflowPanel } = useUIStore()
  const { planner, activeWorkflowId } = useWorkflowStore()
  const [tab, setTab] = useState<Tab>(() => {
    if (planner.isPlanning || planner.dag || planner.clarificationQuestions || planner.error) return 'planner'
    if (activeWorkflowId) return 'active'
    return 'history'
  })

  // Auto-switch to planner tab when planning starts
  useEffect(() => {
    if (planner.isPlanning || planner.dag || planner.clarificationQuestions) {
      setTab('planner')
    }
  }, [planner.isPlanning, planner.dag, planner.clarificationQuestions])

  // Auto-switch to active tab when a workflow starts
  useEffect(() => {
    if (activeWorkflowId) setTab('active')
  }, [activeWorkflowId])

  const tabs: { id: Tab; label: string }[] = [
    { id: 'planner', label: '规划' },
    { id: 'active', label: '运行中' },
    { id: 'history', label: '历史' },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-end pointer-events-none">
      <div className="pointer-events-auto w-full max-w-lg bg-white dark:bg-slate-900 shadow-2xl border-l border-slate-200 dark:border-slate-700 flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200/60 dark:border-slate-700/60 shrink-0">
          <div className="flex items-center gap-2">
            <svg className="w-4 h-4 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">工作流</span>
          </div>
          <button
            onClick={closeWorkflowPanel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-200/60 dark:border-slate-700/60 shrink-0">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 py-2 text-xs font-medium transition-colors ${
                tab === t.id
                  ? 'text-primary-600 dark:text-primary-400 border-b-2 border-primary-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4">
          {tab === 'planner' && <PlannerView />}
          {tab === 'active' && activeWorkflowId && (
            <WorkflowRunView workflowId={activeWorkflowId} />
          )}
          {tab === 'active' && !activeWorkflowId && (
            <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
              当前没有运行中的工作流
            </div>
          )}
          {tab === 'history' && <WorkflowListView />}
        </div>
      </div>
    </div>
  )
}
