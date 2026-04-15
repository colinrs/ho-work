import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Tool, ToolSensitivity } from './tool.entity.js'

const mapRow = (r: any): Tool => ({
  id: r.id,
  name: r.name,
  description: r.description,
  schemaJson: r.schema_json,
  isBuiltin: r.is_builtin === 1,
  sensitivity: r.sensitivity as ToolSensitivity,
  createdAt: r.created_at,
})

export const toolRepository = {
  findAll(): Tool[] {
    return (db.prepare('SELECT * FROM tools ORDER BY name').all() as any[]).map(mapRow)
  },

  findByName(name: string): Tool | null {
    const row = db.prepare('SELECT * FROM tools WHERE name = ?').get(name) as any
    return row ? mapRow(row) : null
  },

  upsert(tool: Omit<Tool, 'createdAt'>): void {
    const now = Date.now()
    db.prepare(
      `INSERT OR REPLACE INTO tools (id, name, description, schema_json, is_builtin, sensitivity, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(tool.id, tool.name, tool.description, tool.schemaJson, tool.isBuiltin ? 1 : 0, tool.sensitivity, now)
  },

  seedBuiltins(tools: Omit<Tool, 'id' | 'createdAt'>[]): void {
    const stmt = db.prepare(
      `INSERT OR IGNORE INTO tools (id, name, description, schema_json, is_builtin, sensitivity, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    const now = Date.now()
    const runAll = db.transaction(() => {
      for (const tool of tools) {
        stmt.run(randomUUID(), tool.name, tool.description, tool.schemaJson, tool.isBuiltin ? 1 : 0, tool.sensitivity, now)
      }
    })
    runAll()
  },
}
