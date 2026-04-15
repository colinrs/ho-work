import { SearchResult } from '../../types'

interface Props {
  result: SearchResult
  query: string
  onClick: () => void
}

/** 将文本中匹配 query 的部分用 <mark> 包裹，纯文本处理，无 XSS 风险 */
function highlight(text: string, query: string): React.ReactNode {
  if (!query || !text) return text
  const idx = text.toLowerCase().indexOf(query.toLowerCase())
  if (idx === -1) return text
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-200 dark:bg-yellow-500/40 text-inherit rounded-sm px-0.5">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  )
}

function formatTime(ts: number | null): string {
  if (!ts) return ''
  const d = new Date(ts)
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

export function SearchResultItem({ result, query, onClick }: Props) {
  return (
    <button
      onClick={onClick}
      className="w-full text-left px-3 py-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer rounded-lg"
    >
      {/* 会话标题 */}
      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
        {highlight(result.sessionTitle, query)}
      </p>

      {/* 消息预览 */}
      {result.messagePreview && (
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
          {highlight(result.messagePreview, query)}
        </p>
      )}

      {/* 元信息行：文件夹 + 时间 */}
      <div className="mt-1 flex items-center gap-2">
        {result.folderName && (
          <span className="text-[10px] text-slate-400 dark:text-slate-500 truncate max-w-[100px]">
            {result.folderName}
          </span>
        )}
        {result.messageCreatedAt && (
          <span className="text-[10px] text-slate-400 dark:text-slate-500 ml-auto flex-shrink-0">
            {formatTime(result.messageCreatedAt)}
          </span>
        )}
      </div>
    </button>
  )
}
