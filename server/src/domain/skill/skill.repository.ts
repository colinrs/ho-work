import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import type { Skill, SkillSource, SkillCategory } from './skill.entity.js'

const mapRow = (r: any): Skill => ({
  id: r.id,
  name: r.name,
  description: r.description ?? null,
  triggerCommand: r.trigger_command ?? null,
  personaPrompt: r.persona_prompt ?? null,
  tools: JSON.parse(r.tools ?? '[]'),
  defaultParams: JSON.parse(r.default_params ?? '{}'),
  source: r.source as SkillSource,
  filePath: r.file_path ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  // V4.1
  category: (r.category || null) as SkillCategory | null,  // || coerces empty string to null too
  tags: JSON.parse(r.tags ?? '[]') as string[],
  exampleInputs: JSON.parse(r.example_inputs ?? '[]') as string[],
})

// Omit the three new fields from Skill first so the optional re-addition below takes effect.
// TypeScript intersection (&) does NOT make a required field optional — required wins.
// Omitting first is the only way to make these fields genuinely optional for callers.
type CreateSkillParams = Omit<Skill, 'id' | 'createdAt' | 'updatedAt' | 'category' | 'tags' | 'exampleInputs'> & {
  category?: SkillCategory | null
  tags?: string[]
  exampleInputs?: string[]
}

export const skillRepository = {
  findAll(search?: string): Skill[] {
    if (search) {
      const like = `%${search}%`
      return (db.prepare(
        `SELECT * FROM skills WHERE name LIKE ? OR description LIKE ? OR trigger_command LIKE ?
         ORDER BY source DESC, created_at ASC`,
      ).all(like, like, like) as any[]).map(mapRow)
    }
    return (db.prepare('SELECT * FROM skills ORDER BY source DESC, created_at ASC').all() as any[]).map(mapRow)
  },

  findById(id: string): Skill | null {
    const row = db.prepare('SELECT * FROM skills WHERE id = ?').get(id) as any
    return row ? mapRow(row) : null
  },

  findByTrigger(triggerCommand: string): Skill | null {
    const row = db.prepare('SELECT * FROM skills WHERE trigger_command = ?').get(triggerCommand) as any
    return row ? mapRow(row) : null
  },

  create(params: CreateSkillParams): Skill {
    const id = randomUUID()
    const now = Date.now()
    const category = params.category ?? null
    const tags = params.tags ?? []
    const exampleInputs = params.exampleInputs ?? []
    db.prepare(
      `INSERT INTO skills (id, name, description, trigger_command, persona_prompt, tools, default_params, source, file_path, category, tags, example_inputs, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, params.name, params.description, params.triggerCommand, params.personaPrompt,
      JSON.stringify(params.tools), JSON.stringify(params.defaultParams), params.source, params.filePath,
      category, JSON.stringify(tags), JSON.stringify(exampleInputs), now, now,
    )
    return skillRepository.findById(id)!
  },

  update(
    id: string,
    params: Partial<Pick<Skill, 'name' | 'description' | 'triggerCommand' | 'personaPrompt' | 'tools' | 'defaultParams' | 'category' | 'tags' | 'exampleInputs'>>,
  ): Skill | null {
    const now = Date.now()
    const sets: string[] = ['updated_at = ?']
    const values: any[] = [now]

    if (params.name !== undefined) { sets.push('name = ?'); values.push(params.name) }
    if (params.description !== undefined) { sets.push('description = ?'); values.push(params.description) }
    if (params.triggerCommand !== undefined) { sets.push('trigger_command = ?'); values.push(params.triggerCommand) }
    if (params.personaPrompt !== undefined) { sets.push('persona_prompt = ?'); values.push(params.personaPrompt) }
    if (params.tools !== undefined) { sets.push('tools = ?'); values.push(JSON.stringify(params.tools)) }
    if (params.defaultParams !== undefined) { sets.push('default_params = ?'); values.push(JSON.stringify(params.defaultParams)) }
    if (params.category !== undefined) { sets.push('category = ?'); values.push(params.category) }
    if (params.tags !== undefined) { sets.push('tags = ?'); values.push(JSON.stringify(params.tags)) }
    if (params.exampleInputs !== undefined) { sets.push('example_inputs = ?'); values.push(JSON.stringify(params.exampleInputs)) }

    values.push(id)
    db.prepare(`UPDATE skills SET ${sets.join(', ')} WHERE id = ?`).run(...values)
    return skillRepository.findById(id)
  },

  delete(id: string): boolean {
    const existing = skillRepository.findById(id)
    if (!existing || existing.source === 'builtin') return false
    db.prepare('DELETE FROM skills WHERE id = ?').run(id)
    return true
  },

  countBySource(source: string): number {
    const row = db.prepare('SELECT COUNT(*) as cnt FROM skills WHERE source = ?').get(source) as any
    return row.cnt as number
  },
}
