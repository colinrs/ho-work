import { create } from 'zustand'
import { open } from '@tauri-apps/plugin-dialog'
import { SandboxPermissions } from '../types'

import { API_BASE } from '../config'

interface SandboxStore {
  filePermissions: string[]
  domainPermissions: string[]
  appPermissions: string[]
  searchProvider: string
  searchApiKey: string

  loadPermissions: () => Promise<void>
  addFolder: () => Promise<void>
  removeFolder: (path: string) => Promise<void>
  addDomain: (domain: string) => Promise<void>
  removeDomain: (domain: string) => Promise<void>
  setSearchProvider: (provider: string) => Promise<void>
  setSearchApiKey: (key: string) => Promise<void>
}

export const useSandboxStore = create<SandboxStore>((set, get) => ({
  filePermissions: [],
  domainPermissions: [],
  appPermissions: [],
  searchProvider: 'tavily',
  searchApiKey: '',

  loadPermissions: async () => {
    const data: SandboxPermissions = await fetch(
      `${API_BASE}/sandbox/permissions`
    ).then((r) => r.json())
    set({
      filePermissions: data.filePermissions,
      domainPermissions: data.domainPermissions,
      appPermissions: data.appPermissions,
    })

    // Load search settings
    try {
      const providerRes = await fetch(`${API_BASE}/settings/search_provider`).then((r) => r.json())
      const keyRes = await fetch(`${API_BASE}/settings/search_api_key`).then((r) => r.json())
      set({
        searchProvider: providerRes.value || 'tavily',
        searchApiKey: keyRes.value || '',
      })
    } catch { /* use defaults */ }
  },

  addFolder: async () => {
    try {
      const selected = await open({ directory: true, multiple: false })
      if (!selected) return

      const { filePermissions } = get()
      if (filePermissions.includes(selected)) return

      const updated = [...filePermissions, selected]
      await fetch(`${API_BASE}/sandbox/file-permissions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: updated }),
      })
      set({ filePermissions: updated })
    } catch (e) {
      console.error('[sandbox] 添加文件夹失败:', e)
    }
  },

  removeFolder: async (path: string) => {
    const updated = get().filePermissions.filter((p) => p !== path)
    await fetch(`${API_BASE}/sandbox/file-permissions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: updated }),
    })
    set({ filePermissions: updated })
  },

  addDomain: async (domain: string) => {
    const { domainPermissions } = get()
    if (domainPermissions.includes(domain)) return

    const updated = [...domainPermissions, domain]
    await fetch(`${API_BASE}/sandbox/domain-permissions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domains: updated }),
    })
    set({ domainPermissions: updated })
  },

  removeDomain: async (domain: string) => {
    const updated = get().domainPermissions.filter((d) => d !== domain)
    await fetch(`${API_BASE}/sandbox/domain-permissions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domains: updated }),
    })
    set({ domainPermissions: updated })
  },

  setSearchProvider: async (provider: string) => {
    await fetch(`${API_BASE}/settings/search_provider`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: provider }),
    })
    set({ searchProvider: provider })
  },

  setSearchApiKey: async (key: string) => {
    await fetch(`${API_BASE}/settings/search_api_key`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: key }),
    })
    set({ searchApiKey: key })
  },
}))
