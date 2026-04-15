import { Router } from 'express'
import { toolService } from './tool.service.js'

export const toolRouter = Router()

// GET /api/tools — list all tools
toolRouter.get('/', (_req, res) => {
  res.json(toolService.getAll())
})

// GET /api/tools/available — list available tools (for now same as all)
toolRouter.get('/available', (_req, res) => {
  res.json(toolService.getAll())
})
