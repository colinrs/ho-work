import { useEffect, useState } from 'react'
import { useKnowledgeStore } from '../../../stores/knowledgeStore'
import { DocList } from '../../Knowledge/DocList'
import { UploadZone } from '../../Knowledge/UploadZone'
import { API_BASE } from '../../../config'

type Tab = 'docs' | 'upload' | 'settings'

export function KnowledgeSection() {
  const { loadDocs, startPolling, stopPolling, reindexAll, ragEnabled, setRagEnabled } = useKnowledgeStore()
  const [tab, setTab] = useState<Tab>('docs')
  const [docQuery, setDocQuery] = useState('')
  const [embeddingModel, setEmbeddingModel] = useState('Xenova/multilingual-e5-small')
  const [modelChanged, setModelChanged] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadDocs()
    startPolling()
    fetch(`${API_BASE}/settings/embedding_model`)
      .then((r) => r.json())
      .then((em) => { if (em.value) setEmbeddingModel(em.value) })
      .catch(() => {})
    return () => stopPolling()
  }, [])

  const saveSettings = async () => {
    setSaving(true)
    try {
      await fetch(`${API_BASE}/settings/embedding_model`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: embeddingModel }),
      })
      setModelChanged(false)
    } finally {
      setSaving(false)
    }
  }

  const tabCls = (active: boolean) =>
    `px-5 py-2.5 text-sm font-medium border-b-[3px] transition-colors duration-150 cursor-pointer ${
      active
        ? 'border-primary-400 text-primary-600 dark:text-primary-400'
        : 'border-transparent text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
    }`

  return (
    <div className="flex flex-col h-full">
      <div className="px-8 pt-8 pb-0 shrink-0">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">知识库</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">管理文档索引与检索设置</p>
        <div className="flex border-b border-slate-200 dark:border-slate-800">
          <button className={tabCls(tab === 'docs')} onClick={() => setTab('docs')}>文档列表</button>
          <button className={tabCls(tab === 'upload')} onClick={() => setTab('upload')}>上传文件</button>
          <button className={tabCls(tab === 'settings')} onClick={() => setTab('settings')}>设置</button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        {tab === 'docs' && (
          <>
            <div className="mb-4 relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
              </svg>
              <input
                type="text"
                value={docQuery}
                onChange={(e) => setDocQuery(e.target.value)}
                placeholder="搜索文件名..."
                className="w-full pl-9 pr-4 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none focus:border-primary-400 transition-colors"
              />
            </div>
            <DocList query={docQuery} />
          </>
        )}

        {tab === 'upload' && <UploadZone />}

        {tab === 'settings' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">启用知识库检索</p>
                <p className="text-xs text-slate-400 mt-1">全局开关，关闭后所有会话不再检索知识库</p>
              </div>
              <button
                onClick={() => setRagEnabled(!ragEnabled)}
                className={`relative inline-flex items-center rounded-full transition-colors duration-200 cursor-pointer ${
                  ragEnabled ? 'bg-primary-400' : 'bg-slate-300 dark:bg-slate-600'
                }`}
                style={{ width: 52, height: 28 }}
              >
                <span className={`inline-block w-5 h-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
                  ragEnabled ? 'translate-x-[28px]' : 'translate-x-[4px]'
                }`} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">检索语言偏好</label>
              <div className="space-y-2">
                {[
                  { value: 'Xenova/multilingual-e5-small', label: '多语言通用', desc: '中文、英文、日韩等 50+ 语言，推荐大多数用户', tag: '推荐' },
                  { value: 'Xenova/all-MiniLM-L6-v2', label: '英文优先', desc: '英文文档检索效果更佳，速度更快' },
                ].map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all duration-150 ${
                      embeddingModel === opt.value
                        ? 'border-primary-400 bg-primary-50/50 dark:bg-primary-900/20'
                        : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="embeddingModel"
                      value={opt.value}
                      checked={embeddingModel === opt.value}
                      onChange={(e) => { setEmbeddingModel(e.target.value); setModelChanged(true) }}
                      className="mt-0.5 accent-primary-500"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-800 dark:text-slate-200">{opt.label}</span>
                        {opt.tag && (
                          <span className="text-[11px] px-1.5 py-0.5 rounded bg-primary-100 text-primary-600 dark:bg-primary-900/40 dark:text-primary-300 font-medium">{opt.tag}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</p>
                    </div>
                  </label>
                ))}
              </div>
              {modelChanged && (
                <div className="flex items-center gap-1.5 mt-2 text-xs text-amber-600 dark:text-amber-400">
                  <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  更改嵌入模型后，需重新索引所有文档
                </div>
              )}
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={saveSettings}
                disabled={saving}
                className="btn-primary h-10 px-5 text-sm disabled:opacity-50"
              >
                {saving ? '保存中...' : '保存设置'}
              </button>
              <button
                onClick={reindexAll}
                className="btn-secondary h-10 px-5 text-sm"
              >
                全部重新索引
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
