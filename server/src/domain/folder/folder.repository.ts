import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Folder } from './folder.entity.js'

const mapRow = (r: any): Folder => ({
  id: r.id,
  name: r.name,
  parentId: r.parent_id,
  icon: r.icon,
  defaultConfigId: r.default_config_id,
  defaultSystemPrompt: r.default_system_prompt ?? null,
  sortOrder: r.sort_order,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const folderRepository = {
  findAll(): Folder[] {
    return (db.prepare(
      'SELECT * FROM folders ORDER BY sort_order ASC NULLS LAST, created_at ASC'
    ).all() as any[]).map(mapRow)
  },

  findById(id: string): Folder | null {
    const row = db.prepare('SELECT * FROM folders WHERE id=?').get(id) as any
    return row ? mapRow(row) : null
  },

  create(name: string, parentId: string | null = null, defaultConfigId: string | null = null): Folder {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      'INSERT INTO folders (id, name, parent_id, icon, default_config_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, NULL, ?, NULL, ?, ?)'
    ).run(id, name, parentId, defaultConfigId, now, now)
    return { id, name, parentId, icon: null, defaultConfigId, defaultSystemPrompt: null, sortOrder: null, createdAt: now, updatedAt: now }
  },

  update(id: string, fields: Partial<Pick<Folder, 'name' | 'defaultConfigId' | 'defaultSystemPrompt'>>): void {
    const now = Date.now()
    if (fields.name !== undefined) {
      db.prepare('UPDATE folders SET name=?, updated_at=? WHERE id=?').run(fields.name, now, id)
    }
    if (fields.defaultConfigId !== undefined) {
      db.prepare('UPDATE folders SET default_config_id=?, updated_at=? WHERE id=?').run(fields.defaultConfigId, now, id)
    }
    if (fields.defaultSystemPrompt !== undefined) {
      db.prepare('UPDATE folders SET default_system_prompt=?, updated_at=? WHERE id=?').run(fields.defaultSystemPrompt, now, id)
    }
  },

  reorder(updates: Array<{ id: string; sortOrder: number }>): void {
    const stmt = db.prepare('UPDATE folders SET sort_order=? WHERE id=?')
    const tx = db.transaction(() => {
      for (const { id, sortOrder } of updates) {
        stmt.run(sortOrder, id)
      }
    })
    tx()
  },

  delete(id: string): void {
    db.prepare('DELETE FROM folders WHERE id=?').run(id)
  },

  getDepth(id: string): number {
    let depth = 1
    let current = db.prepare('SELECT parent_id FROM folders WHERE id=?').get(id) as any
    while (current && current.parent_id) {
      depth++
      current = db.prepare('SELECT parent_id FROM folders WHERE id=?').get(current.parent_id) as any
    }
    return depth
  },
}
