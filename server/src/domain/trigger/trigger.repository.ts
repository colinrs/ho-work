import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Trigger, TriggerType } from './trigger.entity.js'

const mapRow = (r: any): Trigger => ({
  id: r.id,
  name: r.name,
  type: r.type as TriggerType,
  config: JSON.parse(r.config ?? '{}'),
  workflowTemplateId: r.workflow_template_id,
  enabled: r.enabled === 1,
  lastRunAt: r.last_run_at,
  nextRunAt: r.next_run_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const triggerRepository = {
  findAll(): Trigger[] {
    return (db.prepare('SELECT * FROM triggers ORDER BY created_at DESC').all() as any[]).map(mapRow)
  },

  findById(id: string): Trigger | null {
    const row = db.prepare('SELECT * FROM triggers WHERE id = ?').get(id) as any
    return row ? mapRow(row) : null
  },

  findEnabled(): Trigger[] {
    return (db.prepare('SELECT * FROM triggers WHERE enabled = 1').all() as any[]).map(mapRow)
  },

  /** Triggers that should have fired but didn't (missed during downtime) */
  findMissed(): Trigger[] {
    const now = Date.now()
    return (
      db.prepare('SELECT * FROM triggers WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at < ?')
        .all(now) as any[]
    ).map(mapRow)
  },

  create(params: Omit<Trigger, 'id' | 'createdAt' | 'updatedAt' | 'lastRunAt' | 'nextRunAt'>): Trigger {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO triggers (id, name, type, config, workflow_template_id, enabled, last_run_at, next_run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
    ).run(id, params.name, params.type, JSON.stringify(params.config), params.workflowTemplateId, params.enabled ? 1 : 0, now, now)
    return triggerRepository.findById(id)!
  },

  update(id: string, fields: Partial<Pick<Trigger, 'name' | 'config' | 'workflowTemplateId' | 'enabled'>>): void {
    const now = Date.now()
    const sets: string[] = ['updated_at = ?']
    const params: any[] = [now]

    if (fields.name !== undefined) { sets.push('name = ?'); params.push(fields.name) }
    if (fields.config !== undefined) { sets.push('config = ?'); params.push(JSON.stringify(fields.config)) }
    if (fields.workflowTemplateId !== undefined) { sets.push('workflow_template_id = ?'); params.push(fields.workflowTemplateId) }
    if (fields.enabled !== undefined) { sets.push('enabled = ?'); params.push(fields.enabled ? 1 : 0) }

    params.push(id)
    db.prepare(`UPDATE triggers SET ${sets.join(', ')} WHERE id = ?`).run(...params)
  },

  recordRun(id: string, nextRunAt: number | null): void {
    const now = Date.now()
    db.prepare('UPDATE triggers SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?')
      .run(now, nextRunAt, now, id)
  },

  delete(id: string): void {
    db.prepare('DELETE FROM triggers WHERE id = ?').run(id)
  },
}
