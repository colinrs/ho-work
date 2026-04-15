import { Router } from 'express'
import { searchService, type SearchResult } from './search.service.js'

export const searchRouter = Router()

// GET /api/search?q=<string>&folder_id=<string?>
searchRouter.get('/', (req, res) => {
  const q = String(req.query.q ?? '')
  const folderId = req.query.folder_id ? String(req.query.folder_id) : undefined

  if (q.length < 2) {
    res.status(400).json({ error: 'query too short' })
    return
  }

  const results = searchService.search(q, folderId)
  res.json(results)
})
