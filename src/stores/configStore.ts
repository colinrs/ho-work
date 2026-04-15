import { create } from 'zustand'
import { ModelConfig, TestResult } from '../types'

import { API_BASE } from '../config'

interface ConfigStore {
  configs: ModelConfig[]
  loadConfigs: () => Promise<void>
  saveConfig: (data: Omit<ModelConfig, 'id' | 'createdAt' | 'updatedAt'>) => Promise<ModelConfig>
  updateConfig: (id: string, updates: Partial<ModelConfig>) => Promise<void>
  deleteConfig: (id: string) => Promise<{ success: boolean; error?: string }>
  testConnection: (config: ModelConfig) => Promise<TestResult>
  getDefaultConfig: () => ModelConfig | null
  getConfigById: (id: string | null) => ModelConfig | null
}

export const useConfigStore = create<ConfigStore>((set, get) => ({
  configs: [],

  loadConfigs: async () => {
    const configs: ModelConfig[] = await fetch(`${API_BASE}/configs`).then((r) => r.json())
    set({ configs })
  },

  saveConfig: async (data) => {
    const config: ModelConfig = await fetch(`${API_BASE}/configs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then((r) => r.json())
    set((s) => ({ configs: [...s.configs, config] }))
    return config
  },

  updateConfig: async (id, updates) => {
    await fetch(`${API_BASE}/configs/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    })
    set((s) => ({
      configs: s.configs.map((c) => (c.id === id ? { ...c, ...updates } : c)),
    }))
  },

  deleteConfig: async (id) => {
    try {
      await fetch(`${API_BASE}/configs/${id}`, { method: 'DELETE' })
      set((s) => ({ configs: s.configs.filter((c) => c.id !== id) }))
      return { success: true }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  },

  testConnection: async (config) => {
    return fetch(`${API_BASE}/configs/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    }).then((r) => r.json()) as Promise<TestResult>
  },

  getDefaultConfig: () => {
    const { configs } = get()
    return configs.find((c) => c.isDefault) ?? configs[0] ?? null
  },

  getConfigById: (id) => {
    if (!id) return get().getDefaultConfig()
    return get().configs.find((c) => c.id === id) ?? null
  },
}))
