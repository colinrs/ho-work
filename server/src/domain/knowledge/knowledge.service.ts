import fs from 'fs/promises'
import path from 'path'
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters'
import { Document } from '@langchain/core/documents'
import PQueue from 'p-queue'
import { knowledgeRepository } from './knowledge.repository.js'
import type { KnowledgeDoc } from './knowledge.entity.js'
import { addDocuments, similaritySearch, deleteByDocId, getAllVectorDocIds, compactIfNeeded, startCompactScheduler } from '../../shared/vector-store/lancedb.js'
import { settingService } from '../setting/setting.service.js'

export interface RetrievedChunk {
  source: string
  page: number | null
  chunkText: string
  score: number
  chunkIndex: number
}

// Drag-drop constants
const DRAG_DROP_SUPPORTED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.md', '.csv', '.xlsx'])
const MAX_DRAG_DROP_FILES = 5
const DRAG_DROP_CONCURRENCY = 2

// Shared queue — concurrency 3 to avoid overwhelming Ollama
const indexQueue = new PQueue({ concurrency: 3 })

// Separate queue for drag-drop indexing — max 2 concurrent
const dragDropQueue = new PQueue({ concurrency: DRAG_DROP_CONCURRENCY })

function getEmbeddingSettings(): { model: string } {
  return {
    model: settingService.get('embedding_model') ?? 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
  }
}

async function loadDocs(filePath: string, ext: string): Promise<Document[]> {
  if (ext === '.pdf') {
    const buffer = await fs.readFile(filePath)
    // pdf-parse v2: pass buffer via options.data, call getText() to extract text
    const { PDFParse } = await import('pdf-parse')
    const parser = new PDFParse({ data: buffer })
    const result = await parser.getText()
    return [new Document({ pageContent: result.text, metadata: { source: path.basename(filePath) } })]
  }
  if (ext === '.docx') {
    const buffer = await fs.readFile(filePath)
    const mammothMod = await import('mammoth')
    const mammoth = mammothMod.default ?? mammothMod
    const result = await mammoth.extractRawText({ buffer })
    return [new Document({ pageContent: result.value, metadata: { source: path.basename(filePath) } })]
  }
  if (ext === '.csv') {
    try {
      const text = await fs.readFile(filePath, 'utf-8')
      const { parse } = await import('csv-parse/sync')
      const records = parse(text, { columns: true, skip_empty_lines: true }) as Record<string, string>[]
      // Convert CSV rows to readable text
      const lines = records.map((row) =>
        Object.entries(row).map(([k, v]) => `${k}: ${v}`).join(', ')
      )
      const content = lines.join('\n')
      return [new Document({ pageContent: content, metadata: { source: path.basename(filePath) } })]
    } catch (e: any) {
      if (e.code === 'ERR_MODULE_NOT_FOUND' || e.code === 'MODULE_NOT_FOUND') {
        throw new Error('CSV 解析库未安装')
      }
      throw e
    }
  }
  if (ext === '.xlsx') {
    try {
      const xlsx = await import('xlsx')
      const workbook = xlsx.read(await fs.readFile(filePath))
      const texts: string[] = []
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName]
        const csv = xlsx.utils.sheet_to_csv(sheet)
        texts.push(`[Sheet: ${sheetName}]\n${csv}`)
      }
      const content = texts.join('\n\n')
      return [new Document({ pageContent: content, metadata: { source: path.basename(filePath) } })]
    } catch (e: any) {
      if (e.code === 'ERR_MODULE_NOT_FOUND' || e.code === 'MODULE_NOT_FOUND') {
        throw new Error('XLSX 解析库未安装')
      }
      throw e
    }
  }
  // .txt / .md — read directly
  const text = await fs.readFile(filePath, 'utf-8')
  return [new Document({ pageContent: text, metadata: { source: path.basename(filePath) } })]
}

async function doIndex(docId: string, filePath: string, filename: string): Promise<number> {
  const ext = path.extname(filename).toLowerCase()
  const rawDocs = await loadDocs(filePath, ext)

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 1000,
    chunkOverlap: 200,
    separators: ['\n\n', '\n', ' ', ''],
  })

  const splitDocs = await splitter.splitDocuments(rawDocs)
  const docs: Document[] = splitDocs.map((d: Document, i: number) => new Document({
    pageContent: d.pageContent,
    metadata: {
      docId,
      source: filename,
      page: (d.metadata?.loc?.pageNumber as number | undefined) ?? 0,
      chunkIndex: i,
    },
  }))

  const { model } = getEmbeddingSettings()
  await addDocuments(docs, docId, model)
  return docs.length
}

export const knowledgeService = {
  async indexFile(filePath: string, filename: string, fileSize: number): Promise<KnowledgeDoc> {
    const { model } = getEmbeddingSettings()
    const now = Date.now()
    const doc = knowledgeRepository.create({
      filename,
      filePath,
      fileSize,
      chunkCount: 0,
      status: 'indexing',
      embeddingModel: model,
      errorMessage: null,
      lastUsedAt: null,
      createdAt: now,
    })

    // Run indexing in background via queue
    indexQueue.add(async () => {
      try {
        const chunkCount = await doIndex(doc.id, filePath, filename)
        knowledgeRepository.updateStatus(doc.id, 'indexed', { chunkCount })
      } catch (e: any) {
        console.error('[indexing] failed for', filename, e)
        knowledgeRepository.updateStatus(doc.id, 'failed', {
          errorMessage: e.message ?? 'Indexing failed',
        })
      }
    })

    return doc
  },

  async retrieve(query: string, topK = 5): Promise<RetrievedChunk[]> {
    const { model } = getEmbeddingSettings()
    const results = await similaritySearch(query, topK + 5, model)
    // Filter out orphan vectors whose docId no longer exists in SQLite
    const validDocIds = new Set(knowledgeRepository.findAll().map((d) => d.id))
    const filtered = results.filter((r) => validDocIds.has(r.metadata.docId))
    console.log('[RAG] raw scores:', filtered.map(r => ({ source: r.metadata.source, score: r.score })))
    return filtered
      .filter((r) => r.score >= 0.1)
      .slice(0, topK)
      .map((r) => ({
        source: r.metadata.source,
        page: r.metadata.page,
        chunkText: r.pageContent,
        score: r.score,
        chunkIndex: r.metadata.chunkIndex,
      }))
  },

  async deleteDoc(id: string): Promise<void> {
    // Always delete from SQLite first, then clean up vector store
    knowledgeRepository.delete(id)
    try {
      await deleteByDocId(id)
    } catch (e) {
      console.error('[knowledge] deleteByDocId failed (record already removed from DB):', e)
    }
  },

  async reindexDoc(id: string): Promise<void> {
    const doc = knowledgeRepository.findById(id)
    if (!doc) throw new Error(`Document ${id} not found`)

    // Check file still accessible
    await fs.access(doc.filePath).catch(() => {
      knowledgeRepository.updateStatus(id, 'failed', {
        errorMessage: '文件路径已失效，请检查文件是否存在',
      })
      throw new Error('文件路径已失效，请检查文件是否存在')
    })

    knowledgeRepository.updateStatus(id, 'indexing', { chunkCount: 0 })
    await deleteByDocId(id)

    indexQueue.add(async () => {
      try {
        const chunkCount = await doIndex(id, doc.filePath, doc.filename)
        knowledgeRepository.updateStatus(id, 'indexed', { chunkCount })
      } catch (e: any) {
        knowledgeRepository.updateStatus(id, 'failed', {
          errorMessage: e.message ?? 'Re-indexing failed',
        })
      }
    })
  },

  async reindexAll(): Promise<void> {
    const docs = knowledgeRepository.findAll()
    for (const doc of docs) {
      await knowledgeService.reindexDoc(doc.id).catch(() => { /* individual failures handled inside */ })
    }
  },

  listDocs(): KnowledgeDoc[] {
    return knowledgeRepository.findAll()
  },

  searchDocs(query: string): KnowledgeDoc[] {
    const q = query.toLowerCase()
    return knowledgeRepository.findAll().filter((d) =>
      d.filename.toLowerCase().includes(q)
    )
  },

  async purgeOrphanVectors(): Promise<void> {
    try {
      const vectorDocIds = await getAllVectorDocIds()
      const dbDocIds = new Set(knowledgeRepository.findAll().map((d) => d.id))
      const orphans = vectorDocIds.filter((id) => !dbDocIds.has(id))
      if (orphans.length === 0) {
        startCompactScheduler()
        return
      }
      console.log(`[knowledge] purging ${orphans.length} orphan vector doc(s)`)
      for (const id of orphans) {
        await deleteByDocId(id).catch((e) =>
          console.error(`[knowledge] failed to purge orphan ${id}:`, e)
        )
      }
      // Force compact after purging orphans
      await compactIfNeeded(true)
      startCompactScheduler()
    } catch (e) {
      console.error('[knowledge] purgeOrphanVectors failed:', e)
      startCompactScheduler()
    }
  },

  /**
   * Drag-drop file indexing: validate files, then index accepted ones
   * via a separate concurrency-limited queue (max 2 concurrent).
   */
  async dragDropIndex(
    files: Array<{ filePath: string; filename: string; fileSize: number }>
  ): Promise<{
    accepted: KnowledgeDoc[]
    rejected: Array<{ filename: string; reason: string }>
  }> {
    // Validate file count
    if (files.length > MAX_DRAG_DROP_FILES) {
      return {
        accepted: [],
        rejected: files.map((f) => ({ filename: f.filename, reason: '每次最多拖入 5 个文件' })),
      }
    }

    const accepted: KnowledgeDoc[] = []
    const rejected: Array<{ filename: string; reason: string }> = []

    const { model } = getEmbeddingSettings()
    const now = Date.now()

    for (const file of files) {
      const ext = path.extname(file.filename).toLowerCase()
      if (!DRAG_DROP_SUPPORTED_EXTENSIONS.has(ext)) {
        rejected.push({ filename: file.filename, reason: '不支持该文件类型，请转换为文本格式后重试' })
        continue
      }

      // Create doc record immediately
      const doc = knowledgeRepository.create({
        filename: file.filename,
        filePath: file.filePath,
        fileSize: file.fileSize,
        chunkCount: 0,
        status: 'indexing',
        embeddingModel: model,
        errorMessage: null,
        lastUsedAt: null,
        createdAt: now,
      })
      accepted.push(doc)

      // Queue indexing via the drag-drop queue (concurrency 2) — fire and forget
      dragDropQueue.add(async () => {
        try {
          const chunkCount = await doIndex(doc.id, file.filePath, file.filename)
          knowledgeRepository.updateStatus(doc.id, 'indexed', { chunkCount })
        } catch (e: any) {
          console.error('[drag-drop indexing] failed for', file.filename, e)
          knowledgeRepository.updateStatus(doc.id, 'failed', {
            errorMessage: e.message ?? 'Indexing failed',
          })
        }
      })
    }

    // Return immediately — indexing continues in background queue
    return { accepted, rejected }
  },
}
