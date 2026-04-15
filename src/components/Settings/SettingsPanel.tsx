import { useEffect, useRef, useState } from 'react'
import { register, unregisterAll } from '@tauri-apps/plugin-global-shortcut'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useUIStore } from '../../stores/uiStore'

import { API_BASE } from '../../config'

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

export function SettingsPanel() {
  const { closeSettingsModal } = useUIStore()

  const [hotkey, setHotkey] = useState('')
  const [recording, setRecording] = useState(false)
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus>('idle')
  const [saving, setSaving] = useState(false)
  const recordingRef = useRef(false)

  // Tray setting
  const [minimizeToTray, setMinimizeToTray] = useState(false)

  // Notification email setting
  const [notifyEmail, setNotifyEmail] = useState('')
  const [smtpHost, setSmtpHost] = useState('')
  const [smtpPort, setSmtpPort] = useState('587')
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpPass, setSmtpPass] = useState('')
  const [savingNotify, setSavingNotify] = useState(false)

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

    // Load tray + notification settings in parallel
    Promise.all([
      fetch(`${API_BASE}/settings/minimize_to_tray`).then((r) => r.json()).catch(() => ({ value: 'false' })),
      fetch(`${API_BASE}/settings/notification_email`).then((r) => r.json()).catch(() => ({ value: '' })),
      fetch(`${API_BASE}/settings/smtp_host`).then((r) => r.json()).catch(() => ({ value: '' })),
      fetch(`${API_BASE}/settings/smtp_port`).then((r) => r.json()).catch(() => ({ value: '587' })),
      fetch(`${API_BASE}/settings/smtp_user`).then((r) => r.json()).catch(() => ({ value: '' })),
      fetch(`${API_BASE}/settings/smtp_pass`).then((r) => r.json()).catch(() => ({ value: '' })),
    ]).then(([tray, email, host, port, user, pass]) => {
      setMinimizeToTray(tray.value === 'true')
      setNotifyEmail(email.value ?? '')
      setSmtpHost(host.value ?? '')
      setSmtpPort(port.value ?? '587')
      setSmtpUser(user.value ?? '')
      setSmtpPass(pass.value ?? '')
    })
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
      // Allow Escape to cancel recording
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

  const saveTrayAndNotify = async () => {
    setSavingNotify(true)
    try {
      await Promise.all([
        fetch(`${API_BASE}/settings/minimize_to_tray`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: String(minimizeToTray) }) }),
        fetch(`${API_BASE}/settings/notification_email`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: notifyEmail }) }),
        fetch(`${API_BASE}/settings/smtp_host`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: smtpHost }) }),
        fetch(`${API_BASE}/settings/smtp_port`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: smtpPort }) }),
        fetch(`${API_BASE}/settings/smtp_user`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: smtpUser }) }),
        fetch(`${API_BASE}/settings/smtp_pass`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value: smtpPass }) }),
      ])
    } finally {
      setSavingNotify(false)
    }
  }

  const statusBadge = () => {
    if (hotkeyStatus === 'registered') {
      return <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">✓ 已注册</span>
    }
    if (hotkeyStatus === 'conflict') {
      return <span className="text-xs font-medium text-red-500 dark:text-red-400">✗ 冲突，注册失败</span>
    }
    if (hotkeyStatus === 'disabled') {
      return <span className="text-xs font-medium text-slate-400 dark:text-slate-500">已禁用</span>
    }
    return <span className="text-xs font-medium text-slate-400 dark:text-slate-500">未保存</span>
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="glass-light rounded-[20px] shadow-2xl w-[480px] max-h-[620px] flex flex-col border border-slate-200/60 dark:border-slate-700/60">
        {/* Header */}
        <div className="flex items-center justify-between px-8 pt-7 pb-5 border-b border-slate-200/60 dark:border-slate-800/60">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">应用设置</h2>
          <button
            onClick={closeSettingsModal}
            className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-red-500 dark:hover:text-red-400 transition-colors duration-150 cursor-pointer"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-8 py-6 space-y-6">
          {/* 全局热键区块 */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <p className="text-[15px] font-medium text-slate-800 dark:text-slate-200">全局唤起热键</p>
                <p className="text-[13px] text-slate-400 mt-0.5">在任意应用中呼出主窗口</p>
              </div>
              {statusBadge()}
            </div>

            {/* 热键输入 */}
            <div
              className={`flex items-center gap-3 px-4 py-3 rounded-xl border transition-all duration-150 ${
                recording
                  ? 'border-blue-400 bg-blue-50/50 dark:bg-blue-900/20'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60'
              }`}
            >
              <kbd className="flex-1 font-mono text-sm text-slate-700 dark:text-slate-200 bg-transparent outline-none min-h-[24px]">
                {recording ? (
                  <span className="text-blue-500 dark:text-blue-400 animate-pulse">请按下快捷键组合...</span>
                ) : (
                  hotkey || <span className="text-slate-400">未设置</span>
                )}
              </kbd>
              <button
                onClick={() => setRecording((v) => !v)}
                className={`text-xs px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                  recording
                    ? 'border-blue-400 text-blue-600 dark:text-blue-400 bg-blue-100 dark:bg-blue-900/30'
                    : 'border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-500'
                }`}
              >
                {recording ? '取消' : '重新录制'}
              </button>
            </div>

            {recording && (
              <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
                按 Esc 取消录制 · 需包含 ⌘/Ctrl 等修饰键
              </p>
            )}

            {/* 操作按钮 */}
            <div className="flex gap-3 mt-4">
              <button
                onClick={save}
                disabled={saving || !hotkey || recording}
                className="w-[120px] h-10 text-sm bg-[#2563eb] text-white rounded-[10px] hover:bg-[#1e53c9] disabled:opacity-50 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed font-medium"
              >
                {saving ? '保存中...' : '保存'}
              </button>
              <button
                onClick={disable}
                disabled={hotkeyStatus === 'disabled'}
                className="h-10 px-4 text-sm border-[1.5px] border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 rounded-[10px] hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors duration-150 cursor-pointer"
              >
                禁用热键
              </button>
            </div>
          </div>

          {/* 托盘设置 */}
          <div>
            <p className="text-[15px] font-medium text-slate-800 dark:text-slate-200 mb-3">系统托盘</p>
            <label className="flex items-center gap-3 cursor-pointer">
              <div
                onClick={() => setMinimizeToTray((v) => !v)}
                className={`relative w-12 h-6 rounded-full transition-all duration-200 cursor-pointer ${
                  minimizeToTray ? 'bg-primary-400' : 'bg-slate-200 dark:bg-slate-700'
                }`}
              >
                <span className={`absolute top-1 w-4 h-4 rounded-full bg-white shadow transition-all ${minimizeToTray ? 'translate-x-7' : 'translate-x-1'}`} />
              </div>
              <span className="text-sm text-slate-600 dark:text-slate-400">关闭窗口时最小化到托盘</span>
            </label>
          </div>

          {/* 通知设置 */}
          <div>
            <p className="text-[15px] font-medium text-slate-800 dark:text-slate-200 mb-3">工作流邮件通知（可选）</p>
            <div className="space-y-2">
              <input
                value={notifyEmail}
                onChange={(e) => setNotifyEmail(e.target.value)}
                placeholder="接收通知的邮箱"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
              />
              <div className="flex gap-2">
                <input
                  value={smtpHost}
                  onChange={(e) => setSmtpHost(e.target.value)}
                  placeholder="SMTP 服务器"
                  className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
                />
                <input
                  value={smtpPort}
                  onChange={(e) => setSmtpPort(e.target.value)}
                  placeholder="端口"
                  className="w-20 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
                />
              </div>
              <input
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="SMTP 用户名"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
              />
              <input
                type="password"
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder="SMTP 密码"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
              />
            </div>
            <button
              onClick={saveTrayAndNotify}
              disabled={savingNotify}
              className="mt-3 w-full h-9 text-sm bg-primary-400 hover:bg-primary-500 text-white rounded-[10px] disabled:opacity-50 transition-colors font-medium"
            >
              {savingNotify ? '保存中…' : '保存托盘与通知设置'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
