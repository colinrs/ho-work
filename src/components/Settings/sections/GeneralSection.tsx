import { useEffect, useRef, useState } from 'react'
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { API_BASE } from '../../../config'
import { useUIStore } from '../../../stores/uiStore'

type HotkeyStatus = 'idle' | 'registered' | 'conflict' | 'disabled'

function formatKeys(e: KeyboardEvent): string | null {
  const keys: string[] = []
  if (e.metaKey || e.ctrlKey) keys.push('CmdOrCtrl')
  if (e.shiftKey) keys.push('Shift')
  if (e.altKey) keys.push('Alt')
  const ignored = ['Meta', 'Control', 'Shift', 'Alt']
  if (!ignored.includes(e.key)) {
    keys.push(e.key.length === 1 ? e.key.toUpperCase() : e.key)
  }
  return keys.length > 1 ? keys.join('+') : null
}

export function GeneralSection() {
  const { theme, setTheme } = useUIStore()
  const [hotkey, setHotkey] = useState('')
  const [recording, setRecording] = useState(false)
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus>('idle')
  const [saving, setSaving] = useState(false)
  const recordingRef = useRef(false)

  const [debugLogging, setDebugLogging] = useState(false)
  const [minimizeToTray, setMinimizeToTray] = useState(false)

  useEffect(() => {
    fetch(`${API_BASE}/settings/global_hotkey`)
      .then((r) => r.json())
      .then(({ value }) => {
        if (!value || value === '-disabled') {
          setHotkey('')
          setHotkeyStatus('disabled')
        } else {
          setHotkey(value)
          setHotkeyStatus('registered')
        }
      })
      .catch(() => {})

    fetch(`${API_BASE}/settings/debug_logging`).then((r) => r.json()).then(({ value }) => setDebugLogging(value === 'true')).catch(() => {})

    fetch(`${API_BASE}/settings/minimize_to_tray`).then((r) => r.json()).catch(() => ({ value: 'false' })).then(({ value }) => setMinimizeToTray(value === 'true'))
  }, [])

  useEffect(() => {
    if (!recording) return
    recordingRef.current = true

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!recordingRef.current) return
      e.preventDefault()
      const combo = formatKeys(e)
      if (combo) {
        setHotkey(combo)
        setHotkeyStatus('idle')
        setRecording(false)
        recordingRef.current = false
      }
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRecording(false)
        recordingRef.current = false
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      recordingRef.current = false
    }
  }, [recording])

  const save = async () => {
    if (!hotkey) return
    setSaving(true)
    try {
      await unregisterAll()
      await register(hotkey, async () => {
        const win = getCurrentWindow()
        await win.show()
        await win.setFocus()
        window.dispatchEvent(new CustomEvent('focus-input'))
      })
      await fetch(`${API_BASE}/settings/global_hotkey`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: hotkey }),
      })
      setHotkeyStatus('registered')
    } catch {
      setHotkeyStatus('conflict')
      await fetch(`${API_BASE}/settings/global_hotkey`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: '-disabled' }),
      }).catch(() => {})
    } finally {
      setSaving(false)
    }
  }

  const disable = async () => {
    await unregisterAll().catch(() => {})
    await fetch(`${API_BASE}/settings/global_hotkey`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: '-disabled' }),
    })
    setHotkey('')
    setHotkeyStatus('disabled')
  }

  const toggleDebugLogging = async (val: boolean) => {
    setDebugLogging(val)
    await fetch(`${API_BASE}/settings/debug_logging`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: String(val) }),
    })
  }

  const statusBadge = () => {
    if (hotkeyStatus === 'registered') return <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">✓ 已注册</span>
    if (hotkeyStatus === 'conflict') return <span className="text-xs font-medium text-red-500 dark:text-red-400">✗ 冲突，注册失败</span>
    if (hotkeyStatus === 'disabled') return <span className="text-xs font-medium text-slate-400 dark:text-slate-500">已禁用</span>
    return <span className="text-xs font-medium text-slate-400 dark:text-slate-500">未保存</span>
  }

  return (
    <div className="p-8 space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">通用</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">快捷键与托盘设置</p>
      </div>

      {/* Hotkey */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">全局唤起热键</p>
            <p className="text-xs text-slate-400 mt-0.5">在任意应用中呼出主窗口</p>
          </div>
          {statusBadge()}
        </div>

        <div
          className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-all duration-150 ${
            recording
              ? 'border-primary-400 bg-primary-50/50 dark:bg-primary-900/20'
              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
          }`}
        >
          <kbd className="flex-1 font-mono text-sm text-slate-700 dark:text-slate-200 bg-transparent outline-none min-h-[24px]">
            {recording ? (
              <span className="text-primary-500 dark:text-primary-400 animate-pulse">请按下快捷键组合...</span>
            ) : hotkey || <span className="text-slate-400">未设置</span>}
          </kbd>
          <button
            onClick={() => setRecording((v) => !v)}
            className={`text-xs px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
              recording
                ? 'border-primary-400 text-primary-600 dark:text-primary-400 bg-primary-100 dark:bg-primary-900/30'
                : 'border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:border-slate-300'
            }`}
          >
            {recording ? '取消' : '重新录制'}
          </button>
        </div>

        <div className="flex gap-3">
          <button
            onClick={save}
            disabled={saving || !hotkey || recording}
            className="btn-primary h-10 px-6 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? '保存中...' : '保存'}
          </button>
          <button
            onClick={disable}
            disabled={hotkeyStatus === 'disabled'}
            className="h-10 px-4 text-sm border-[1.5px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 rounded-[10px] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            禁用热键
          </button>
        </div>
      </div>

      <div className="border-t border-slate-200/60 dark:border-slate-700/60" />

      {/* Debug logging */}
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">调试日志</p>
          <p className="text-xs text-slate-400 mt-0.5">开启后在服务端控制台打印 LLM 请求/响应、工具调用及结果的详细日志</p>
        </div>
        <label className="flex items-center gap-3 cursor-pointer">
          <div
            onClick={() => toggleDebugLogging(!debugLogging)}
            className={`relative w-12 h-6 rounded-full transition-all duration-200 cursor-pointer ${
              debugLogging ? 'bg-primary-400' : 'bg-slate-200 dark:bg-slate-700'
            }`}
          >
            <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${debugLogging ? 'translate-x-7' : 'translate-x-1'}`} />
          </div>
          <span className="text-sm text-slate-600 dark:text-slate-400">
            {debugLogging ? '已开启' : '已关闭'}
          </span>
        </label>
      </div>

      <div className="border-t border-slate-200/60 dark:border-slate-700/60" />

      {/* Tray */}
      <div className="space-y-3">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">系统托盘</p>
        <label className="flex items-center gap-3 cursor-pointer">
          <div
            onClick={async () => {
              const next = !minimizeToTray
              setMinimizeToTray(next)
              await fetch(`${API_BASE}/settings/minimize_to_tray`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ value: String(next) }),
              })
            }}
            className={`relative w-12 h-6 rounded-full transition-all duration-200 cursor-pointer ${
              minimizeToTray ? 'bg-primary-400' : 'bg-slate-200 dark:bg-slate-700'
            }`}
          >
            <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${minimizeToTray ? 'translate-x-7' : 'translate-x-1'}`} />
          </div>
          <span className="text-sm text-slate-600 dark:text-slate-400">关闭窗口时最小化到托盘</span>
        </label>
      </div>

      <div className="border-t border-slate-200/60 dark:border-slate-700/60" />

      {/* Appearance */}
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">外观主题</p>
          <p className="text-xs text-slate-400 mt-0.5">选择界面显示风格</p>
        </div>
        <div className="grid grid-cols-3 gap-4">
          {([
            {
              id: 'light', name: '浅色', description: '明亮清爽的界面',
              icon: <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707M17.657 17.657l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" /></svg>,
            },
            {
              id: 'dark', name: '深色', description: '护眼深色模式',
              icon: <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" /></svg>,
            },
            {
              id: 'system', name: '跟随系统', description: '自动适应系统设置',
              icon: <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>,
            },
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setTheme(t.id)}
              className={`relative p-4 rounded-xl border-2 transition-all duration-200 text-left cursor-pointer ${
                theme === t.id
                  ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20'
                  : 'border-slate-200 dark:border-slate-700 hover:border-primary-300 bg-white dark:bg-slate-800'
              }`}
            >
              {theme === t.id && (
                <div className="absolute top-2 right-2 w-5 h-5 bg-primary-400 rounded-full flex items-center justify-center">
                  <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
              )}
              <div className={`mb-2 ${theme === t.id ? 'text-primary-500' : 'text-slate-400 dark:text-slate-500'}`}>
                {t.icon}
              </div>
              <div className="font-medium text-slate-700 dark:text-slate-200">{t.name}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t.description}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
