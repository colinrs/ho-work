import { useEffect, useRef } from 'react'
import { SlashCommand } from '../../types'
import { filterCommands } from '../../utils/fuzzyMatch'
import { COMMANDS } from '../../utils/commands'

interface Props {
  input: string
  highlightIndex: number
  onSelect: (cmd: SlashCommand) => void
  onClose: () => void
  commands?: SlashCommand[]
}

export function CommandMenu({ input, highlightIndex, onSelect, onClose, commands }: Props) {
  const filtered = filterCommands(input, commands ?? COMMANDS)
  const listRef = useRef<HTMLDivElement>(null)

  // 确保高亮项滚动可见
  useEffect(() => {
    const el = listRef.current?.children[highlightIndex] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [highlightIndex])

  // 点击外部关闭
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (listRef.current && !listRef.current.closest('[data-command-menu]')?.contains(e.target as Node)) {
        onClose()
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onClose])

  return (
    <div
      data-command-menu
      className="absolute bottom-full left-0 right-0 mb-1 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg overflow-hidden"
    >
      <div
        ref={listRef}
        className="max-h-56 overflow-y-auto py-1"
      >
        {filtered.length === 0 ? (
          <p className="px-3 py-2.5 text-xs text-slate-400 dark:text-slate-500">无匹配命令</p>
        ) : (
          filtered.map((cmd, i) => (
            <button
              key={cmd.id}
              onMouseDown={(e) => { e.preventDefault(); onSelect(cmd) }}
              className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors cursor-pointer ${
                i === highlightIndex
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {/* 斜杠图标 */}
              <span className={`flex-shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-xs font-bold ${
                i === highlightIndex
                  ? 'bg-blue-100 dark:bg-blue-800 text-blue-600 dark:text-blue-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}>
                /
              </span>
              <span className="flex-1 min-w-0">
                <span className="text-xs font-medium">{cmd.name}</span>
                <span className="ml-2 text-xs text-slate-400 dark:text-slate-500 truncate">{cmd.description}</span>
              </span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
