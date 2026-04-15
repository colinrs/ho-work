import { db } from '../../shared/db.js'

export interface ExportPayload {
  version: string
  exportedAt: number
  sessions: unknown[]
  messages: unknown[]
}

export const dataService = {
  export(): ExportPayload {
    const sessions = db.prepare(
      'SELECT id, title, config_id as configId, created_at as createdAt, updated_at as updatedAt FROM sessions'
    ).all()
    const messages = db.prepare(
      'SELECT id, session_id as sessionId, role, content, created_at as createdAt, is_error as isError FROM messages'
    ).all()
    return { version: '1.0', exportedAt: Date.now(), sessions, messages }
  },

  import(sessions: any[], messages: any[]): void {
    const insertSession = db.prepare(
      'INSERT OR REPLACE INTO sessions (id, title, config_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    )
    const insertMessage = db.prepare(
      'INSERT OR REPLACE INTO messages (id, session_id, role, content, created_at, is_error) VALUES (?, ?, ?, ?, ?, ?)'
    )
    db.transaction(() => {
      for (const s of sessions) insertSession.run(s.id, s.title, s.configId, s.createdAt, s.updatedAt)
      for (const m of messages) insertMessage.run(m.id, m.sessionId, m.role, m.content, m.createdAt, m.isError ? 1 : 0)
    })()
  },
}
