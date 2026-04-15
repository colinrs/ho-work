import { create } from 'zustand'
import { Folder } from '../types'

import { API_BASE } from '../config'

type SortMode = 'manual' | 'name' | 'created_at'

export function getSortedFolders(folders: Folder[], sortMode: SortMode): Folder[] {
  if (sortMode === 'name') {
    return [...folders].sort((a, b) => a.name.localeCompare(b.name))
  }
  if (sortMode === 'created_at') {
    return [...folders].sort((a, b) => a.createdAt - b.createdAt)
  }
  // manual: sort_order ASC NULLS LAST, createdAt ASC
  return [...folders].sort((a, b) => {
    if (a.sortOrder === null && b.sortOrder === null) return a.createdAt - b.createdAt
    if (a.sortOrder === null) return 1
    if (b.sortOrder === null) return -1
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
    return a.createdAt - b.createdAt
  })
}

interface FolderStore {
  folders: Folder[]
  collapsedIds: Set<string>
  sortMode: SortMode
  loadFolders: () => Promise<void>
  createFolder: (name: string, parentId?: string | null) => Promise<void>
  renameFolder: (id: string, name: string) => Promise<void>
  deleteFolder: (id: string, deleteMode: 'cascade' | 'ungroup') => Promise<void>
  setDefaultConfig: (id: string, configId: string | null) => Promise<void>
  applyConfigToSessions: (id: string, configId: string) => Promise<void>
  toggleCollapse: (id: string) => void
  loadCollapseState: () => Promise<void>
  reorderFolders: (updates: Array<{ id: string; sortOrder: number }>) => Promise<void>
  setSortMode: (mode: SortMode) => Promise<void>
  loadSortMode: () => Promise<void>
  restoreCollapseIds: (ids: Set<string>) => void
}

export const useFolderStore = create<FolderStore>((set, get) => ({
  folders: [],
  collapsedIds: new Set(),
  sortMode: 'manual',

  // 6.1 — CRUD actions
  loadFolders: async () => {
    const folders: Folder[] = await fetch(`${API_BASE}/folders`).then((r) => r.json())
    set((s) => ({ folders: getSortedFolders(folders, s.sortMode) }))
  },

  createFolder: async (name, parentId) => {
    const folder: Folder = await fetch(`${API_BASE}/folders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, parentId: parentId ?? null }),
    }).then((r) => r.json())
    set((s) => ({ folders: getSortedFolders([...s.folders, folder], s.sortMode) }))
  },

  renameFolder: async (id, name) => {
    const updated: Folder = await fetch(`${API_BASE}/folders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }).then((r) => r.json())
    set((s) => ({
      folders: getSortedFolders(
        s.folders.map((f) => (f.id === id ? updated : f)),
        s.sortMode,
      ),
    }))
  },

  deleteFolder: async (id, deleteMode) => {
    await fetch(`${API_BASE}/folders/${id}?deleteMode=${deleteMode}`, { method: 'DELETE' })
    set((s) => {
      const newCollapsed = new Set(s.collapsedIds)
      newCollapsed.delete(id)
      return {
        folders: s.folders.filter((f) => f.id !== id),
        collapsedIds: newCollapsed,
      }
    })
  },

  setDefaultConfig: async (id, configId) => {
    const updated: Folder = await fetch(`${API_BASE}/folders/${id}/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ configId }),
    }).then((r) => r.json())
    set((s) => ({
      folders: s.folders.map((f) => (f.id === id ? updated : f)),
    }))
  },

  applyConfigToSessions: async (id, configId) => {
    await fetch(`${API_BASE}/folders/${id}/apply-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ configId }),
    })
  },

  // 6.2 — toggleCollapse
  toggleCollapse: (id) => {
    set((s) => {
      const next = new Set(s.collapsedIds)
      const isNowCollapsed = !next.has(id)
      if (isNowCollapsed) {
        next.add(id)
      } else {
        next.delete(id)
      }
      // async persist — fire and forget
      fetch(`${API_BASE}/settings/folder_collapsed_${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: isNowCollapsed ? 'true' : 'false' }),
      }).catch((e) => console.error('Failed to persist collapse state:', e))
      return { collapsedIds: next }
    })
  },

  // 6.3 — loadCollapseState (single batch request instead of N individual requests)
  loadCollapseState: async () => {
    const { folders } = get()
    if (folders.length === 0) return
    const keys = folders.map((f) => `folder_collapsed_${f.id}`).join(',')
    try {
      const data: Record<string, string | null> = await fetch(
        `${API_BASE}/settings/batch?keys=${encodeURIComponent(keys)}`,
      ).then((r) => r.json())
      const collapsedIds = new Set(
        folders.filter((f) => data[`folder_collapsed_${f.id}`] === 'true').map((f) => f.id),
      )
      set({ collapsedIds })
    } catch {
      // leave collapsedIds as-is on error
    }
  },

  // 6.4 — reorderFolders (optimistic update with rollback)
  reorderFolders: async (updates) => {
    const prev = get().folders
    // optimistic update
    set((s) => {
      const orderMap = new Map(updates.map((u) => [u.id, u.sortOrder]))
      const updated = s.folders.map((f) =>
        orderMap.has(f.id) ? { ...f, sortOrder: orderMap.get(f.id)! } : f,
      )
      return { folders: getSortedFolders(updated, s.sortMode) }
    })
    try {
      await fetch(`${API_BASE}/folders/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates }),
      })
    } catch (e) {
      console.error('Failed to reorder folders, rolling back:', e)
      set({ folders: prev })
    }
  },

  // 6.5 — setSortMode / loadSortMode
  setSortMode: async (mode) => {
    set((s) => ({ sortMode: mode, folders: getSortedFolders(s.folders, mode) }))
    await fetch(`${API_BASE}/settings/folder_sort_mode`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: mode }),
    }).catch((e) => console.error('Failed to persist sort mode:', e))
  },

  loadSortMode: async () => {
    try {
      const res = await fetch(`${API_BASE}/settings/folder_sort_mode`)
      if (!res.ok) return
      const data = await res.json()
      const mode = data.value as SortMode
      if (mode === 'manual' || mode === 'name' || mode === 'created_at') {
        set((s) => ({ sortMode: mode, folders: getSortedFolders(s.folders, mode) }))
      }
    } catch (e) {
      console.error('Failed to load sort mode:', e)
    }
  },

  restoreCollapseIds: (ids) => {
    set({ collapsedIds: ids })
  },
}))
