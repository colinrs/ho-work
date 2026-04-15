import { useEffect, useState, useCallback } from 'react'
import { useUIStore } from '../../stores/uiStore'
import { useToastStore } from '../../stores/toastStore'
import { useConfirmDialog } from '../../stores/confirmDialogStore'
import { API_BASE } from '../../config'
import type { Trigger } from '../../types'

interface TriggerWithActive extends Trigger {
  isActive: boolean
}

function formatNextRun(ts: number | null): string {
  if (!ts) return '—'
  const d = new Date(ts)
  return d.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
}

// ── Create/Edit form ──────────────────────────────────────────────

interface TriggerFormProps {
  onSave: () => void
  onCancel: () => void
  initial?: TriggerWithActive
}

function TriggerForm({ onSave, onCancel, initial }: TriggerFormProps) {
  const { error } = useToastStore()
  const [name, setName] = useState(initial?.name ?? '')
  const [type, setType] = useState<'cron' | 'file_event'>(initial?.type ?? 'cron')
  const [cronInput, setCronInput] = useState(() => {
    if (initial?.type === 'cron') return (initial.config as { expression?: string }).expression ?? ''
    return ''
  })
  const [nlInput, setNlInput] = useState('')
  const [parsing, setParsing] = useState(false)
  const [parseResult, setParseResult] = useState<{ expression: string; description: string } | null>(null)
  const [watchPath, setWatchPath] = useState(() => {
    if (initial?.type === 'file_event') return (initial.config as { watchPath?: string }).watchPath ?? ''
    return ''
  })
  const [fileEvents, setFileEvents] = useState<string[]>(() => {
    if (initial?.type === 'file_event') return (initial.config as { events?: string[] }).events ?? ['change']
    return ['change']
  })
  const [saving, setSaving] = useState(false)
  const [workflowTemplateId, setWorkflowTemplateId] = useState<string>(initial?.workflowTemplateId ?? '')
  const [workflowOptions, setWorkflowOptions] = useState<Array<{ id: string; name: string }>>([])

  useEffect(() => {
    fetch(`${API_BASE}/workflows`)
      .then((r) => r.json())
      .then((data) => setWorkflowOptions(data.items ?? []))
      .catch(() => {})
  }, [])

  const parseCron = async () => {
    if (!nlInput.trim()) return
    setParsing(true)
    try {
      const res = await fetch(`${API_BASE}/triggers/parse-cron`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: nlInput }),
      })
      const data = await res.json()
      setParseResult(data)
      setCronInput(data.expression)
    } catch (e) {
      error('解析失败，请直接输入 cron 表达式')
    } finally {
      setParsing(false)
    }
  }

  const handleSave = async () => {
    if (!name.trim()) {
      error('请输入名称')
      return
    }
    const config =
      type === 'cron'
        ? { expression: cronInput, timezone: 'Asia/Shanghai' }
        : { watchPath, events: fileEvents, debounce: 2000 }

    setSaving(true)
    try {
      const templateId = workflowTemplateId || null
      if (initial) {
        await fetch(`${API_BASE}/triggers/${initial.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, config, workflowTemplateId: templateId }),
        })
      } else {
        await fetch(`${API_BASE}/triggers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, type, config, workflowTemplateId: templateId }),
        })
      }
      onSave()
    } finally {
      setSaving(false)
    }
  }

  const toggleEvent = (ev: string) => {
    setFileEvents((prev) =>
      prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev]
    )
  }

  return (
    <div className="space-y-4">
      <div>
        <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">触发器名称</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 dark:focus:border-primary-500 text-slate-800 dark:text-slate-200"
          placeholder="输入名称…"
        />
      </div>

      {!initial && (
        <div>
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">触发类型</label>
          <div className="flex gap-2">
            {(['cron', 'file_event'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setType(t)}
                className={`flex-1 py-2 text-xs rounded-lg border transition-colors ${
                  type === t
                    ? 'border-primary-400 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 font-medium'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-slate-300'
                }`}
              >
                {t === 'cron' ? '定时（Cron）' : '文件事件'}
              </button>
            ))}
          </div>
        </div>
      )}

      {type === 'cron' ? (
        <div className="space-y-2">
          <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block">Cron 表达式</label>
          <div className="flex gap-2">
            <input
              value={nlInput}
              onChange={(e) => setNlInput(e.target.value)}
              className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
              placeholder="例：每天上午9点"
              onKeyDown={(e) => e.key === 'Enter' && parseCron()}
            />
            <button
              onClick={parseCron}
              disabled={parsing || !nlInput.trim()}
              className="px-3 py-2 text-xs bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-900/50 rounded-lg hover:bg-primary-100 disabled:opacity-40 transition-colors"
            >
              {parsing ? '解析中…' : 'AI 解析'}
            </button>
          </div>
          {parseResult && (
            <p className="text-[10px] text-slate-400">{parseResult.description}</p>
          )}
          <input
            value={cronInput}
            onChange={(e) => setCronInput(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 font-mono text-slate-800 dark:text-slate-200"
            placeholder="0 9 * * *"
          />
        </div>
      ) : (
        <div className="space-y-2">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">监控路径</label>
            <input
              value={watchPath}
              onChange={(e) => setWatchPath(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 font-mono text-slate-800 dark:text-slate-200"
              placeholder="/Users/me/Downloads"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">监听事件</label>
            <div className="flex gap-2">
              {['add', 'change', 'unlink'].map((ev) => (
                <label key={ev} className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fileEvents.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    className="accent-primary-500"
                  />
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    {ev === 'add' ? '新增' : ev === 'change' ? '修改' : '删除'}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Workflow template */}
      <div>
        <label className="text-xs font-medium text-slate-600 dark:text-slate-400 block mb-1">触发后执行工作流</label>
        <select
          value={workflowTemplateId}
          onChange={(e) => setWorkflowTemplateId(e.target.value)}
          className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg outline-none focus:border-primary-400 text-slate-800 dark:text-slate-200"
        >
          <option value="">无操作</option>
          {workflowOptions.map((wf) => (
            <option key={wf.id} value={wf.id}>{wf.name}</option>
          ))}
        </select>
      </div>

      <div className="flex gap-2 pt-2">
        <button
          onClick={handleSave}
          disabled={saving}
          className="flex-1 py-2 bg-primary-400 hover:bg-primary-500 text-white text-sm font-medium rounded-lg disabled:opacity-60 transition-colors"
        >
          {saving ? '保存中…' : '保存'}
        </button>
        <button
          onClick={onCancel}
          className="px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-sm rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
        >
          取消
        </button>
      </div>
    </div>
  )
}

// ── Main Panel ────────────────────────────────────────────────────

export function TriggerPanel() {
  const { closeTriggerPanel } = useUIStore()
  const { success, error } = useToastStore()
  const { confirm } = useConfirmDialog()
  const [triggers, setTriggers] = useState<TriggerWithActive[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [testing, setTesting] = useState<string | null>(null)
  const [toggling, setToggling] = useState<string | null>(null)
  const [workflowNames, setWorkflowNames] = useState<Record<string, string>>({})

  useEffect(() => {
    fetch(`${API_BASE}/workflows`)
      .then((r) => r.json())
      .then((data) => {
        const map: Record<string, string> = {}
        for (const wf of (data.items ?? [])) map[wf.id] = wf.name
        setWorkflowNames(map)
      })
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await fetch(`${API_BASE}/triggers`).then((r) => r.json())
      setTriggers(data.items ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const handleDelete = async (id: string) => {
    const confirmed = await confirm({
      title: '删除触发器',
      message: '确定删除此触发器？此操作不可撤销。',
      variant: 'danger',
      confirmLabel: '删除',
      cancelLabel: '取消',
    })
    if (!confirmed) return
    await fetch(`${API_BASE}/triggers/${id}`, { method: 'DELETE' })
    setTriggers((prev) => prev.filter((t) => t.id !== id))
  }

  const handleTest = async (id: string) => {
    setTesting(id)
    try {
      await fetch(`${API_BASE}/triggers/${id}/test`, { method: 'POST' })
      success('触发器已立即执行')
    } catch {
      error('执行失败')
    } finally {
      setTesting(null)
    }
  }

  const handleToggle = async (trigger: TriggerWithActive) => {
    setToggling(trigger.id)
    await fetch(`${API_BASE}/triggers/${trigger.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !trigger.enabled }),
    })
    await load()
    setToggling(null)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 dark:bg-black/40 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[80vh] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 dark:border-slate-700">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/60 dark:border-slate-700/60 shrink-0">
          <div className="flex items-center gap-2">
            <svg className="w-4.5 h-4.5 text-primary-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">触发器</span>
            <span className="text-xs text-slate-400 dark:text-slate-500">({triggers.length})</span>
          </div>
          <div className="flex items-center gap-2">
            {!creating && (
              <button
                onClick={() => setCreating(true)}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-900/50 rounded-lg hover:bg-primary-100 transition-colors"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                </svg>
                新建触发器
              </button>
            )}
            <button
              onClick={closeTriggerPanel}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {creating && (
            <div className="border border-primary-200 dark:border-primary-900/50 rounded-xl p-4 bg-primary-50/50 dark:bg-primary-900/10">
              <h3 className="text-xs font-semibold text-primary-600 dark:text-primary-400 mb-3">新建触发器</h3>
              <TriggerForm
                onSave={() => { setCreating(false); load() }}
                onCancel={() => setCreating(false)}
              />
            </div>
          )}

          {loading ? (
            <div className="py-8 text-center text-xs text-slate-400">加载中…</div>
          ) : triggers.length === 0 && !creating ? (
            <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
              暂无触发器，点击「新建触发器」开始
            </div>
          ) : (
            triggers.map((trigger) => {
              const isCron = trigger.type === 'cron'
              const config = trigger.config as Record<string, unknown>

              return (
                <div
                  key={trigger.id}
                  className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 bg-white dark:bg-slate-800/40"
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${trigger.isActive ? 'bg-green-400 animate-pulse' : 'bg-slate-300 dark:bg-slate-600'}`} />
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{trigger.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
                        {isCron ? 'Cron' : '文件事件'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => handleToggle(trigger)}
                        disabled={toggling === trigger.id}
                        className={`w-9 h-5 rounded-full transition-colors relative ${trigger.enabled ? 'bg-primary-400' : 'bg-slate-200 dark:bg-slate-700'}`}
                        title={trigger.enabled ? '禁用' : '启用'}
                      >
                        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${trigger.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                      </button>
                      <button
                        onClick={() => handleTest(trigger.id)}
                        disabled={testing === trigger.id}
                        className="text-[10px] px-2 py-1 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-400 rounded hover:bg-slate-200 transition-colors"
                      >
                        {testing === trigger.id ? '执行中…' : '测试'}
                      </button>
                      <button
                        onClick={() => handleDelete(trigger.id)}
                        className="p-1 text-slate-300 dark:text-slate-600 hover:text-red-400 transition-colors"
                        title="删除"
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="text-[10px] text-slate-400 dark:text-slate-500 space-y-0.5">
                    {isCron ? (
                      <>
                        <div>表达式: <span className="font-mono">{String(config.expression ?? '')}</span></div>
                        <div>下次执行: {formatNextRun(trigger.nextRunAt)}</div>
                      </>
                    ) : (
                      <>
                        <div className="truncate">路径: <span className="font-mono">{String(config.watchPath ?? '')}</span></div>
                        <div>事件: {((config.events as string[]) ?? []).join(', ')}</div>
                      </>
                    )}
                    <div>
                      关联工作流:{' '}
                      {trigger.workflowTemplateId
                        ? <span className="text-primary-500">{workflowNames[trigger.workflowTemplateId] ?? trigger.workflowTemplateId}</span>
                        : <span className="text-slate-300 dark:text-slate-600">未关联</span>
                      }
                    </div>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
