import { Router } from 'express'
import { triggerRepository } from './trigger.repository.js'
import { triggerService } from './trigger.service.js'

export const triggersRouter = Router()

// GET /api/triggers
triggersRouter.get('/', (_req, res) => {
  const triggers = triggerRepository.findAll()
  const items = triggers.map(t => ({
    ...t,
    isActive: triggerService.isActive(t.id),
  }))
  res.json({ items })
})

// GET /api/triggers/missed
triggersRouter.get('/missed', (_req, res) => {
  res.json({ items: triggerService.getMissedTriggers() })
})

// GET /api/triggers/:id
triggersRouter.get('/:id', (req, res) => {
  const trigger = triggerRepository.findById(req.params.id)
  if (!trigger) return res.status(404).json({ error: '触发器不存在' })
  res.json({ ...trigger, isActive: triggerService.isActive(trigger.id) })
})

// POST /api/triggers
triggersRouter.post('/', (req, res) => {
  const { name, type, config, workflowTemplateId, enabled = true } = req.body

  if (!name || !type || !config) {
    return res.status(400).json({ error: 'name, type, config 为必填项' })
  }
  if (type !== 'cron' && type !== 'file_event') {
    return res.status(400).json({ error: 'type 必须是 cron 或 file_event' })
  }

  const trigger = triggerRepository.create({ name, type, config, workflowTemplateId, enabled })

  if (enabled) {
    triggerService.start(trigger)
  }

  res.status(201).json(trigger)
})

// PATCH /api/triggers/:id
triggersRouter.patch('/:id', (req, res) => {
  const { name, config, workflowTemplateId, enabled } = req.body
  const trigger = triggerRepository.findById(req.params.id)
  if (!trigger) return res.status(404).json({ error: '触发器不存在' })

  triggerRepository.update(req.params.id, { name, config, workflowTemplateId, enabled })

  // Restart if still active, stop if disabled
  const updated = triggerRepository.findById(req.params.id)!
  if (updated.enabled) {
    triggerService.start(updated)
  } else {
    triggerService.stop(req.params.id)
  }

  res.json(updated)
})

// DELETE /api/triggers/:id
triggersRouter.delete('/:id', (req, res) => {
  const trigger = triggerRepository.findById(req.params.id)
  if (!trigger) return res.status(404).json({ error: '触发器不存在' })

  triggerService.stop(req.params.id)
  triggerRepository.delete(req.params.id)
  res.json({ success: true })
})

// POST /api/triggers/:id/test
triggersRouter.post('/:id/test', async (req, res) => {
  try {
    await triggerService.test(req.params.id)
    res.json({ success: true, message: '触发器已立即执行' })
  } catch (err: any) {
    res.status(400).json({ error: err.message })
  }
})

// POST /api/triggers/parse-cron
triggersRouter.post('/parse-cron', async (req, res) => {
  const { input } = req.body as { input: string }
  if (!input?.trim()) {
    return res.status(400).json({ error: 'input 为必填项' })
  }
  try {
    const result = await triggerService.parseCronFromNL(input)
    res.json(result)
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})
