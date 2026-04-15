import { Router } from 'express'
import { messageService } from './message.service.js'
import { messageRepository } from './message.repository.js'
import { memoryService } from '../memory/memory.service.js'
import { memoryPipeline } from '../memory/memory-pipeline.js'
import { settingService } from '../setting/setting.service.js'
import type { MessageRole } from './message.entity.js'

export const messagesRouter = Router()

messagesRouter.get('/:sessionId', (req, res) => {
  const { sessionId } = req.params
  const { limit, before } = req.query

  if (limit || before) {
    const result = messageService.getBySessionPaginated(
      sessionId,
      limit ? Number(limit) : undefined,
      before as string | undefined
    )
    return res.json(result)
  }

  res.json(messageService.getBySession(sessionId))
})

messagesRouter.post('/', (req, res) => {
  const { sessionId, role, content, isError } = req.body
  const msg = messageService.create(sessionId, role as MessageRole, content, isError)
  res.json(msg)

  // Trigger memory extraction after assistant message is persisted
  if (role === 'assistant' && sessionId && !isError) {
    const everyN = parseInt(settingService.get('memory_extract_every_n') ?? '', 10) || 8
    setImmediate(() => memoryPipeline.maybeExtract(sessionId, everyN).catch(() => {}))
  }
})

messagesRouter.delete('/:sessionId/from/:messageId', (req, res) => {
  messageService.deleteFrom(req.params.sessionId, req.params.messageId)
  res.json({ ok: true })
})

messagesRouter.patch('/:id/rating', async (req, res) => {
  const { id } = req.params
  const { rating } = req.body as { rating: 1 | -1 }

  if (rating !== 1 && rating !== -1) {
    return res.status(400).json({ error: 'rating must be 1 or -1' })
  }

  const message = messageRepository.findById(id)
  if (!message) return res.status(404).json({ error: 'message not found' })

  messageRepository.updateRating(id, rating)

  // On negative feedback, store a memory asynchronously
  if (rating === -1) {
    const snippet = message.content.slice(0, 200)
    void memoryService.store(
      `User gave negative feedback on a response. Response snippet: "${snippet}"`,
      'preference',
      message.sessionId,
    ).catch((err) => console.error('[feedback] memory store failed:', err))
  }

  res.json({ ok: true })
})
