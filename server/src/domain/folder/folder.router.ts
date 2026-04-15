import { Router } from 'express'
import { folderService } from './folder.service.js'

export const foldersRouter = Router()

foldersRouter.get('/', (_req, res) => {
  res.json(folderService.getAll())
})

// PUT /reorder must come before /:id to avoid route conflict
foldersRouter.put('/reorder', (req, res) => {
  const { updates } = req.body
  folderService.reorder(updates)
  res.json({ ok: true })
})

foldersRouter.post('/', (req, res) => {
  try {
    const { name, parentId, defaultConfigId } = req.body
    const folder = folderService.create(name, parentId ?? null, defaultConfigId ?? null)
    res.json(folder)
  } catch (err: any) {
    res.status(err.status ?? 500).json({ error: err.message })
  }
})

foldersRouter.patch('/:id', (req, res) => {
  try {
    const { name, defaultSystemPrompt } = req.body
    if (name !== undefined) {
      folderService.rename(req.params.id, name)
    }
    if (defaultSystemPrompt !== undefined) {
      folderService.setDefaultSystemPrompt(req.params.id, defaultSystemPrompt ?? null)
    }
    res.json({ ok: true })
  } catch (err: any) {
    res.status(err.status ?? 500).json({ error: err.message })
  }
})

foldersRouter.delete('/:id', (req, res) => {
  try {
    const deleteMode = (req.query.deleteMode as string) ?? 'ungroup'
    folderService.delete(req.params.id, deleteMode as 'cascade' | 'ungroup')
    res.json({ ok: true })
  } catch (err: any) {
    res.status(err.status ?? 500).json({ error: err.message })
  }
})

foldersRouter.patch('/:id/config', (req, res) => {
  try {
    const { configId } = req.body
    folderService.setDefaultConfig(req.params.id, configId ?? null)
    res.json({ ok: true })
  } catch (err: any) {
    res.status(err.status ?? 500).json({ error: err.message })
  }
})

foldersRouter.post('/:id/apply-config', (req, res) => {
  try {
    const { configId } = req.body
    folderService.applyConfigToSessions(req.params.id, configId)
    res.json({ ok: true })
  } catch (err: any) {
    res.status(err.status ?? 500).json({ error: err.message })
  }
})
