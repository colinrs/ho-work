import { Router } from 'express'
import { agentService } from './agent.service.js'

export const agentsRouter = Router()

// GET /api/agents
agentsRouter.get('/', (_req, res) => {
  res.json({ items: agentService.findAll() })
})

// GET /api/agents/:id
agentsRouter.get('/:id', (req, res) => {
  const agent = agentService.findById(req.params.id)
  if (!agent) return res.status(404).json({ error: 'Agent 不存在' })
  res.json(agent)
})

// POST /api/agents
agentsRouter.post('/', (req, res) => {
  const { name, personaPrompt, tools } = req.body as {
    name: string
    personaPrompt: string
    tools: string[]
  }

  if (!name || !personaPrompt) {
    return res.status(400).json({ error: 'name 和 personaPrompt 为必填项' })
  }

  const agent = agentService.create({
    name,
    personaPrompt,
    tools: tools ?? [],
  })
  res.status(201).json(agent)
})

// PATCH /api/agents/:id
agentsRouter.patch('/:id', (req, res) => {
  const { name, personaPrompt, tools } = req.body as {
    name?: string
    personaPrompt?: string
    tools?: string[]
  }

  const agent = agentService.update(req.params.id, { name, personaPrompt, tools })
  if (!agent) return res.status(404).json({ error: 'Agent 不存在或为内置 Agent（不可修改）' })
  res.json(agent)
})

// DELETE /api/agents/:id
agentsRouter.delete('/:id', (req, res) => {
  const ok = agentService.delete(req.params.id)
  if (!ok) return res.status(404).json({ error: 'Agent 不存在或为内置 Agent（不可删除）' })
  res.json({ success: true })
})
