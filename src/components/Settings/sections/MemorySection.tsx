import { useEffect, useState, useCallback } from 'react'
import { API_BASE } from '../../../config'
import { useConfirmDialog } from '../../../stores/confirmDialogStore'
import type { Memory, MemoryCategory, MemoryStats } from '../../../types'

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '偏好',
  fact: '事实',
  habit: '习惯',
  task_pattern: '任务模式',
}

const CATEGORY_COLORS: Record<MemoryCategory, string> = {
  preference: 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300',
  fact: 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300',
  habit: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300',
  task_pattern: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
}

export function MemorySection() {
  const [memories, setMemories] = useState<Memory[]>([])
  const [stats, setStats] = useState<MemoryStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | 'all'>('all')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [purging, setPurging] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [memRes, statsRes] = await Promise.all([
        fetch(`${API_BASE}/memories?limit=200`).then((r) => r.json()),
        fetch(`${API_BASE}/memories/stats`).then((r) => r.json()),
      ])
      setMemories(memRes.items ?? [])
      setStats(statsRes)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const handleDelete = async (id: string) => {
    setDeleting(id)
    await fetch(`${API_BASE}/memories/${id}`, { method: 'DELETE' })
    setMemories((prev) => prev.filter((m) => m.id !== id))
    setDeleting(null)
  }

  const { confirm } = useConfirmDialog()

  const handlePurge = async () => {
    const confirmed = await confirm({
      title: '清空记忆',
      message: '确定要清空所有记忆吗？此操作不可撤销。',
      variant: 'danger',
      confirmLabel: '清空',
      cancelLabel: '取消',
    })
    if (!confirmed) return
    setPurging(true)
    await fetch(`${API_BASE}/memories/purge`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })
    await load()
    setPurging(false)
  }

  const filtered = categoryFilter === 'all' ? memories : memories.filter((m) => m.category === categoryFilter)

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-8 pt-8 pb-4 shrink-0">
        <div>
          <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">长期记忆</h3>
          {stats && <p className="text-xs text-slate-400 mt-0.5">{stats.total}/{stats.maxItems} 条记忆</p>}
        </div>
        <button
          onClick={handlePurge}
          disabled={purging || memories.length === 0}
          className="text-xs px-3 py-1.5 text-red-500 border border-red-200 dark:border-red-900/50 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-40 transition-colors"
        >
          {purging ? '清空中…' : '清空全部'}
        </button>
      </div>

      {/* Filter */}
      {stats && (
        <div className="flex gap-2 px-8 pb-3 shrink-0 overflow-x-auto">
          <button
            onClick={() => setCategoryFilter('all')}
            className={`shrink-0 px-3 py-1 text-xs rounded-full transition-colors ${
              categoryFilter === 'all'
                ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-800'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            全部 {stats.total}
          </button>
          {(Object.keys(CATEGORY_LABELS) as MemoryCategory[]).map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`shrink-0 px-3 py-1 text-xs rounded-full transition-colors ${
                categoryFilter === cat
                  ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              {CATEGORY_LABELS[cat]} {stats.byCategory[cat] ?? 0}
            </button>
          ))}
        </div>
      )}

      {/* List */}
      <div className="flex-1 overflow-y-auto px-8 pb-6 space-y-2">
        {loading ? (
          <div className="py-10 text-center text-xs text-slate-400">加载中…</div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400 dark:text-slate-500">暂无记忆内容</div>
        ) : (
          filtered.map((mem) => (
            <div key={mem.id} className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 group">
              <div className="flex-1 min-w-0">
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">{mem.content}</p>
                <div className="flex items-center gap-2 mt-1.5">
                  <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${CATEGORY_COLORS[mem.category]}`}>
                    {CATEGORY_LABELS[mem.category]}
                  </span>
                  <span className="text-[10px] text-slate-400">{formatDate(mem.createdAt)}</span>
                  {mem.lastAccessedAt && (
                    <span className="text-[10px] text-slate-300 dark:text-slate-600">最近访问 {formatDate(mem.lastAccessedAt)}</span>
                  )}
                </div>
              </div>
              <button
                onClick={() => handleDelete(mem.id)}
                disabled={deleting === mem.id}
                className="shrink-0 p-1 text-slate-300 dark:text-slate-600 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all"
                title="删除"
              >
                {deleting === mem.id ? (
                  <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                  </svg>
                ) : (
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                  </svg>
                )}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
