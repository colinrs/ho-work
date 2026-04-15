import { Router } from 'express'
import fs from 'fs'
import path from 'path'
import { dataService } from './data.service.js'

export const dataRouter = Router()

dataRouter.get('/export', (_req, res) => {
  res.json(dataService.export())
})

dataRouter.post('/export-markdown', (req, res) => {
  const { filePath, content } = req.body as { filePath: string; content: string }
  if (!filePath || typeof content !== 'string') {
    return res.status(400).json({ error: 'filePath and content are required' })
  }
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, content, 'utf8')
    res.json({ ok: true })
  } catch (err: any) {
    res.status(500).json({ error: err.message })
  }
})

dataRouter.post('/import', (req, res) => {
  const { sessions = [], messages = [] } = req.body
  dataService.import(sessions, messages)
  res.json({ ok: true })
})
