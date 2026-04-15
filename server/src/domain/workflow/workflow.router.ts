import { Router } from 'express'
import { workflowRepository } from './workflow.repository.js'
import { workflowEngine } from './workflow.engine.js'
import { taskPlannerService } from './task-planner.service.js'
import { registerNotificationClient } from '../notification/notification.service.js'
import type { WorkflowControlAction } from './workflow.entity.js'

export const workflowsRouter = Router()

// POST /api/workflows/plan  (SSE stream)
workflowsRouter.post('/plan', async (req, res) => {
  const { goal, autoSave } = req.body as { goal: string; autoSave?: boolean }

  if (!goal?.trim()) {
    return res.status(400).json({ error: 'goal 为必填项' })
  }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = (event: string, data: object) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  }

  const abortController = new AbortController()
  req.on('close', () => abortController.abort())

  await taskPlannerService.plan(
    goal,
    {
      onThinking: (step, detail) => send('planner_thinking', { step, detail }),
      onClarificationRequired: (questions) => {
        send('clarification_required', { questions })
        res.write('event: done\ndata: {}\n\n')
        res.end()
      },
      onDone: (dag, name) => {
        let savedId: string | undefined
        if (autoSave) {
          const wf = workflowRepository.create({ name, graphJson: JSON.stringify(dag) })
          savedId = wf.id
        }
        send('workflow_plan_done', { dag, name, savedId })
        res.write('event: done\ndata: {}\n\n')
        res.end()
      },
      onError: (message) => {
        send('error', { message })
        res.write('event: done\ndata: {}\n\n')
        res.end()
      },
    },
    abortController.signal,
  )
})

// ── Workflows ────────────────────────────────────────────────────

// GET /api/workflows
workflowsRouter.get('/', (req, res) => {
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50
  const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0
  const items = workflowRepository.findAll(limit, offset)
  res.json({ items })
})

// POST /api/workflows
workflowsRouter.post('/', (req, res) => {
  const { name, graphJson, autoRun } = req.body as {
    name: string
    graphJson: string
    autoRun?: boolean
  }

  if (!name || !graphJson) {
    return res.status(400).json({ error: 'name 和 graphJson 为必填项' })
  }

  // Basic graph validation
  try {
    const graph = JSON.parse(graphJson)
    if (!Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
      return res.status(400).json({ error: 'graphJson 格式无效：需包含 nodes 和 edges 数组' })
    }
  } catch {
    return res.status(400).json({ error: 'graphJson 不是合法 JSON' })
  }

  const workflow = workflowRepository.create({ name, graphJson })

  if (autoRun) {
    workflowEngine.run(workflow.id)
  }

  res.status(201).json(workflow)
})

// GET /api/workflows/:id
workflowsRouter.get('/:id', (req, res) => {
  const workflow = workflowRepository.findById(req.params.id)
  if (!workflow) return res.status(404).json({ error: '工作流不存在' })

  const logs = workflowRepository.findLogsByWorkflowId(req.params.id)
  res.json({ ...workflow, logs })
})

// DELETE /api/workflows/:id
workflowsRouter.delete('/:id', (req, res) => {
  const workflow = workflowRepository.findById(req.params.id)
  if (!workflow) return res.status(404).json({ error: '工作流不存在' })

  if (workflow.status === 'running' || workflow.status === 'paused') {
    workflowEngine.cancel(req.params.id)
  }
  workflowRepository.delete(req.params.id)
  res.json({ success: true })
})

// PATCH /api/workflows/:id/control
workflowsRouter.patch('/:id/control', (req, res) => {
  const { action, nodeId } = req.body as { action: WorkflowControlAction; nodeId?: string }
  const { id } = req.params

  const workflow = workflowRepository.findById(id)
  if (!workflow) return res.status(404).json({ error: '工作流不存在' })

  switch (action) {
    case 'pause':
      workflowEngine.pause(id)
      break
    case 'run':
      workflowEngine.run(id)
      break
    case 'resume':
      workflowEngine.resume(id)
      break
    case 'cancel':
      workflowEngine.cancel(id)
      break
    case 'skip':
      if (!nodeId) return res.status(400).json({ error: 'skip 操作需要提供 nodeId' })
      workflowEngine.skipNode(id, nodeId)
      break
    case 'retry':
      if (!nodeId) return res.status(400).json({ error: 'retry 操作需要提供 nodeId' })
      workflowEngine.retryNode(id, nodeId)
      break
    default:
      return res.status(400).json({ error: `未知 action: ${action}` })
  }

  res.json({ success: true, action, workflowId: id })
})

// POST /api/workflows/cancel-all  (for global emergency stop)
workflowsRouter.post('/cancel-all', (_req, res) => {
  const cancelledIds = workflowEngine.cancelAll()
  res.json({ cancelled: cancelledIds.length, ids: cancelledIds })
})

// GET /api/workflows/:id/events  (SSE stream for real-time updates)
workflowsRouter.get('/:id/events', (req, res) => {
  const { id } = req.params

  const workflow = workflowRepository.findById(id)
  if (!workflow) return res.status(404).json({ error: '工作流不存在' })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = (event: Record<string, unknown>) => {
    const type = event.type as string
    const data = JSON.stringify(event)
    res.write(`event: ${type}\ndata: ${data}\n\n`)
  }

  const unsub = workflowEngine.subscribe(id, send)

  // Send current state immediately on connect
  const current = workflowRepository.findById(id)
  if (current) {
    send({ type: 'workflow_state', workflowId: id, status: current.status })
  }

  req.on('close', unsub)
})

// GET /api/workflows/notifications  (SSE stream for desktop push notifications)
workflowsRouter.get('/notifications', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = (data: object) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`)
  }

  const unsub = registerNotificationClient(send)
  req.on('close', unsub)
})

// ── Workflow Templates ───────────────────────────────────────────

// GET /api/workflow-templates
workflowsRouter.get('/templates/list', (_req, res) => {
  res.json({ items: workflowRepository.findAllTemplates() })
})

// POST /api/workflow-templates
workflowsRouter.post('/templates', (req, res) => {
  const { name, description, graphJson, folderId } = req.body as {
    name: string
    description?: string
    graphJson: string
    folderId?: string
  }

  if (!name || !graphJson) {
    return res.status(400).json({ error: 'name 和 graphJson 为必填项' })
  }

  const template = workflowRepository.createTemplate({ name, description, graphJson, folderId })
  res.status(201).json(template)
})

// DELETE /api/workflow-templates/:id
workflowsRouter.delete('/templates/:id', (req, res) => {
  const template = workflowRepository.findTemplateById(req.params.id)
  if (!template) return res.status(404).json({ error: '模板不存在' })

  workflowRepository.deleteTemplate(req.params.id)
  res.json({ success: true })
})
