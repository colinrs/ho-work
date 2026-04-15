import { create } from 'zustand'

import { API_BASE } from '../config'

type Theme = 'light' | 'dark' | 'system'

interface UIStore {
  theme: Theme
  // New view state
  currentView: 'chat' | 'settings'
  settingsSection: string
  artifactSidebarOpen: boolean
  // Legacy modal state (kept for backward compat, unused in new layout)
  configModalOpen: boolean
  knowledgeModalOpen: boolean
  settingsModalOpen: boolean
  workflowPanelOpen: boolean
  memoryPanelOpen: boolean
  triggerPanelOpen: boolean
  sidebarCollapsed: boolean
  loadTheme: () => Promise<void>
  setTheme: (theme: Theme) => Promise<void>
  // New actions
  openSettings: (section?: string) => void
  closeSettings: () => void
  setArtifactSidebarOpen: (open: boolean) => void
  // Legacy actions (no-ops kept for backward compat)
  openConfigModal: () => void
  closeConfigModal: () => void
  openKnowledgeModal: () => void
  closeKnowledgeModal: () => void
  openSettingsModal: () => void
  closeSettingsModal: () => void
  openWorkflowPanel: () => void
  closeWorkflowPanel: () => void
  openMemoryPanel: () => void
  closeMemoryPanel: () => void
  openTriggerPanel: () => void
  closeTriggerPanel: () => void
  toggleSidebar: () => void
  setSidebarCollapsed: (collapsed: boolean) => void
}

function applyTheme(theme: Theme) {
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', isDark)
}

export const useUIStore = create<UIStore>((set) => ({
  theme: 'system',
  currentView: 'chat',
  settingsSection: 'general',
  artifactSidebarOpen: false,
  configModalOpen: false,
  knowledgeModalOpen: false,
  settingsModalOpen: false,
  workflowPanelOpen: false,
  memoryPanelOpen: false,
  triggerPanelOpen: false,
  sidebarCollapsed: false,

  loadTheme: async () => {
    try {
      const { value } = await fetch(`${API_BASE}/settings/theme`).then((r) => r.json())
      const theme = (value as Theme) ?? 'system'
      set({ theme })
      applyTheme(theme)
    } catch {
      applyTheme('system')
    }
  },

  setTheme: async (theme) => {
    set({ theme })
    applyTheme(theme)
    await fetch(`${API_BASE}/settings/theme`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: theme }),
    })
  },

  openSettings: (section = 'general') => set({ currentView: 'settings', settingsSection: section }),
  closeSettings: () => set({ currentView: 'chat' }),
  setArtifactSidebarOpen: (open) => set({ artifactSidebarOpen: open }),

  // Legacy no-ops
  openConfigModal: () => set({ currentView: 'settings', settingsSection: 'model' }),
  closeConfigModal: () => {},
  openKnowledgeModal: () => set({ currentView: 'settings', settingsSection: 'knowledge' }),
  closeKnowledgeModal: () => {},
  openSettingsModal: () => set({ currentView: 'settings', settingsSection: 'general' }),
  closeSettingsModal: () => {},
  openWorkflowPanel: () => set({ currentView: 'settings', settingsSection: 'workflow' }),
  closeWorkflowPanel: () => {},
  openMemoryPanel: () => set({ currentView: 'settings', settingsSection: 'memory' }),
  closeMemoryPanel: () => {},
  openTriggerPanel: () => set({ currentView: 'settings', settingsSection: 'trigger' }),
  closeTriggerPanel: () => {},
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
}))
