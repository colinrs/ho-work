import { Router } from 'express'
import multer from 'multer'
import fs from 'fs/promises'
import { knowledgeService } from './knowledge.service.js'

export const knowledgeRouter = Router()

const SUPPORTED_EXTS = new Set(['.pdf', '.docx', '.txt', '.md', '.csv', '.xlsx'])
const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50 MB

// Extension check middleware — runs before multer writes to disk
knowledgeRouter.post('/upload', (req, res, next) => {
  // We need to peek at the filename before multer processes it.
  // multer will call this after parsing headers; use a pre-check via busboy header.
  // Simpler: let multer run but check extension in the route handler after.
  next()
})

const upload = multer({
  dest: 'temp-uploads/',
  limits: { fileSize: MAX_FILE_SIZE },
})

knowledgeRouter.post(
  '/upload',
  upload.single('file'),
  async (req, res) => {
    try {
      const file = req.file
      if (!file) {
        res.status(400).json({ error: 'No file provided' })
        return
      }

      // multer decodes multipart filenames as Latin-1 by default; re-encode to UTF-8
      const filename = Buffer.from(file.originalname, 'latin1').toString('utf8')
      const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase()
      if (!SUPPORTED_EXTS.has(ext)) {
        await fs.unlink(file.path).catch(() => {})
        res.status(415).json({ error: '不支持的文件类型，请上传 PDF、DOCX、TXT 或 MD 文件' })
        return
      }

      // Respond 202 immediately — indexing runs in background queue
      const doc = await knowledgeService.indexFile(file.path, filename, file.size)
      res.status(202).json(doc)
    } catch (e: any) {
      res.status(500).json({ error: e.message ?? 'Upload failed' })
    }
  },
)

// Handle multer file-size error
knowledgeRouter.use((err: any, _req: any, res: any, next: any) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: '文件超过 50MB 限制' })
    return
  }
  next(err)
})

// Drag-drop batch indexing — accepts JSON body with file paths (no multipart)
knowledgeRouter.post('/drag-drop', async (req, res) => {
  try {
    const { files } = req.body as { files?: unknown }
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'files 参数不能为空' })
      return
    }
    const validFiles = (files as Record<string, unknown>[])
      .map((f) => ({
        filePath: String(f['filePath'] ?? ''),
        filename: String(f['filename'] ?? ''),
        fileSize: Number(f['fileSize'] ?? 0),
      }))
      .filter((f) => f.filePath && f.filename)
    if (validFiles.length === 0) {
      res.status(400).json({ error: '文件列表格式无效' })
      return
    }
    // Returns immediately with accepted/rejected — indexing runs in background queue
    const result = await knowledgeService.dragDropIndex(validFiles)
    res.status(202).json(result)
  } catch (e: any) {
    res.status(500).json({ error: e.message ?? 'Drag-drop failed' })
  }
})

knowledgeRouter.get('/list', (_req, res) => {
  res.json(knowledgeService.listDocs())
})

knowledgeRouter.get('/search', (req, res) => {
  const q = (req.query.q as string) ?? ''
  res.json(knowledgeService.searchDocs(q))
})

knowledgeRouter.delete('/:id', async (req, res) => {
  try {
    await knowledgeService.deleteDoc(req.params.id)
    res.json({ success: true })
  } catch (e: any) {
    res.status(500).json({ error: e.message })
  }
})

knowledgeRouter.post('/:id/reindex', async (req, res) => {
  try {
    await knowledgeService.reindexDoc(req.params.id)
    res.status(202).json({ success: true })
  } catch (e: any) {
    const status = e.message?.includes('失效') ? 404 : 500
    res.status(status).json({ error: e.message })
  }
})

knowledgeRouter.post('/reindex-all', async (_req, res) => {
  try {
    // Fire and forget — runs via p-queue
    knowledgeService.reindexAll().catch(console.error)
    res.status(202).json({ success: true })
  } catch (e: any) {
    res.status(500).json({ error: e.message })
  }
})
