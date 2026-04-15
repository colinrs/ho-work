import * as lancedb from '@lancedb/lancedb'
import { LanceDB } from '@langchain/community/vectorstores/lancedb'
import { Document } from '@langchain/core/documents'
import path from 'path'
import os from 'os'
import { getEmbedder, resetEmbedder } from '../embeddings.js'

const DATA_DIR = process.env.DATA_DIR ?? path.join(os.homedir(), '.ai-agent')
const LANCE_PATH = path.join(DATA_DIR, 'knowledge.lance')
const TABLE_NAME = 'docs'

export interface ScoredDocument {
  pageContent: string
  metadata: {
    docId: string
    source: string
    page: number
    chunkIndex: number
  }
  score: number
}

// Singletons
let _db: lancedb.Connection | null = null
let _vectorStore: LanceDB | null = null

/** Call when embedding model setting changes */
export function resetVectorStore(): void {
  _vectorStore = null
  resetEmbedder()
}

async function getDb(): Promise<lancedb.Connection> {
  if (!_db) _db = await lancedb.connect(LANCE_PATH)
  return _db
}

export async function getVectorStore(embeddingModel = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'): Promise<LanceDB> {
  if (_vectorStore) return _vectorStore

  const db = await getDb()
  const embeddings = getEmbedder(embeddingModel)
  const tableNames = await db.tableNames()

  if (tableNames.includes(TABLE_NAME)) {
    const table = await db.openTable(TABLE_NAME)
    _vectorStore = new LanceDB(embeddings, { table })
  } else {
    // Bootstrap: fromDocuments creates the table with the right schema
    _vectorStore = await LanceDB.fromDocuments(
      [new Document({
        pageContent: '__init__',
        metadata: { docId: '__init__', source: '', page: 0, chunkIndex: 0 },
      })],
      embeddings,
      { uri: LANCE_PATH, tableName: TABLE_NAME, mode: 'overwrite' },
    )
    // Remove the placeholder row
    const table = await db.openTable(TABLE_NAME)
    await table.delete("source = ''")
  }

  return _vectorStore
}

export async function addDocuments(
  docs: Document[],
  _docId: string,
  embeddingModel = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
): Promise<void> {
  const store = await getVectorStore(embeddingModel)
  await store.addDocuments(docs)
}

export async function similaritySearch(
  query: string,
  k: number,
  embeddingModel = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
): Promise<ScoredDocument[]> {
  const embeddings = getEmbedder(embeddingModel)
  const queryVector = await embeddings.embedQuery(query)

  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return []

  const table = await db.openTable(TABLE_NAME)
  const rows = await table
    .vectorSearch(queryVector)
    .limit(k)
    .toArray()

  return rows.map((r: any) => ({
    pageContent: r.text ?? r.pageContent ?? '',
    metadata: {
      docId: r.docId ?? r.metadata?.docId ?? '',
      source: r.source ?? r.metadata?.source ?? '',
      page: r.page ?? r.metadata?.page ?? 0,
      chunkIndex: r.chunkIndex ?? r.metadata?.chunkIndex ?? 0,
    },
    // _distance is squared L2 distance (LanceDB default); for normalized vectors:
    // cos_sim = 1 - d²/2, so score = max(0, 1 - _distance / 2)
    score: r._distance !== undefined ? Math.max(0, 1 - r._distance / 2) : 1,
  }))
}

export async function deleteByDocId(docId: string): Promise<void> {
  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return
  const table = await db.openTable(TABLE_NAME)
  await table.delete(`"docId" = '${docId.replace(/'/g, "''")}'`)
  _vectorStore = null
  _deleteSinceCompact++
}

// Track deletions to decide when to compact
let _deleteSinceCompact = 0
let _compactTimer: ReturnType<typeof setInterval> | null = null
const COMPACT_DELETE_THRESHOLD = 10
const COMPACT_INTERVAL_MS = 5 * 60 * 1000 // check every 5 minutes

export async function compactIfNeeded(force = false): Promise<boolean> {
  if (!force && _deleteSinceCompact < COMPACT_DELETE_THRESHOLD) return false
  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return false
  try {
    const table = await db.openTable(TABLE_NAME)
    await table.optimize({
      cleanupOlderThan: new Date(),
    })
    console.log(`[lancedb] compacted table (${_deleteSinceCompact} deletes since last compact)`)
    _deleteSinceCompact = 0
    _vectorStore = null
    return true
  } catch (e) {
    console.error('[lancedb] compact failed:', e)
    return false
  }
}

export function startCompactScheduler(): void {
  if (_compactTimer) return
  _compactTimer = setInterval(() => {
    compactIfNeeded().catch(() => {})
  }, COMPACT_INTERVAL_MS)
  // Don't block process exit
  if (_compactTimer.unref) _compactTimer.unref()
}

export function stopCompactScheduler(): void {
  if (_compactTimer) {
    clearInterval(_compactTimer)
    _compactTimer = null
  }
}

export async function getAllVectorDocIds(): Promise<string[]> {
  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return []
  const table = await db.openTable(TABLE_NAME)
  const rows = await table.query().select(['docId']).toArray()
  const ids = new Set<string>()
  for (const r of rows as any[]) {
    if (r.docId) ids.add(r.docId)
  }
  return Array.from(ids)
}

export async function getDocChunks(docId: string): Promise<ScoredDocument[]> {
  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return []
  const table = await db.openTable(TABLE_NAME)
  const rows = await table.search('').where(`"docId" = '${docId.replace(/'/g, "''")}'`).toArray()
  return rows.map((r: any) => ({
    pageContent: r.text ?? r.pageContent ?? '',
    metadata: r.metadata ?? {},
    score: 1,
  }))
}
