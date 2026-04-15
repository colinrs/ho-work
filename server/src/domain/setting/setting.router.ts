import { Router } from 'express'
import { settingService } from './setting.service.js'

export const settingsRouter = Router()

settingsRouter.get('/batch', (req, res) => {
  const raw = req.query.keys
  const keys = typeof raw === 'string' && raw ? raw.split(',') : []
  res.json(settingService.getMany(keys))
})

settingsRouter.get('/:key', (req, res) => {
  res.json({ value: settingService.get(req.params.key) })
})

settingsRouter.put('/:key', (req, res) => {
  settingService.set(req.params.key, req.body.value)
  res.json({ ok: true })
})
