import { create } from 'zustand'
import { KnowledgeDoc } from '../types'

import { API_BASE } from '../config'

const SUPPORTED_EXTENSIONS = ['.pdf', '.docx', '.txt', '.md']
const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50 MB

interface KnowledgeStore {
  docs: KnowledgeDoc[]
  isUploading: boolean
  uploadProgress: Record<string, number> // filename → 0-100
  ragEnabled: boolean

  loadDocs: () => Promise<void>
  uploadFiles: (files: File[]) => Promise<void>
  deleteDoc: (id: string) => Promise<void>
  reindexDoc: (id: string) => Promise<void>
  reindexAll: () => Promise<void>
  reindexDocWithNewFile: (id: string, newFile: File) => Promise<void>
  setRagEnabled: (enabled: boolean) => Promise<void>
  startPolling: () => void
  stopPolling: () => void
}

let _pollTimer: ReturnType<typeof setTimeout> | null = null
let _pollDelay = 2000

function hasIndexingDocs(docs: KnowledgeDoc[]): boolean {
  return docs.some((d) => d.status === 'indexing' || d.status === 'pending')
}

export const useKnowledgeStore = create<KnowledgeStore>((set, get) => ({
  docs: [],
  isUploading: false,
  uploadProgress: {},
  ragEnabled: true,

  loadDocs: async () => {
    try {
      const [docs, ragSetting] = await Promise.all([
        fetch(`${API_BASE}/knowledge/list`).then((r) => r.json()),
        fetch(`${API_BASE}/settings/rag_enabled`).then((r) => r.json()).catch(() => ({ value: 'true' })),
      ])
      set({ docs, ragEnabled: ragSetting.value !== 'false' })
    } catch (err) {
      console.error('[knowledge] loadDocs failed:', err)
    }
  },

  uploadFiles: async (files: File[]) => {
    // Client-side validation
    const valid: File[] = []
    for (const file of files) {
      const ext = '.' + file.name.split('.').pop()?.toLowerCase()
      if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        console.warn(`[knowledge] unsupported extension: ${file.name}`)
        continue
      }
      if (file.size > MAX_FILE_SIZE) {
        console.warn(`[knowledge] file too large: ${file.name}`)
        continue
      }
      valid.push(file)
    }
    if (valid.length === 0) return

    set({ isUploading: true })
    try {
      for (const file of valid) {
        set((s) => ({ uploadProgress: { ...s.uploadProgress, [file.name]: 0 } }))
        const form = new FormData()
        form.append('file', file)
        await fetch(`${API_BASE}/knowledge/upload`, { method: 'POST', body: form })
        set((s) => ({ uploadProgress: { ...s.uploadProgress, [file.name]: 100 } }))
      }
      await get().loadDocs()
      get().startPolling()
    } finally {
      set({ isUploading: false })
    }
  },

  deleteDoc: async (id: string) => {
    const res = await fetch(`${API_BASE}/knowledge/${id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error('Delete failed')
    set((s) => ({ docs: s.docs.filter((d) => d.id !== id) }))
  },

  reindexDoc: async (id: string) => {
    await fetch(`${API_BASE}/knowledge/${id}/reindex`, { method: 'POST' })
    await get().loadDocs()
    get().startPolling()
  },

  reindexAll: async () => {
    await fetch(`${API_BASE}/knowledge/reindex-all`, { method: 'POST' })
    await get().loadDocs()
    get().startPolling()
  },

  reindexDocWithNewFile: async (id, newFile) => {
    await get().deleteDoc(id)
    await get().uploadFiles([newFile])
  },

  setRagEnabled: async (enabled: boolean) => {
    set({ ragEnabled: enabled })
    await fetch(`${API_BASE}/settings/rag_enabled`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: String(enabled) }),
    })
  },

  startPolling: () => {
    if (_pollTimer) return // already polling
    _pollDelay = 2000

    const poll = async () => {
      await get().loadDocs()
      if (hasIndexingDocs(get().docs)) {
        _pollDelay = Math.min(_pollDelay * 2, 8000)
        _pollTimer = setTimeout(poll, _pollDelay)
      } else {
        _pollTimer = null
        _pollDelay = 2000
      }
    }

    _pollTimer = setTimeout(poll, _pollDelay)
  },

  stopPolling: () => {
    if (_pollTimer) {
      clearTimeout(_pollTimer)
      _pollTimer = null
    }
    _pollDelay = 2000
  },
}))
