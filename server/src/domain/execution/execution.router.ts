import { Router } from 'express'
import { executionService } from './execution.service.js'

export const executionRouter = Router()

// GET /api/executions/:sessionId — get session execution log
executionRouter.get('/:sessionId', (req, res) => {
  const { sessionId } = req.params
  res.json(executionService.getSessionLog(sessionId))
})

// POST /api/executions/:id/confirm — confirm sensitive operation
executionRouter.post('/:id/confirm', async (req, res) => {
  const { id } = req.params
  const controller = new AbortController()

  req.on('close', () => controller.abort())

  try {
    const result = await executionService.confirmExecution(id, controller.signal)
    res.json(result)
  } catch (err: any) {
    res.status(500).json({ error: true, message: err?.message ?? String(err) })
  }
})

// POST /api/executions/abort/:sessionId — abort all running operations
executionRouter.post('/abort/:sessionId', (req, res) => {
  const { sessionId } = req.params
  executionService.abortAll(sessionId)
  res.json({ success: true, message: '所有操作已中止' })
})

// GET /api/executions/:sessionId/export — export log as Markdown
executionRouter.get('/:sessionId/export', (req, res) => {
  const { sessionId } = req.params
  const markdown = executionService.exportLog(sessionId)
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="execution-log-${sessionId}.md"`)
  res.send(markdown)
})
