import { db } from '../../shared/db.js'
import { folderRepository } from './folder.repository.js'
import type { Folder } from './folder.entity.js'

function validateName(name: string): void {
  if (!name || name.length < 1 || name.length > 50) {
    throw Object.assign(new Error('Folder name must be 1–50 characters'), { status: 400 })
  }
}

// Recursively ungroup or cascade-delete all sessions/subfolders under a folder
function deleteRecursive(folderId: string, deleteMode: 'cascade' | 'ungroup'): void {
  const subFolders = (db.prepare('SELECT id FROM folders WHERE parent_id=?').all(folderId) as any[])
  for (const sub of subFolders) {
    deleteRecursive(sub.id, deleteMode)
  }
  if (deleteMode === 'cascade') {
    db.prepare('DELETE FROM sessions WHERE folder_id=?').run(folderId)
  } else {
    db.prepare('UPDATE sessions SET folder_id=NULL WHERE folder_id=?').run(folderId)
  }
  folderRepository.delete(folderId)
}

export const folderService = {
  getAll(): Folder[] {
    return folderRepository.findAll()
  },

  create(name: string, parentId: string | null = null, defaultConfigId: string | null = null): Folder {
    validateName(name)
    if (parentId) {
      const depth = folderRepository.getDepth(parentId)
      if (depth >= 2) {
        throw Object.assign(new Error('Nesting beyond 2 levels is not allowed'), { status: 400 })
      }
    }
    return folderRepository.create(name, parentId, defaultConfigId)
  },

  rename(id: string, name: string): void {
    validateName(name)
    const folder = folderRepository.findById(id)
    if (!folder) throw Object.assign(new Error('Folder not found'), { status: 404 })
    folderRepository.update(id, { name })
  },

  delete(id: string, deleteMode: 'cascade' | 'ungroup'): void {
    if (deleteMode !== 'cascade' && deleteMode !== 'ungroup') {
      throw Object.assign(new Error("deleteMode must be 'cascade' or 'ungroup'"), { status: 400 })
    }
    const folder = folderRepository.findById(id)
    if (!folder) throw Object.assign(new Error('Folder not found'), { status: 404 })
    deleteRecursive(id, deleteMode)
  },

  setDefaultConfig(id: string, configId: string | null): void {
    const folder = folderRepository.findById(id)
    if (!folder) throw Object.assign(new Error('Folder not found'), { status: 404 })
    folderRepository.update(id, { defaultConfigId: configId })
  },

  setDefaultSystemPrompt(id: string, prompt: string | null): void {
    const folder = folderRepository.findById(id)
    if (!folder) throw Object.assign(new Error('Folder not found'), { status: 404 })
    folderRepository.update(id, { defaultSystemPrompt: prompt })
  },

  applyConfigToSessions(id: string, configId: string): void {
    const folder = folderRepository.findById(id)
    if (!folder) throw Object.assign(new Error('Folder not found'), { status: 404 })
    db.prepare('UPDATE sessions SET config_id=? WHERE folder_id=?').run(configId, id)
  },

  reorder(updates: Array<{ id: string; sortOrder: number }>): void {
    folderRepository.reorder(updates)
  },
}
