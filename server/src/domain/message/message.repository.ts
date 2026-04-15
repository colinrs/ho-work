import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Message, MessageRole } from './message.entity.js'

const mapRow = (r: any): Message => ({
  id: r.id,
  sessionId: r.session_id,
  role: r.role as MessageRole,
  content: r.content,
  createdAt: r.created_at,
  isError: r.is_error === 1,
  rating: r.rating ?? null,
})

export interface PaginatedMessages {
  messages: Message[]
  hasMore: boolean
  nextCursor: string | null
}

export const messageRepository = {
  findBySession(sessionId: string): Message[] {
    return (db.prepare(
      'SELECT * FROM messages WHERE session_id=? ORDER BY created_at ASC'
    ).all(sessionId) as any[]).map(mapRow)
  },

  findBySessionPaginated(sessionId: string, limit = 50, beforeId?: string): PaginatedMessages {
    let rows: any[]
    
    if (beforeId) {
      const beforeMsg = db.prepare('SELECT created_at, id FROM messages WHERE id=?').get(beforeId) as any
      if (!beforeMsg) {
        return { messages: [], hasMore: false, nextCursor: null }
      }
      rows = db.prepare(
        `SELECT * FROM messages 
         WHERE session_id=? AND (created_at < ? OR (created_at = ? AND id < ?))
         ORDER BY created_at DESC, id DESC 
         LIMIT ?`
      ).all(sessionId, beforeMsg.created_at, beforeMsg.created_at, beforeMsg.id, limit + 1) as any[]
    } else {
      rows = db.prepare(
        `SELECT * FROM messages 
         WHERE session_id=? 
         ORDER BY created_at DESC, id DESC 
         LIMIT ?`
      ).all(sessionId, limit + 1) as any[]
    }

    const hasMore = rows.length > limit
    if (hasMore) rows.pop()
    
    const messages = rows.map(mapRow).reverse()
    const nextCursor = hasMore && messages.length > 0 ? messages[0].id : null

    return { messages, hasMore, nextCursor }
  },

  create(sessionId: string, role: MessageRole, content: string, isError = false): Message {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      'INSERT INTO messages (id, session_id, role, content, created_at, is_error) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, sessionId, role, content, now, isError ? 1 : 0)
    return { id, sessionId, role, content, createdAt: now, isError }
  },

  deleteFrom(sessionId: string, fromCreatedAt: number): void {
    db.prepare('DELETE FROM messages WHERE session_id=? AND created_at>=?').run(sessionId, fromCreatedAt)
  },

  findById(id: string): Message | null {
    const row = db.prepare('SELECT * FROM messages WHERE id=?').get(id) as any
    return row ? mapRow(row) : null
  },

  updateRating(id: string, rating: 1 | -1): void {
    db.prepare('UPDATE messages SET rating=? WHERE id=?').run(rating, id)
  },
}
