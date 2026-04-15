import { useState, useRef } from 'react'
import { useSessionStore } from '../../../stores/sessionStore'
import { useToastStore } from '../../../stores/toastStore'
import { useConfirmDialog } from '../../../stores/confirmDialogStore'
import { API_BASE } from '../../../config'
import { buildSessionMarkdown, saveMarkdownFile } from '../../../utils/exportSession'

export function DataSection() {
  const { sessions } = useSessionStore()
  const { success, error } = useToastStore()
  const { confirm } = useConfirmDialog()
  const [exporting, setExporting] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [importing, setImporting] = useState(false)
  const importFileRef = useRef<HTMLInputElement>(null)

  const handleExportAll = async () => {
    setExporting(true)
    try {
      const parts: string[] = []
      for (const session of sessions) {
        parts.push(await buildSessionMarkdown(session.id, session.title))
      }
      const content = parts.join('')
      const defaultFilename = `sessions-export-${new Date().toISOString().slice(0, 10)}.md`
      await saveMarkdownFile(content, defaultFilename)
    } finally {
      setExporting(false)
    }
  }

  const handleFullBackup = async () => {
    setBackingUp(true)
    try {
      const [exportData, memoriesData, skillsData, workflowsData] = await Promise.all([
        fetch(`${API_BASE}/data/export`).then((r) => r.json()),
        fetch(`${API_BASE}/memories?limit=1000`).then((r) => r.json()),
        fetch(`${API_BASE}/skills`).then((r) => r.json()),
        fetch(`${API_BASE}/workflows?limit=100`).then((r) => r.json()),
      ])
      const backup = {
        exportedAt: Date.now(),
        sessions: exportData.sessions ?? [],
        messages: exportData.messages ?? [],
        memories: memoriesData.items ?? [],
        skills: skillsData.items ?? skillsData ?? [],
        workflows: workflowsData.items ?? [],
      }
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `howork-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setBackingUp(false)
    }
  }

  const handleImportBackup = async (file: File) => {
    setImporting(true)
    try {
      const text = await file.text()
      const backup = JSON.parse(text)
      await fetch(`${API_BASE}/data/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessions: backup.sessions, messages: backup.messages }),
      })
      if (backup.memories?.length) {
        for (const m of backup.memories) {
          await fetch(`${API_BASE}/memories`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content: m.content, category: m.category }),
          }).catch(() => {})
        }
      }
      success('导入完成，请刷新应用')
    } catch {
      error('导入失败，请检查文件格式')
    } finally {
      setImporting(false)
      if (importFileRef.current) importFileRef.current.value = ''
    }
  }

  const handleClearAll = async () => {
    const confirmed = await confirm({
      title: '删除所有会话',
      message: `确定要删除所有 ${sessions.length} 个会话吗？此操作不可撤销。`,
      variant: 'danger',
      confirmLabel: '删除全部',
      cancelLabel: '取消',
    })
    if (!confirmed) return
    setClearing(true)
    try {
      await Promise.all(
        sessions.map((s) => fetch(`${API_BASE}/sessions/${s.id}`, { method: 'DELETE' }))
      )
      window.location.reload()
    } finally {
      setClearing(false)
    }
  }

  return (
    <div className="p-8 space-y-8">
      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">数据管理</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">导出或清除本地数据</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-700/60">
          <p className="text-2xl font-bold text-slate-800 dark:text-slate-100">{sessions.length}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">个会话</p>
        </div>
      </div>

      {/* Full backup */}
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">全量备份</p>
          <p className="text-xs text-slate-400 mt-0.5">导出所有会话、记忆、技能和工作流为 JSON 文件</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button
            onClick={handleFullBackup}
            disabled={backingUp}
            className="btn-primary h-10 px-5 text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            {backingUp ? '备份中…' : '全量备份'}
          </button>
          <button
            onClick={() => importFileRef.current?.click()}
            disabled={importing}
            className="btn-secondary h-10 px-5 text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l4-4m0 0l4 4m-4-4v12" />
            </svg>
            {importing ? '导入中…' : '导入备份'}
          </button>
          <input
            ref={importFileRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImportBackup(f) }}
          />
        </div>
      </div>

      <div className="border-t border-slate-200/60 dark:border-slate-700/60" />

      {/* Export sessions as Markdown */}
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">导出会话</p>
          <p className="text-xs text-slate-400 mt-0.5">将所有会话导出为 Markdown 文件</p>
        </div>
        <button
          onClick={handleExportAll}
          disabled={exporting || sessions.length === 0}
          className="btn-secondary h-10 px-5 text-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {exporting ? '导出中…' : '导出所有会话'}
        </button>
      </div>

      <div className="border-t border-slate-200/60 dark:border-slate-700/60" />

      {/* Danger zone */}
      <div className="space-y-3">
        <div>
          <p className="text-sm font-medium text-red-600 dark:text-red-400">危险区域</p>
          <p className="text-xs text-slate-400 mt-0.5">以下操作不可撤销，请谨慎操作</p>
        </div>
        <button
          onClick={handleClearAll}
          disabled={clearing || sessions.length === 0}
          className="h-10 px-5 text-sm text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/50 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {clearing ? '删除中…' : '删除所有会话'}
        </button>
      </div>
    </div>
  )
}
