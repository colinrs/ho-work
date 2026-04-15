import { Router } from 'express'
import { memoryService } from './memory.service.js'
import type { MemoryCategory } from './memory.entity.js'

export const memoriesRouter = Router()

// POST /api/memories  (手动创建记忆)
memoriesRouter.post('/', async (req, res) => {
  const { content, category } = req.body as { content: string; category?: MemoryCategory }
  if (!content?.trim()) {
    return res.status(400).json({ error: 'content 为必填项' })
  }
  const validCategories: MemoryCategory[] = ['preference', 'fact', 'habit', 'task_pattern']
  const cat: MemoryCategory = validCategories.includes(category as MemoryCategory) ? (category as MemoryCategory) : 'fact'
  const memory = await memoryService.store(content.trim(), cat, undefined)
  if (!memory) {
    return res.status(200).json({ skipped: true, reason: '重复内容已跳过' })
  }
  res.status(201).json(memory)
})

// GET /api/memories
memoriesRouter.get('/', (req, res) => {
  const { category, limit, offset, search } = req.query
  const result = memoryService.list({
    category: category as MemoryCategory | undefined,
    limit: limit ? parseInt(limit as string, 10) : undefined,
    offset: offset ? parseInt(offset as string, 10) : undefined,
    search: search as string | undefined,
  })
  res.json(result)
})

// GET /api/memories/stats
memoriesRouter.get('/stats', (_req, res) => {
  res.json(memoryService.getStats())
})

// DELETE /api/memories/:id
memoriesRouter.delete('/:id', async (req, res) => {
  const deleted = await memoryService.delete(req.params.id)
  if (!deleted) return res.status(404).json({ error: '记忆不存在' })
  res.json({ success: true })
})

// POST /api/memories/purge
memoriesRouter.post('/purge', async (req, res) => {
  const { before, category } = req.body as { before?: number; category?: MemoryCategory }
  const count = await memoryService.purge({ before, category })
  res.json({ deleted: count })
})
