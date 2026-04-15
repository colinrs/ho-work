import { KnowledgeDoc } from '../../types'
import { useKnowledgeStore } from '../../stores/knowledgeStore'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const STATUS_TEXT: Record<KnowledgeDoc['status'], string> = {
  pending:  'text-slate-400 dark:text-slate-500',
  indexing: 'text-amber-500 dark:text-amber-400',
  indexed:  'text-emerald-500 dark:text-emerald-400',
  failed:   'text-red-500 dark:text-red-400',
  deleted:  'text-slate-300 dark:text-slate-600',
}

const STATUS_LABEL: Record<KnowledgeDoc['status'], string> = {
  pending:  '等待中',
  indexing: '索引中...',
  indexed:  '已索引',
  failed:   '失败',
  deleted:  '已删除',
}

interface DocListProps {
  query?: string
}

export function DocList({ query }: DocListProps) {
  const { docs, deleteDoc, reindexDoc, reindexDocWithNewFile } = useKnowledgeStore()

  const filtered = query
    ? docs.filter((d) => d.filename.toLowerCase().includes(query.toLowerCase()))
    : docs

  if (docs.length === 0) {
    return (
      <p className="text-sm text-slate-400 dark:text-slate-500 text-center py-10">
        暂无文档，请上传文件
      </p>
    )
  }

  if (filtered.length === 0) {
    return (
      <p className="text-sm text-slate-400 dark:text-slate-500 text-center py-10">
        未找到匹配文档
      </p>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-[13px] font-medium text-slate-400 dark:text-slate-500 border-b border-slate-200/60 dark:border-slate-700/40">
            <th className="py-2.5 px-4 font-medium" style={{ width: 320 }}>文件名</th>
            <th className="py-2.5 px-3 font-medium" style={{ width: 80 }}>大小</th>
            <th className="py-2.5 px-3 font-medium" style={{ width: 72 }}>分块数</th>
            <th className="py-2.5 px-3 font-medium" style={{ width: 100 }}>状态</th>
            <th className="py-2.5 px-3 font-medium" style={{ width: 110 }}>添加时间</th>
            <th className="py-2.5 px-3 font-medium" style={{ width: 140 }}>操作</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100/40 dark:divide-slate-800/40">
          {filtered.map((doc) => (
            <tr key={doc.id} className="hover:bg-blue-50/40 dark:hover:bg-slate-800/30 transition-colors duration-150" style={{ height: 56 }}>
              <td className="py-2 px-4 max-w-[320px]">
                <span className="truncate block text-slate-800 dark:text-slate-200" title={doc.filename}>{doc.filename}</span>
              </td>
              <td className="py-2 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {formatBytes(doc.fileSize)}
              </td>
              <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                {doc.chunkCount}
              </td>
              <td className="py-2 px-3">
                <span className={`text-xs font-medium ${STATUS_TEXT[doc.status]}`}>
                  {STATUS_LABEL[doc.status]}
                </span>
                {doc.status === 'failed' && doc.errorMessage && (
                  <span className="ml-1 text-xs text-red-400 cursor-help" title={doc.errorMessage}>
                    <svg className="w-3.5 h-3.5 inline" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                    </svg>
                  </span>
                )}
              </td>
              <td className="py-2 px-3 text-slate-400 dark:text-slate-500 whitespace-nowrap text-xs">
                {formatDate(doc.createdAt)}
              </td>
              <td className="py-2 px-3">
                <div className="flex gap-2 items-center whitespace-nowrap">
                  <button
                    onClick={() => reindexDoc(doc.id)}
                    disabled={doc.status === 'indexing'}
                    className="text-sm text-[#2563eb] hover:underline disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    重新索引
                  </button>
                  {doc.status === 'failed' && (
                    <label className="text-sm text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer">
                      重新选择文件
                      <input
                        type="file"
                        accept=".pdf,.docx,.txt,.md"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) reindexDocWithNewFile(doc.id, file)
                          e.currentTarget.value = ''
                        }}
                      />
                    </label>
                  )}
                  <button
                    onClick={() => deleteDoc(doc.id)}
                    className="text-sm text-red-500 hover:underline cursor-pointer"
                  >
                    删除
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
