import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Agent } from './agent.entity.js'

const mapRow = (r: any): Agent => ({
  id: r.id,
  name: r.name,
  personaPrompt: r.persona_prompt,
  tools: JSON.parse(r.tools ?? '[]'),
  isBuiltin: r.is_builtin === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const agentRepository = {
  findAll(): Agent[] {
    return (db.prepare('SELECT * FROM agents ORDER BY is_builtin DESC, created_at ASC').all() as any[]).map(mapRow)
  },

  findById(id: string): Agent | null {
    const row = db.prepare('SELECT * FROM agents WHERE id = ?').get(id) as any
    return row ? mapRow(row) : null
  },

  create(params: Omit<Agent, 'id' | 'createdAt' | 'updatedAt'>): Agent {
    const id = randomUUID()
    const now = Date.now()
    db.prepare(
      `INSERT INTO agents (id, name, persona_prompt, tools, is_builtin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, params.name, params.personaPrompt, JSON.stringify(params.tools), params.isBuiltin ? 1 : 0, now, now)
    return agentRepository.findById(id)!
  },

  update(id: string, params: Partial<Pick<Agent, 'name' | 'personaPrompt' | 'tools'>>): Agent | null {
    const existing = agentRepository.findById(id)
    if (!existing || existing.isBuiltin) return null

    const now = Date.now()
    const sets: string[] = ['updated_at = ?']
    const values: any[] = [now]

    if (params.name !== undefined) { sets.push('name = ?'); values.push(params.name) }
    if (params.personaPrompt !== undefined) { sets.push('persona_prompt = ?'); values.push(params.personaPrompt) }
    if (params.tools !== undefined) { sets.push('tools = ?'); values.push(JSON.stringify(params.tools)) }

    values.push(id)
    db.prepare(`UPDATE agents SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    return agentRepository.findById(id)!
  },

  delete(id: string): boolean {
    const existing = agentRepository.findById(id)
    if (!existing || existing.isBuiltin) return false
    db.prepare('DELETE FROM agents WHERE id = ?').run(id)
    return true
  },
}
