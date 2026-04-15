import { db } from '../../shared/db.js'
import type { Draft } from './draft.entity.js'

const mapRow = (r: any): Draft => ({
  sessionId: r.session_id,
  content: r.content,
  updatedAt: r.updated_at,
})

export const draftRepository = {
  findBySessionId(sessionId: string): Draft | null {
    const row = db.prepare('SELECT * FROM drafts WHERE session_id=?').get(sessionId) as any
    return row ? mapRow(row) : null
  },

  upsert(sessionId: string, content: string): void {
    const now = Date.now()
    db.prepare(
      'INSERT INTO drafts (session_id, content, updated_at) VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET content=excluded.content, updated_at=excluded.updated_at'
    ).run(sessionId, content, now)
  },

  delete(sessionId: string): void {
    db.prepare('DELETE FROM drafts WHERE session_id=?').run(sessionId)
  },
}
