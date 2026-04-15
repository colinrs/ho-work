import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Session } from './session.entity.js'

const mapRow = (r: any): Session => ({
  id: r.id,
  title: r.title,
  configId: r.config_id,
  folderId: r.folder_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  systemPrompt: r.system_prompt ?? null,
  useRag: r.use_rag === 1,
  lastMessagePreview: r.last_message_preview ?? null,
})

export const sessionRepository = {
  findAll(): Session[] {
    return (db.prepare(`
      SELECT s.id, s.title, s.config_id, s.folder_id, s.system_prompt, s.use_rag, s.created_at, s.updated_at,
        (SELECT content FROM messages WHERE session_id = s.id ORDER BY created_at DESC LIMIT 1) AS last_message_preview
      FROM sessions s
      ORDER BY s.updated_at DESC
    `).all() as any[]).map(mapRow)
  },

  findById(id: string): Session | null {
    const row = db.prepare(`
      SELECT s.id, s.title, s.config_id, s.folder_id, s.system_prompt, s.use_rag, s.created_at, s.updated_at,
        (SELECT content FROM messages WHERE session_id = s.id ORDER BY created_at DESC LIMIT 1) AS last_message_preview
      FROM sessions s WHERE s.id=?
    `).get(id) as any
    return row ? mapRow(row) : null
  },

  create(title: string, configId: string | null = null, folderId: string | null = null, systemPrompt: string | null = null): Session {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      'INSERT INTO sessions (id, title, config_id, folder_id, system_prompt, use_rag, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
    ).run(id, title, configId, folderId, systemPrompt, now, now)
    return { id, title, configId, folderId, systemPrompt, useRag: false, createdAt: now, updatedAt: now }
  },

  update(id: string, fields: { title?: string; configId?: string | null; folderId?: string | null; systemPrompt?: string | null; useRag?: boolean }): void {
    const now = Date.now()
    if (fields.title !== undefined) {
      db.prepare('UPDATE sessions SET title=?, updated_at=? WHERE id=?').run(fields.title, now, id)
    }
    if (fields.configId !== undefined) {
      db.prepare('UPDATE sessions SET config_id=?, updated_at=? WHERE id=?').run(fields.configId, now, id)
    }
    if (fields.folderId !== undefined) {
      db.prepare('UPDATE sessions SET folder_id=?, updated_at=? WHERE id=?').run(fields.folderId, now, id)
    }
    if (fields.systemPrompt !== undefined) {
      db.prepare('UPDATE sessions SET system_prompt=?, updated_at=? WHERE id=?').run(fields.systemPrompt, now, id)
    }
    if (fields.useRag !== undefined) {
      db.prepare('UPDATE sessions SET use_rag=?, updated_at=? WHERE id=?').run(fields.useRag ? 1 : 0, now, id)
    }
  },

  delete(id: string): void {
    db.prepare('DELETE FROM sessions WHERE id=?').run(id)
  },
}
