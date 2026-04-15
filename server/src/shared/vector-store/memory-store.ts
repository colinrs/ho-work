import * as lancedb from '@lancedb/lancedb'
import { LanceDB } from '@langchain/community/vectorstores/lancedb'
import { Document } from '@langchain/core/documents'
import path from 'path'
import os from 'os'
import { getEmbedder } from '../embeddings.js'

const DATA_DIR = process.env.DATA_DIR ?? path.join(os.homedir(), '.ai-agent')
const MEMORY_LANCE_PATH = path.join(DATA_DIR, 'memory.lance')
const TABLE_NAME = 'memories'

export interface MemorySearchResult {
  id: string
  content: string
  category: string
  score: number
}

let _db: lancedb.Connection | null = null
let _store: LanceDB | null = null

async function getDb(): Promise<lancedb.Connection> {
  if (!_db) _db = await lancedb.connect(MEMORY_LANCE_PATH)
  return _db
}

async function getStore(): Promise<LanceDB> {
  if (_store) return _store

  const db = await getDb()
  const embeddings = getEmbedder()
  const tableNames = await db.tableNames()

  if (tableNames.includes(TABLE_NAME)) {
    const table = await db.openTable(TABLE_NAME)
    _store = new LanceDB(embeddings, { table })
  } else {
    // Bootstrap table on first use
    _store = await LanceDB.fromDocuments(
      [new Document({
        pageContent: '__init__',
        metadata: { memoryId: '__init__', category: 'fact' },
      })],
      embeddings,
      { uri: MEMORY_LANCE_PATH, tableName: TABLE_NAME, mode: 'overwrite' },
    )
    const table = await db.openTable(TABLE_NAME)
    await table.delete("\"memoryId\" = '__init__'")
    _store = null
    const freshTable = await db.openTable(TABLE_NAME)
    _store = new LanceDB(embeddings, { table: freshTable })
  }

  return _store
}

export async function addMemoryVector(id: string, content: string, category: string): Promise<void> {
  const store = await getStore()
  await store.addDocuments([
    new Document({
      pageContent: content,
      metadata: { memoryId: id, category },
    }),
  ])
}

export async function searchMemoryVectors(query: string, k: number): Promise<MemorySearchResult[]> {
  const embeddings = getEmbedder()
  const queryVector = await embeddings.embedQuery(query)

  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return []

  const table = await db.openTable(TABLE_NAME)
  const rows = await table.vectorSearch(queryVector).limit(k).toArray()

  return rows
    .filter((r: any) => r.memoryId !== '__init__')
    .map((r: any) => ({
      id: r.memoryId ?? r.metadata?.memoryId ?? '',
      content: r.text ?? r.pageContent ?? '',
      category: r.category ?? r.metadata?.category ?? 'fact',
      score: r._distance !== undefined ? Math.max(0, 1 - r._distance / 4) : 1,
    }))
}

export async function deleteMemoryVector(id: string): Promise<void> {
  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return

  const table = await db.openTable(TABLE_NAME)
  await table.delete(`"memoryId" = '${id.replace(/'/g, "''")}'`)
  _store = null
}

export async function deleteMemoryVectorsBatch(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const db = await getDb()
  const tableNames = await db.tableNames()
  if (!tableNames.includes(TABLE_NAME)) return

  const table = await db.openTable(TABLE_NAME)
  const escaped = ids.map(id => `'${id.replace(/'/g, "''")}'`).join(', ')
  await table.delete(`"memoryId" IN (${escaped})`)
  _store = null
}

/** Check similarity between a new text and existing stored vectors.
 *  Returns true if any stored memory has similarity >= threshold. */
export async function isDuplicate(content: string, threshold = 0.95): Promise<boolean> {
  const results = await searchMemoryVectors(content, 1)
  if (results.length === 0) return false
  return results[0].score >= threshold
}
