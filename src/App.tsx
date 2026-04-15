import { useEffect, useRef, useState } from 'react'
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { LeftSidebar } from './components/Layout/LeftSidebar'
import { ChatWindow } from './components/Chat/ChatWindow'
import { SettingsPage } from './components/Settings/SettingsPage'
import { ArtifactSidebar } from './components/Artifacts/ArtifactSidebar'
import { ToastContainer } from './components/Notification/ToastContainer'
import { ConfirmDialog } from './components/Notification/ConfirmDialog'
import { useSessionStore, FloatPayload } from './stores/sessionStore'
import { useExecutionStore } from './stores/executionStore'
import { useConfigStore } from './stores/configStore'
import { useUIStore } from './stores/uiStore'
import { useWorkflowNotifications } from './hooks/useWorkflowNotifications'
import { useArtifactTracker } from './hooks/useArtifactTracker'

import { API_BASE } from './config'

export default function App() {
  const { loadSessions, createSessionFromFloat } = useSessionStore()
  const { loadConfigs } = useConfigStore()
  const {
    loadTheme, currentView, artifactSidebarOpen,
  } = useUIStore()

  const [abortToast, setAbortToast] = useState(false)
  const abortToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [conflictToast, setConflictToast] = useState<string | null>(null)
  const conflictToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Subscribe to workflow completion notifications
  useWorkflowNotifications()

  // Track write_file executions → populate artifact sidebar
  useArtifactTracker()

  const showConflictToast = (msg: string) => {
    if (conflictToastTimer.current) clearTimeout(conflictToastTimer.current)
    setConflictToast(msg)
    conflictToastTimer.current = setTimeout(() => setConflictToast(null), 4000)
  }

  useEffect(() => {
    loadTheme()
    loadConfigs()
    loadSessions()
    registerHotkey(showConflictToast)
    registerEmergencyHotkey(setAbortToast, abortToastTimer)
    return () => { unregisterAll().catch(() => {}) }
  }, [])

  // Listen for FloatWindow "open in main" events
  useEffect(() => {
    const unlisten = listen<FloatPayload>('float:open-in-main', async (event) => {
      await createSessionFromFloat(event.payload)
      const win = getCurrentWindow()
      await win.show()
      await win.setFocus()
    })
    return () => { unlisten.then((fn) => fn()) }
  }, [createSessionFromFloat])

  // Listen for hotkey conflict notifications from Rust
  useEffect(() => {
    const unlisten = listen('hotkey-conflict', () => {
      showConflictToast('快捷键注册失败，已自动禁用')
    })
    return () => { unlisten.then((fn) => fn()) }
  }, [])

  // Tray: intercept window close, check setting
  useEffect(() => {
    const unlisten = listen('window-close-requested', async () => {
      try {
        const res = await fetch(`${API_BASE}/settings/minimize_to_tray`)
        const { value } = await res.json()
        const win = getCurrentWindow()
        if (value === 'true') {
          await win.hide()
        } else {
          await win.destroy()
        }
      } catch {
        const win = getCurrentWindow()
        await win.destroy()
      }
    })
    return () => { unlisten.then((fn) => fn()) }
  }, [])

  return (
    <div className="flex h-screen overflow-hidden bg-surface-50 dark:bg-dark-bg">
      {/* Left sidebar — always visible */}
      <LeftSidebar />

      {/* Main area */}
      {currentView === 'chat' ? (
        <>
          <main className="flex-1 overflow-hidden">
            <ChatWindow />
          </main>
          {artifactSidebarOpen && <ArtifactSidebar />}
        </>
      ) : (
        <SettingsPage />
      )}

      {/* Emergency abort toast */}
      {abortToast && (
        <div role="alert" aria-live="assertive" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 bg-red-600 text-white rounded-lg shadow-lg text-sm font-medium">
          所有操作已中止
        </div>
      )}

      {/* Hotkey conflict toast — offset above the abort toast to avoid overlap */}
      {conflictToast && (
        <div role="alert" aria-live="polite" className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2.5 bg-amber-500 text-white rounded-lg shadow-lg text-sm font-medium">
          {conflictToast}
        </div>
      )}

      <ToastContainer />
      <ConfirmDialog />
    </div>
  )
}

async function registerHotkey(onConflict: (msg: string) => void) {
  try {
    const res = await fetch(`${API_BASE}/settings/global_hotkey`)
    const { value } = await res.json()
    if (!value || value === '-disabled') return

    await register(value, async () => {
      const win = getCurrentWindow()
      await win.show()
      await win.setFocus()
      window.dispatchEvent(new CustomEvent('focus-input'))
    })
  } catch (err) {
    console.warn('[hotkey] registration failed:', err)
    onConflict('快捷键注册失败，已自动禁用')
    fetch(`${API_BASE}/settings/global_hotkey`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: '-disabled' }),
    }).catch(() => {})
  }
}

async function registerEmergencyHotkey(
  setAbortToast: (v: boolean) => void,
  timerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>,
) {
  try {
    await register('CmdOrCtrl+Shift+Escape', () => {
      const sessionId = useSessionStore.getState().activeSessionId
      if (sessionId) {
        useSessionStore.getState().stopStreaming()
        useExecutionStore.getState().abortAll(sessionId)
      }

      // Cancel all running workflows
      fetch(`${API_BASE}/workflows/cancel-all`, { method: 'POST' }).catch(() => {})

      // Show toast
      if (timerRef.current) clearTimeout(timerRef.current)
      setAbortToast(true)
      timerRef.current = setTimeout(() => setAbortToast(false), 3000)
    })
  } catch (err) {
    console.warn('[emergency-hotkey] registration failed:', err)
  }
}
