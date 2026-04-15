import { db } from '../../shared/db.js'
import { sessionRepository } from './session.repository.js'
import type { Session } from './session.entity.js'

export const sessionService = {
  getAll(): Session[] {
    return sessionRepository.findAll()
  },

  create(title = '新会话', configId: string | null = null, folderId: string | null = null): Session {
    // If a folder is specified and has a default_config_id, inherit it (unless configId explicitly provided)
    let resolvedConfigId = configId
    let resolvedSystemPrompt: string | null = null
    if (folderId) {
      const folder = db.prepare('SELECT default_config_id, default_system_prompt FROM folders WHERE id=?').get(folderId) as any
      if (folder?.default_config_id && configId === null) {
        resolvedConfigId = folder.default_config_id
      }
      if (folder?.default_system_prompt) {
        resolvedSystemPrompt = folder.default_system_prompt
      }
    }
    return sessionRepository.create(title, resolvedConfigId, folderId, resolvedSystemPrompt)
  },

  update(id: string, fields: { title?: string; configId?: string | null; folderId?: string | null; systemPrompt?: string | null; useRag?: boolean }): void {
    if (fields.systemPrompt !== undefined && fields.systemPrompt !== null && fields.systemPrompt.length > 2000) {
      throw Object.assign(new Error('System prompt must not exceed 2000 characters'), { status: 400 })
    }
    sessionRepository.update(id, fields)
  },

  move(id: string, folderId: string | null): void {
    sessionRepository.update(id, { folderId })
  },

  delete(id: string): void {
    sessionRepository.delete(id)
  },
}
