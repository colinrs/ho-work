import { Router } from 'express'
import { configService } from './config.service.js'

export const configsRouter = Router()

configsRouter.get('/', (_req, res) => {
  res.json(configService.getAll())
})

configsRouter.post('/', (req, res) => {
  const { name, apiKey, baseUrl, model, maxTokens = 2048, temperature = 0.7, isDefault = false } = req.body
  res.json(configService.create({ name, apiKey, baseUrl, model, maxTokens, temperature, isDefault }))
})

// /test must be before /:id
configsRouter.post('/test', async (req, res) => {
  const { apiKey, baseUrl, model } = req.body
  res.json(await configService.testConnection(apiKey, baseUrl, model))
})

configsRouter.patch('/:id', (req, res) => {
  configService.update(req.params.id, req.body)
  res.json({ ok: true })
})

configsRouter.delete('/:id', (req, res) => {
  configService.delete(req.params.id)
  res.json({ ok: true })
})
