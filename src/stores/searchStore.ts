import { create } from 'zustand'
import { SearchResult } from '../types'

import { API_BASE } from '../config'

interface SearchStore {
  query: string
  results: SearchResult[]
  isSearching: boolean
  folderFilterEnabled: boolean
  highlightedMessageId: string | null
  activeFolderId: string | null

  setQuery: (q: string, folderId?: string | null) => void
  clearSearch: () => void
  toggleFolderFilter: (folderId?: string | null) => void
  navigateToResult: (result: SearchResult, onNavigate: (sessionId: string) => void) => void
  setActiveFolderId: (id: string | null) => void
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null

export const useSearchStore = create<SearchStore>((set, get) => ({
  query: '',
  results: [],
  isSearching: false,
  folderFilterEnabled: false,
  highlightedMessageId: null,
  activeFolderId: null,

  setActiveFolderId: (id) => set({ activeFolderId: id }),

  setQuery: (q, folderId) => {
    set({ query: q })

    if (debounceTimer) clearTimeout(debounceTimer)

    if (q.length < 2) {
      set({ results: [], isSearching: false })
      return
    }

    set({ isSearching: true })
    debounceTimer = setTimeout(async () => {
      try {
        const { folderFilterEnabled, activeFolderId } = get()
        const params = new URLSearchParams({ q })
        if (folderFilterEnabled && (folderId ?? activeFolderId)) {
          params.set('folder_id', (folderId ?? activeFolderId)!)
        }
        const res = await fetch(`${API_BASE}/search?${params}`)
        if (res.ok) {
          const data: SearchResult[] = await res.json()
          set({ results: data, isSearching: false })
        } else {
          set({ results: [], isSearching: false })
        }
      } catch {
        set({ results: [], isSearching: false })
      }
    }, 300)
  },

  clearSearch: () => {
    if (debounceTimer) clearTimeout(debounceTimer)
    set({ query: '', results: [], isSearching: false, highlightedMessageId: null })
  },

  toggleFolderFilter: (folderId) => {
    const next = !get().folderFilterEnabled
    set({ folderFilterEnabled: next })
    // 重新执行当前查询
    const { query, activeFolderId } = get()
    if (query.length >= 2) {
      get().setQuery(query, folderId ?? activeFolderId)
    }
  },

  navigateToResult: (result, onNavigate) => {
    onNavigate(result.sessionId)
    if (result.messageId) {
      set({ highlightedMessageId: result.messageId })
    }
  },
}))
