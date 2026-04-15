import { randomUUID } from 'crypto'
import { db } from '../../shared/db.js'
import { encrypt, decrypt } from '../../shared/crypto.js'
import type { ModelConfig } from './config.entity.js'

const mapRow = (r: any): ModelConfig => ({
  id: r.id,
  name: r.name,
  apiKey: decrypt(r.api_key),
  baseUrl: r.base_url,
  model: r.model,
  maxTokens: r.max_tokens,
  temperature: r.temperature,
  isDefault: r.is_default === 1,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const configRepository = {
  findAll(): ModelConfig[] {
    return (db.prepare(
      'SELECT * FROM model_configs ORDER BY created_at ASC'
    ).all() as any[]).map(mapRow)
  },

  create(data: Omit<ModelConfig, 'id' | 'createdAt' | 'updatedAt'>): ModelConfig {
    const id = randomUUID()
    const now = Date.now()
    if (data.isDefault) {
      db.prepare('UPDATE model_configs SET is_default=0').run()
    }
    db.prepare(
      `INSERT INTO model_configs (id,name,api_key,base_url,model,max_tokens,temperature,is_default,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(id, data.name, encrypt(data.apiKey), data.baseUrl, data.model,
      data.maxTokens, data.temperature, data.isDefault ? 1 : 0, now, now)
    return { ...data, id, createdAt: now, updatedAt: now }
  },

  update(id: string, fields: Partial<Omit<ModelConfig, 'id' | 'createdAt' | 'updatedAt'>>): void {
    const now = Date.now()
    if (fields.name !== undefined) db.prepare('UPDATE model_configs SET name=? WHERE id=?').run(fields.name, id)
    if (fields.apiKey !== undefined) db.prepare('UPDATE model_configs SET api_key=? WHERE id=?').run(encrypt(fields.apiKey), id)
    if (fields.baseUrl !== undefined) db.prepare('UPDATE model_configs SET base_url=? WHERE id=?').run(fields.baseUrl, id)
    if (fields.model !== undefined) db.prepare('UPDATE model_configs SET model=? WHERE id=?').run(fields.model, id)
    if (fields.maxTokens !== undefined) db.prepare('UPDATE model_configs SET max_tokens=? WHERE id=?').run(fields.maxTokens, id)
    if (fields.temperature !== undefined) db.prepare('UPDATE model_configs SET temperature=? WHERE id=?').run(fields.temperature, id)
    if (fields.isDefault !== undefined) {
      if (fields.isDefault) db.prepare('UPDATE model_configs SET is_default=0').run()
      db.prepare('UPDATE model_configs SET is_default=? WHERE id=?').run(fields.isDefault ? 1 : 0, id)
    }
    db.prepare('UPDATE model_configs SET updated_at=? WHERE id=?').run(now, id)
  },

  delete(id: string): void {
    db.prepare('DELETE FROM model_configs WHERE id=?').run(id)
  },
}
