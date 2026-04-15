import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Memory, MemoryCategory } from './memory.entity.js'

const mapRow = (r: any): Memory => ({
  id: r.id,
  content: r.content,
  category: r.category as MemoryCategory,
  sourceSessionId: r.source_session_id,
  createdAt: r.created_at,
  lastAccessedAt: r.last_accessed_at,
  vectorStatus: r.vector_status as 'ok' | 'pending',
})

export const memoryRepository = {
  create(params: Omit<Memory, 'id' | 'createdAt' | 'lastAccessedAt' | 'vectorStatus'>): Memory {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO memories (id, content, category, source_session_id, created_at, last_accessed_at, vector_status)
       VALUES (?, ?, ?, ?, ?, ?, 'ok')`
    ).run(id, params.content, params.category, params.sourceSessionId, now, now)
    return { id, ...params, createdAt: now, lastAccessedAt: now, vectorStatus: 'ok' as const }
  },

  findById(id: string): Memory | null {
    const row = db.prepare('SELECT * FROM memories WHERE id = ?').get(id) as any
    return row ? mapRow(row) : null
  },

  findAll(opts: {
    category?: MemoryCategory
    limit?: number
    offset?: number
    search?: string
  } = {}): Memory[] {
    const { category, limit = 50, offset = 0, search } = opts
    const conditions: string[] = []
    const params: any[] = []

    if (category) {
      conditions.push('category = ?')
      params.push(category)
    }
    if (search) {
      conditions.push('content LIKE ?')
      params.push(`%${search}%`)
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
    params.push(limit, offset)

    return (
      db.prepare(`SELECT * FROM memories ${where} ORDER BY last_accessed_at DESC LIMIT ? OFFSET ?`)
        .all(...params) as any[]
    ).map(mapRow)
  },

  count(category?: MemoryCategory): number {
    if (category) {
      const row = db.prepare('SELECT COUNT(*) as cnt FROM memories WHERE category = ?').get(category) as any
      return row.cnt
    }
    const row = db.prepare('SELECT COUNT(*) as cnt FROM memories').get() as any
    return row.cnt
  },

  touchAccessTime(ids: string[]): void {
    if (ids.length === 0) return
    const now = Date.now()
    const placeholders = ids.map(() => '?').join(', ')
    db.prepare(`UPDATE memories SET last_accessed_at = ? WHERE id IN (${placeholders})`).run(now, ...ids)
  },

  update(id: string, content: string): Memory {
    const now = Date.now()
    const result = db.prepare(
      'UPDATE memories SET content = ?, last_accessed_at = ? WHERE id = ?'
    ).run(content, now, id)
    if (result.changes === 0) throw new Error(`Memory not found: ${id}`)
    return memoryRepository.findById(id)!
  },

  delete(id: string): void {
    db.prepare('DELETE FROM memories WHERE id = ?').run(id)
  },

  /** Delete oldest memories (by last_accessed_at) to enforce capacity limit. */
  evictOldest(keepCount: number): string[] {
    const total = memoryRepository.count()
    if (total <= keepCount) return []

    const excess = total - keepCount
    const rows = db.prepare(
      'SELECT id FROM memories ORDER BY last_accessed_at ASC LIMIT ?'
    ).all(excess) as any[]

    const ids = rows.map((r: any) => r.id)
    if (ids.length > 0) {
      const placeholders = ids.map(() => '?').join(', ')
      db.prepare(`DELETE FROM memories WHERE id IN (${placeholders})`).run(...ids)
    }
    return ids
  },

  /** Purge memories by date range or category */
  purge(opts: { before?: number; category?: MemoryCategory }): number {
    const conditions: string[] = []
    const params: any[] = []

    if (opts.before) {
      conditions.push('created_at < ?')
      params.push(opts.before)
    }
    if (opts.category) {
      conditions.push('category = ?')
      params.push(opts.category)
    }
    if (conditions.length === 0) return 0

    const result = db.prepare(
      `DELETE FROM memories WHERE ${conditions.join(' AND ')}`
    ).run(...params)

    return result.changes
  },

  setVectorStatus(id: string, status: 'ok' | 'pending'): void {
    db.prepare('UPDATE memories SET vector_status = ? WHERE id = ?').run(status, id)
  },

  findPendingVectorSync(): Memory[] {
    return (
      db.prepare("SELECT * FROM memories WHERE vector_status = 'pending'").all() as any[]
    ).map(mapRow)
  },
}
