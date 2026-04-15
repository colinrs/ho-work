import { create } from 'zustand'
import { API_BASE } from '../config'
import type { Workflow, WorkflowStatus, WorkflowGraph } from '../types'

// ── SSE event types from WorkflowEngine ──────────────────────────

export interface WorkflowEvent {
  type: string
  workflowId: string
  nodeId?: string
  label?: string
  agentType?: string | null
  agentId?: string
  agentName?: string
  task?: string
  result?: unknown
  error?: string
  canRetry?: boolean
  status?: WorkflowStatus
  completedNodes?: number
  nodeCount?: number
}

// ── Per-workflow runtime state (SSE events & node status) ─────────

export type NodeRunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped'

export interface NodeRuntimeState {
  status: NodeRunStatus
  result?: unknown
  error?: string
}

export interface WorkflowRuntime {
  status: WorkflowStatus
  nodeStates: Record<string, NodeRuntimeState>
  agentLog: Array<{ type: string; agentName?: string; task?: string; result?: string; error?: string; time: number }>
  failedNodeId?: string
}

// ── Planner state ─────────────────────────────────────────────────

export interface PlannerState {
  isPlanning: boolean
  thinkingStep: string
  dag: WorkflowGraph | null
  clarificationQuestions: string[] | null
  error: string | null
}

// ── Store ─────────────────────────────────────────────────────────

interface WorkflowStore {
  workflows: Workflow[]
  runtimes: Record<string, WorkflowRuntime>
  activeWorkflowId: string | null
  planner: PlannerState

  // Active SSE subscription cleanup functions
  _sseUnsubs: Record<string, (() => void) | undefined>

  // Actions
  loadWorkflows: () => Promise<void>
  planWorkflow: (goal: string) => Promise<void>
  confirmAndSavePlan: () => Promise<string | null>  // returns workflowId
  dismissPlan: () => void
  answerClarification: (answers: Record<string, string>) => void

  startWorkflow: (workflowId: string) => void
  controlWorkflow: (workflowId: string, action: string, nodeId?: string) => Promise<void>
  subscribeToWorkflow: (workflowId: string) => void
  unsubscribeFromWorkflow: (workflowId: string) => void

  setActiveWorkflow: (id: string | null) => void
}

export const useWorkflowStore = create<WorkflowStore>((set, get) => ({
  workflows: [],
  runtimes: {},
  activeWorkflowId: null,
  planner: {
    isPlanning: false,
    thinkingStep: '',
    dag: null,
    clarificationQuestions: null,
    error: null,
  },
  _sseUnsubs: {},

  loadWorkflows: async () => {
    const data = await fetch(`${API_BASE}/workflows`).then(r => r.json())
    set({ workflows: data.items ?? [] })
  },

  planWorkflow: async (goal: string) => {
    set({
      planner: {
        isPlanning: true,
        thinkingStep: '开始规划...',
        dag: null,
        clarificationQuestions: null,
        error: null,
      },
    })

    const response = await fetch(`${API_BASE}/workflows/plan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal }),
    })

    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      let eventType = ''
      for (const line of lines) {
        if (line.startsWith('event: ')) {
          eventType = line.slice(7).trim()
        } else if (line.startsWith('data: ') && eventType) {
          try {
            const data = JSON.parse(line.slice(6))

            if (eventType === 'planner_thinking') {
              set(s => ({ planner: { ...s.planner, thinkingStep: data.step + (data.detail ? `: ${data.detail}` : '') } }))
            } else if (eventType === 'clarification_required') {
              set(s => ({
                planner: {
                  ...s.planner,
                  isPlanning: false,
                  clarificationQuestions: data.questions,
                },
              }))
            } else if (eventType === 'workflow_plan_done') {
              set(s => ({
                planner: {
                  ...s.planner,
                  isPlanning: false,
                  dag: data.dag,
                  thinkingStep: '规划完成',
                },
              }))
            } else if (eventType === 'error') {
              set(s => ({ planner: { ...s.planner, isPlanning: false, error: data.message } }))
            }
          } catch { /* ignore malformed JSON */ }
          eventType = ''
        }
      }
    }
  },

  confirmAndSavePlan: async () => {
    const { planner } = get()
    if (!planner.dag) return null

    const name = 'Workflow ' + new Date().toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
    const res = await fetch(`${API_BASE}/workflows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, graphJson: JSON.stringify(planner.dag), autoRun: false }),
    })
    const workflow: Workflow = await res.json()

    set(s => ({
      workflows: [workflow, ...s.workflows],
      activeWorkflowId: workflow.id,
      planner: { isPlanning: false, thinkingStep: '', dag: null, clarificationQuestions: null, error: null },
    }))

    return workflow.id
  },

  dismissPlan: () => {
    set({
      planner: { isPlanning: false, thinkingStep: '', dag: null, clarificationQuestions: null, error: null },
    })
  },

  answerClarification: (_answers) => {
    // Re-plan will be triggered externally with the clarified goal
    set(s => ({ planner: { ...s.planner, clarificationQuestions: null } }))
  },

  startWorkflow: (workflowId: string) => {
    fetch(`${API_BASE}/workflows/${workflowId}/control`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'run' }),
    }).catch(() => {})

    set(s => ({
      runtimes: {
        ...s.runtimes,
        [workflowId]: {
          status: 'running',
          nodeStates: {},
          agentLog: [],
        },
      },
    }))
  },

  controlWorkflow: async (workflowId: string, action: string, nodeId?: string) => {
    await fetch(`${API_BASE}/workflows/${workflowId}/control`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, nodeId }),
    })
  },

  subscribeToWorkflow: (workflowId: string) => {
    const existing = get()._sseUnsubs[workflowId]
    if (existing) return

    const es = new EventSource(`${API_BASE}/workflows/${workflowId}/events`)

    const handler = (raw: MessageEvent) => {
      try {
        const event: WorkflowEvent = JSON.parse(raw.data)
        set(s => {
          const runtime = s.runtimes[workflowId] ?? { status: 'idle', nodeStates: {}, agentLog: [] }
          const updated = { ...runtime }

          switch (event.type) {
            case 'workflow_state':
              updated.status = event.status ?? runtime.status
              break
            case 'workflow_started':
              updated.status = 'running'
              break
            case 'workflow_paused':
              updated.status = 'paused'
              break
            case 'workflow_resumed':
              updated.status = 'running'
              break
            case 'workflow_completed':
              updated.status = 'completed'
              break
            case 'workflow_cancelled':
              updated.status = 'cancelled'
              break
            case 'workflow_node_start':
              updated.nodeStates = { ...updated.nodeStates, [event.nodeId!]: { status: 'running' } }
              break
            case 'workflow_node_done':
              updated.nodeStates = { ...updated.nodeStates, [event.nodeId!]: { status: 'completed', result: event.result } }
              break
            case 'workflow_node_failed':
              updated.nodeStates = { ...updated.nodeStates, [event.nodeId!]: { status: 'failed', error: event.error } }
              updated.failedNodeId = event.nodeId
              break
            case 'agent_assign':
            case 'agent_start':
            case 'agent_result':
            case 'agent_failed':
              updated.agentLog = [
                ...updated.agentLog,
                { type: event.type, agentName: event.agentName, task: event.task, result: String(event.result ?? ''), error: event.error, time: Date.now() },
              ]
              break
          }

          return { runtimes: { ...s.runtimes, [workflowId]: updated } }
        })
      } catch { /* ignore */ }
    }

    // EventSource fires messages, but our server sends typed events
    // Listen to each event type
    const types = ['workflow_state', 'workflow_started', 'workflow_paused', 'workflow_resumed',
      'workflow_completed', 'workflow_cancelled', 'workflow_node_start', 'workflow_node_done',
      'workflow_node_failed', 'agent_assign', 'agent_start', 'agent_result', 'agent_failed']

    for (const type of types) {
      es.addEventListener(type, handler)
    }

    const unsub = () => {
      es.close()
    }

    set(s => ({ _sseUnsubs: { ...s._sseUnsubs, [workflowId]: unsub } }))
  },

  unsubscribeFromWorkflow: (workflowId: string) => {
    const unsub = get()._sseUnsubs[workflowId]
    if (unsub) {
      unsub()
      set(s => {
        const { [workflowId]: _, ...rest } = s._sseUnsubs
        return { _sseUnsubs: rest }
      })
    }
  },

  setActiveWorkflow: (id) => set({ activeWorkflowId: id }),
}))
