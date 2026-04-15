import { useRef } from 'react'
import { useSearchStore } from '../../stores/searchStore'

interface Props {
  activeFolderId?: string | null
}

export function SearchBox({ activeFolderId }: Props) {
  const { query, folderFilterEnabled, setQuery, clearSearch, toggleFolderFilter } = useSearchStore()
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="px-3 pt-2 pb-1 flex flex-col gap-1.5">
      {/* 搜索输入框 */}
      <div className="relative flex items-center">
        <svg
          className="absolute left-2.5 w-3.5 h-3.5 text-slate-400 pointer-events-none"
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value, activeFolderId)}
          placeholder="搜索会话或消息…"
          className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-blue-400 dark:focus:border-blue-500 rounded-lg text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 outline-none transition-colors"
        />
        {query && (
          <button
            onClick={() => { clearSearch(); inputRef.current?.focus() }}
            className="absolute right-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer transition-colors"
            title="清空搜索"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* 仅当前文件夹过滤开关（有 activeFolderId 时才显示） */}
      {activeFolderId && (
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <button
            role="switch"
            aria-checked={folderFilterEnabled}
            onClick={() => toggleFolderFilter(activeFolderId)}
            className={`relative w-7 h-4 rounded-full transition-colors cursor-pointer ${
              folderFilterEnabled
                ? 'bg-blue-500'
                : 'bg-slate-300 dark:bg-slate-600'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full shadow transition-transform ${
                folderFilterEnabled ? 'translate-x-3' : 'translate-x-0'
              }`}
            />
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400">仅当前文件夹</span>
        </label>
      )}
    </div>
  )
}
