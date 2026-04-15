import { useState, useRef, useEffect, memo } from 'react'
import { Session } from '../../types'
import { useDraftStore } from '../../stores/draftStore'

interface Props {
  session: Session
  isActive: boolean
  onClick: () => void
  onRename: (title: string) => void
  onDelete: () => void
  onExport?: () => void
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

export const SessionItem = memo(function SessionItem({ session, isActive, onClick, onRename, onDelete, onExport }: Props) {
  const [editing, setEditing] = useState(false)
  const [editValue, setEditValue] = useState(session.title)
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuOpenUpward, setMenuOpenUpward] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  // Precise selector: only re-render when this session's draft presence changes
  const hasDraft = useDraftStore((s) => !!s.drafts[session.id])
  const deleteDraft = useDraftStore((s) => s.deleteDraft)

  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const handleRename = () => {
    const trimmed = editValue.trim()
    if (trimmed && trimmed !== session.title) onRename(trimmed)
    setEditing(false)
  }

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData('type', 'sessionId')
    e.dataTransfer.setData('sessionId', session.id)
  }

  return (
    <div
      className={`group relative flex items-center gap-3 px-3 py-2 h-14 rounded-xl cursor-pointer transition-colors duration-150 ${
        isActive
          ? 'bg-[rgba(241,245,255,0.9)] dark:bg-blue-900/30'
          : 'hover:bg-[rgba(241,245,255,0.8)] dark:hover:bg-slate-800'
      }`}
      draggable
      onDragStart={handleDragStart}
      onClick={onClick}
    >
      {/* Icon */}
      <div className={`flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center ${
        isActive
          ? 'bg-blue-500 text-white'
          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
      }`}>
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {editing ? (
          <input
            ref={inputRef}
            className="w-full bg-transparent outline-none border-b border-blue-400 text-sm text-slate-800 dark:text-slate-200"
            value={editValue}
            aria-label="重命名会话"
            onChange={(e) => setEditValue(e.target.value)}
            onBlur={handleRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRename()
              if (e.key === 'Escape') setEditing(false)
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <>
            <p className="text-sm font-medium text-slate-900 dark:text-slate-200 truncate min-w-0">
              {session.title}
            </p>
            <p className="text-xs text-slate-400 dark:text-slate-500 truncate mt-0.5 min-w-0">
              {session.lastMessagePreview ?? '暂无消息'}
            </p>
          </>
        )}
      </div>

      {/* Time */}
      <span className="flex-shrink-0 text-xs text-slate-400 dark:text-slate-600 self-center">
        {formatTime(session.updatedAt)}
      </span>

      {/* Menu button */}
      <button
        ref={menuBtnRef}
        className="opacity-0 group-hover:opacity-100 absolute right-2 bottom-1 p-1 rounded-md hover:bg-slate-200/80 dark:hover:bg-slate-600 transition-all duration-150 cursor-pointer"
        onClick={(e) => {
          e.stopPropagation()
          if (!menuOpen && menuBtnRef.current) {
            const rect = menuBtnRef.current.getBoundingClientRect()
            setMenuOpenUpward(rect.bottom + 160 > window.innerHeight)
          }
          setMenuOpen((v) => !v)
        }}
        aria-label={`${session.title} 的选项`}
        aria-haspopup="true"
        aria-expanded={menuOpen}
      >
        <svg className="w-3.5 h-3.5 text-slate-400" fill="currentColor" viewBox="0 0 20 20">
          <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
        </svg>
      </button>

      {menuOpen && (
        <div
          ref={menuRef}
          className={`absolute right-0 z-10 w-36 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg py-1 overflow-hidden ${
            menuOpenUpward ? 'bottom-full mb-1' : 'top-14'
          }`}
        >
          <button
            className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
            onClick={(e) => {
              e.stopPropagation()
              setMenuOpen(false)
              setEditing(true)
              setEditValue(session.title)
            }}
          >
            重命名
          </button>
          {hasDraft && (
            <button
              className="w-full text-left px-3 py-1.5 text-sm text-amber-600 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen(false)
                deleteDraft(session.id)
              }}
            >
              清除草稿
            </button>
          )}
          {onExport && (
            <button
              className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen(false)
                onExport()
              }}
            >
              导出
            </button>
          )}
          <button
            className="w-full text-left px-3 py-1.5 text-sm text-red-500 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            onClick={(e) => {
              e.stopPropagation()
              setMenuOpen(false)
              onDelete()
            }}
          >
            删除
          </button>
        </div>
      )}
    </div>
  )
})
