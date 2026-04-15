import EventEmitter from 'events'
import PQueue from 'p-queue'
import { workflowRepository } from './workflow.repository.js'
import type { WorkflowGraph, WorkflowNode, WorkflowCheckpoint } from './workflow.entity.js'
import type { SupervisorEvent } from '../agent/supervisor.service.js'

// ── Global singletons ────────────────────────────────────────────

/** Max 3 concurrent workflow executions */
const queue = new PQueue({ concurrency: 3 })

/** SSE event emitter: per-workflow key `workflow:<id>` */
export const workflowEmitter = new EventEmitter()
workflowEmitter.setMaxListeners(200)

// ── In-memory control state ──────────────────────────────────────

type ControlSignal = 'pause' | 'cancel'
const controlSignals = new Map<string, ControlSignal>()

/** Resolvers for workflows currently waiting on a pause */
const pauseResolvers = new Map<string, () => void>()

// ── Helpers ──────────────────────────────────────────────────────

function emit(workflowId: string, type: string, data: Record<string, unknown> = {}): void {
  workflowEmitter.emit(`workflow:${workflowId}`, { type, workflowId, ...data })
}

/**
 * Topological sort (Kahn's algorithm).
 * Returns nodes in execution order.
 */
function topoSort(graph: WorkflowGraph): WorkflowNode[] {
  const { nodes, edges } = graph
  const nodeMap = new Map(nodes.map(n => [n.id, n]))
  const inDegree = new Map(nodes.map(n => [n.id, 0]))
  const adj = new Map<string, string[]>()
  nodes.forEach(n => adj.set(n.id, []))

  for (const edge of edges) {
    adj.get(edge.source)?.push(edge.target)
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1)
  }

  const queue: string[] = []
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id)
  }

  const result: WorkflowNode[] = []
  while (queue.length > 0) {
    const id = queue.shift()!
    result.push(nodeMap.get(id)!)
    for (const next of (adj.get(id) ?? [])) {
      const newDeg = (inDegree.get(next) ?? 1) - 1
      inDegree.set(next, newDeg)
      if (newDeg === 0) queue.push(next)
    }
  }

  return result
}

/**
 * Check for control signals before/after each node.
 * Returns true if execution should be cancelled.
 */
async function checkControlSignal(workflowId: string): Promise<boolean> {
  const signal = controlSignals.get(workflowId)

  if (signal === 'cancel') return true

  if (signal === 'pause') {
    workflowRepository.updateStatus(workflowId, 'paused')
    emit(workflowId, 'workflow_paused')

    await new Promise<void>(resolve => {
      pauseResolvers.set(workflowId, resolve)
    })

    // After resume, check for cancel
    if (controlSignals.get(workflowId) === 'cancel') return true
    workflowRepository.updateStatus(workflowId, 'running')
    emit(workflowId, 'workflow_resumed')
  }

  return false
}

/**
 * Execute a single action node via Supervisor → Specialist pattern.
 * Lazy-loads supervisorService to avoid circular dependencies at module load.
 */
async function executeActionNode(
  workflowId: string,
  node: WorkflowNode,
  signal?: AbortSignal,
): Promise<{ success: boolean; result?: unknown; error?: string }> {
  try {
    const { supervisorService } = await import('../agent/supervisor.service.js')

    const onEvent = (event: SupervisorEvent) => {
      emit(workflowId, event.type, {
        agentId: event.agentId,
        agentName: event.agentName,
        task: event.task,
        result: event.result,
        error: event.error,
        nodeId: event.nodeId ?? node.id,
      })
    }

    const outcome = await supervisorService.execute(node, {
      sessionId: workflowId,
      onEvent,
      signal,
    })

    return { success: outcome.success, result: outcome.result, error: outcome.error }
  } catch (err: any) {
    return { success: false, error: err?.message ?? String(err) }
  }
}

// ── Core execution loop ──────────────────────────────────────────

async function runWorkflow(workflowId: string): Promise<void> {
  const workflow = workflowRepository.findById(workflowId)
  if (!workflow) return

  let graph: WorkflowGraph
  try {
    graph = JSON.parse(workflow.graphJson)
  } catch {
    workflowRepository.updateStatus(workflowId, 'failed')
    emit(workflowId, 'workflow_node_failed', { error: 'graph_json 解析失败', canRetry: false })
    return
  }

  const checkpoint: WorkflowCheckpoint = workflow.checkpointJson
    ? JSON.parse(workflow.checkpointJson)
    : { completedNodes: [], failedNodes: [], skippedNodes: [], nodeResults: {} }

  const ordered = topoSort(graph)

  workflowRepository.updateStatus(workflowId, 'running', JSON.stringify(checkpoint))
  emit(workflowId, 'workflow_started', { nodeCount: ordered.length })

  for (const node of ordered) {
    // Skip already-completed or skipped nodes (checkpoint resume)
    if (
      checkpoint.completedNodes.includes(node.id) ||
      checkpoint.skippedNodes.includes(node.id)
    ) continue

    // Check control signal before starting each node
    if (await checkControlSignal(workflowId)) {
      workflowRepository.updateStatus(workflowId, 'cancelled', JSON.stringify(checkpoint))
      emit(workflowId, 'workflow_cancelled')
      controlSignals.delete(workflowId)
      return
    }

    // start/end nodes require no execution
    if (node.type === 'start' || node.type === 'end') {
      checkpoint.completedNodes.push(node.id)
      workflowRepository.updateStatus(workflowId, 'running', JSON.stringify(checkpoint))
      emit(workflowId, 'workflow_node_done', { nodeId: node.id, label: node.label })
      continue
    }

    // Create log entry
    const log = workflowRepository.createLog({
      workflowId,
      nodeId: node.id,
      status: 'running',
      inputJson: JSON.stringify(node.data.params ?? {}),
      outputJson: null,
      errorMessage: null,
      startedAt: Date.now(),
    })

    emit(workflowId, 'workflow_node_start', {
      nodeId: node.id,
      label: node.label,
      agentType: node.data.agentType ?? null,
    })

    const { success, result, error } = await executeActionNode(workflowId, node)
    const completedAt = Date.now()

    if (success) {
      workflowRepository.updateLog(log.id, {
        status: 'completed',
        outputJson: JSON.stringify(result),
        completedAt,
      })
      checkpoint.completedNodes.push(node.id)
      checkpoint.nodeResults[node.id] = result
      workflowRepository.updateStatus(workflowId, 'running', JSON.stringify(checkpoint))
      emit(workflowId, 'workflow_node_done', { nodeId: node.id, label: node.label, result })
    } else {
      workflowRepository.updateLog(log.id, {
        status: 'failed',
        errorMessage: error ?? null,
        completedAt,
      })
      checkpoint.failedNodes.push(node.id)
      workflowRepository.updateStatus(workflowId, 'failed', JSON.stringify(checkpoint))
      emit(workflowId, 'workflow_node_failed', {
        nodeId: node.id,
        label: node.label,
        error,
        canRetry: true,
      })
      controlSignals.delete(workflowId)

      // Fire-and-forget failure notification
      setImmediate(async () => {
        try {
          const wf = workflowRepository.findById(workflowId)
          if (wf) {
            const { notificationService } = await import('../notification/notification.service.js')
            await notificationService.notify({
              workflowId,
              workflowName: wf.name,
              status: 'failed',
              errorMessage: error,
            })
          }
        } catch { /* ignore */ }
      })
      return
    }
  }

  workflowRepository.updateStatus(workflowId, 'completed', JSON.stringify(checkpoint))
  emit(workflowId, 'workflow_completed', { completedNodes: checkpoint.completedNodes.length })
  controlSignals.delete(workflowId)

  // Async: memory extraction + notification (fire-and-forget)
  setImmediate(async () => {
    try {
      const { memoryExtractor } = await import('../memory/memory-extractor.js')
      await memoryExtractor.extractAndStore(workflowId)
    } catch { /* ignore */ }

    try {
      const wf = workflowRepository.findById(workflowId)
      if (wf) {
        const { notificationService } = await import('../notification/notification.service.js')
        await notificationService.notify({
          workflowId,
          workflowName: wf.name,
          status: 'completed',
          nodeCount: checkpoint.completedNodes.length,
        })
      }
    } catch { /* ignore */ }
  })
}

// ── Public API ───────────────────────────────────────────────────

export const workflowEngine = {
  /** Enqueue a workflow for execution (respects PQueue concurrency limit) */
  run(workflowId: string): void {
    controlSignals.delete(workflowId)
    queue.add(() => runWorkflow(workflowId)).catch(err => {
      console.error(`[workflowEngine] unhandled error for ${workflowId}:`, err)
      workflowRepository.updateStatus(workflowId, 'failed')
    })
  },

  /** Signal the running workflow to pause after current node */
  pause(workflowId: string): void {
    controlSignals.set(workflowId, 'pause')
  },

  /** Resume a paused workflow */
  resume(workflowId: string): void {
    controlSignals.delete(workflowId)
    const resolver = pauseResolvers.get(workflowId)
    if (resolver) {
      pauseResolvers.delete(workflowId)
      resolver()
    }
  },

  /** Cancel a running or paused workflow */
  cancel(workflowId: string): void {
    controlSignals.set(workflowId, 'cancel')
    // Unblock any pending pause so the cancellation check runs
    const resolver = pauseResolvers.get(workflowId)
    if (resolver) {
      pauseResolvers.delete(workflowId)
      resolver()
    }
  },

  /** Cancel all currently running or paused workflows */
  cancelAll(): string[] {
    const active = [
      ...workflowRepository.findByStatus('running'),
      ...workflowRepository.findByStatus('paused'),
    ]
    for (const wf of active) this.cancel(wf.id)
    return active.map(w => w.id)
  },

  /**
   * Mark a failed node as skipped and re-run from checkpoint.
   * The skipped node will be bypassed and execution continues.
   */
  skipNode(workflowId: string, nodeId: string): void {
    const workflow = workflowRepository.findById(workflowId)
    if (!workflow) return

    const checkpoint: WorkflowCheckpoint = workflow.checkpointJson
      ? JSON.parse(workflow.checkpointJson)
      : { completedNodes: [], failedNodes: [], skippedNodes: [], nodeResults: {} }

    if (!checkpoint.skippedNodes.includes(nodeId)) {
      checkpoint.skippedNodes.push(nodeId)
    }
    checkpoint.failedNodes = checkpoint.failedNodes.filter(id => id !== nodeId)
    workflowRepository.updateStatus(workflowId, 'idle', JSON.stringify(checkpoint))

    // Update log entry
    const logs = workflowRepository.findLogsByWorkflowId(workflowId)
    const nodeLog = logs.find(l => l.nodeId === nodeId && (l.status === 'failed' || l.status === 'running'))
    if (nodeLog) {
      workflowRepository.updateLog(nodeLog.id, { status: 'skipped', completedAt: Date.now() })
    }

    this.run(workflowId)
  },

  /**
   * Remove a failed node from failedNodes and re-run from checkpoint.
   * The node will be re-executed from scratch.
   */
  retryNode(workflowId: string, nodeId: string): void {
    const workflow = workflowRepository.findById(workflowId)
    if (!workflow) return

    const checkpoint: WorkflowCheckpoint = workflow.checkpointJson
      ? JSON.parse(workflow.checkpointJson)
      : { completedNodes: [], failedNodes: [], skippedNodes: [], nodeResults: {} }

    checkpoint.failedNodes = checkpoint.failedNodes.filter(id => id !== nodeId)
    workflowRepository.updateStatus(workflowId, 'idle', JSON.stringify(checkpoint))

    this.run(workflowId)
  },

  /** Subscribe to events for a specific workflow. Returns an unsubscribe function. */
  subscribe(workflowId: string, handler: (event: Record<string, unknown>) => void): () => void {
    const key = `workflow:${workflowId}`
    workflowEmitter.on(key, handler)
    return () => workflowEmitter.off(key, handler)
  },

  getQueueSize(): number {
    return queue.size + queue.pending
  },

  /** Called once on server start to mark workflows left running/paused from a previous process as failed. */
  cleanupStaleWorkflows(): void {
    const count = workflowRepository.cleanupStale()
    if (count > 0) console.log(`[workflowEngine] cleaned up ${count} stale workflow(s) on startup`)
  },
}
