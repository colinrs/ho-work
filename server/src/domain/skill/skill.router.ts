import { Router } from 'express'
import { skillRepository } from './skill.repository.js'
import { skillService } from './skill.service.js'
import { executionService } from '../execution/execution.service.js'
import type { ChatConfig, ChatMessage } from '../chat/chat.service.js'

export const skillsRouter = Router()

// GET /api/skills
skillsRouter.get('/', (req, res) => {
  const { q } = req.query as { q?: string }
  res.json({ items: skillRepository.findAll(q) })
})

// POST /api/skills/import — fixed path before /:id
skillsRouter.post('/import', async (req, res) => {
  const { source } = req.body as { source: string }
  if (!source) return res.status(400).json({ error: 'source 为必填项' })
  try {
    const skill = await skillService.importSkill(source)
    res.status(201).json(skill)
  } catch (err: any) {
    res.status(400).json({ error: err.message })
  }
})

// POST /api/skills/save-from-session — fixed path before /:id
skillsRouter.post('/save-from-session', (req, res) => {
  const { sessionId, ...skillDef } = req.body
  if (!sessionId || !skillDef.name) return res.status(400).json({ error: 'sessionId 和 name 为必填项' })
  const skill = skillService.saveFromSession(sessionId, skillDef)
  res.status(201).json(skill)
})

// POST /api/skills
skillsRouter.post('/', (req, res) => {
  const { name, description, triggerCommand, personaPrompt, tools, defaultParams, category, tags, exampleInputs } = req.body
  if (!name) return res.status(400).json({ error: 'name 为必填项' })
  const skill = skillRepository.create({
    name,
    description: description ?? null,
    triggerCommand: triggerCommand ?? null,
    personaPrompt: personaPrompt ?? null,
    tools: tools ?? [],
    defaultParams: defaultParams ?? {},
    source: 'user',
    filePath: null,
    category: category ?? null,
    tags: Array.isArray(tags) ? tags : [],
    exampleInputs: Array.isArray(exampleInputs) ? exampleInputs : [],
  })
  res.status(201).json(skill)
})

// GET /api/skills/:id
skillsRouter.get('/:id', (req, res) => {
  const skill = skillRepository.findById(req.params.id)
  if (!skill) return res.status(404).json({ error: 'Skill 不存在' })
  res.json(skill)
})

// PATCH /api/skills/:id
skillsRouter.patch('/:id', (req, res) => {
  const { name, description, triggerCommand, personaPrompt, tools, defaultParams, category, tags, exampleInputs } = req.body
  const skill = skillRepository.update(req.params.id, { name, description, triggerCommand, personaPrompt, tools, defaultParams, category, tags, exampleInputs })
  if (!skill) return res.status(404).json({ error: 'Skill 不存在' })
  res.json(skill)
})

// DELETE /api/skills/:id
skillsRouter.delete('/:id', (req, res) => {
  const ok = skillRepository.delete(req.params.id)
  if (!ok) return res.status(404).json({ error: 'Skill 不存在或为内置 Skill（不可删除）' })
  res.json({ success: true })
})

// POST /api/skills/:id/invoke — SSE, same pattern as /api/chat/stream
skillsRouter.post('/:id/invoke', async (req, res) => {
  const { params, sessionId, config, messages } = req.body as {
    params: string
    sessionId: string
    config: ChatConfig
    messages?: ChatMessage[]
  }

  if (!config) return res.status(400).json({ error: 'config 为必填项' })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = (event: string, data: unknown) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

  const controller = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) controller.abort()
    if (sessionId) executionService.abortAll(sessionId)
  })

  try {
    await skillService.invoke(
      req.params.id,
      params ?? '',
      sessionId ?? null,
      config,
      messages && messages.length > 0 ? messages : null,
      (chunk) => send('chunk', { chunk }),
      (call) => send('tool_call', call),
      (result) => send('tool_result', result),
      (event) => send('confirmation_required', event),
      controller.signal,
    )
    send('done', {})
  } catch (err: any) {
    if (err.name !== 'AbortError') {
      send('error', { error: err.message })
    }
  }
})

// POST /api/skills/:id/export
skillsRouter.post('/:id/export', (req, res) => {
  try {
    const filePath = skillService.exportSkill(req.params.id)
    res.json({ filePath })
  } catch (err: any) {
    res.status(404).json({ error: err.message })
  }
})
