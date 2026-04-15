import { Router } from 'express'
import { systemPromptService } from './system-prompt.service.js'

export const systemPromptRouter = Router()

systemPromptRouter.get('/builtin', (_req, res) => {
  res.json({ prompt: systemPromptService.BUILTIN_DEFAULT_PROMPT })
})
