import { Router } from 'express'
import { draftService } from './draft.service.js'

export const draftsRouter = Router()

draftsRouter.get('/:sessionId', (req, res) => {
  const content = draftService.load(req.params.sessionId)
  res.json({ content })
})

draftsRouter.put('/:sessionId', (req, res) => {
  const { content } = req.body
  draftService.save(req.params.sessionId, content ?? '')
  res.json({ ok: true })
})

draftsRouter.delete('/:sessionId', (req, res) => {
  draftService.delete(req.params.sessionId)
  res.json({ ok: true })
})
