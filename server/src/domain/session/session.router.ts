import { Router } from 'express'
import { sessionService } from './session.service.js'

export const sessionsRouter = Router()

sessionsRouter.get('/', (_req, res) => {
  res.json(sessionService.getAll())
})

sessionsRouter.post('/', (req, res) => {
  const { title, configId, folderId } = req.body
  res.json(sessionService.create(title, configId, folderId ?? null))
})

sessionsRouter.patch('/:id', (req, res) => {
  try {
    const { title, configId, folderId, systemPrompt, useRag } = req.body
    sessionService.update(req.params.id, { title, configId, folderId, systemPrompt, useRag })
    res.json({ ok: true })
  } catch (err: any) {
    res.status(err.status ?? 500).json({ error: err.message })
  }
})

sessionsRouter.post('/:id/move', (req, res) => {
  const { folderId } = req.body
  sessionService.move(req.params.id, folderId ?? null)
  res.json({ ok: true })
})

sessionsRouter.delete('/:id', (req, res) => {
  sessionService.delete(req.params.id)
  res.json({ ok: true })
})
