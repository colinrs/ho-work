import { useState, useRef, useEffect, useMemo, memo } from 'react'
import { Folder, Session } from '../../types'
import { useFolderStore } from '../../stores/folderStore'
import { SessionItem } from './SessionItem'

interface Props {
  folder: Folder
  allFolders: Folder[]
  sessions: Session[]
  activeSessionId: string | null
  collapsedIds: Set<string>
  sortMode: 'manual' | 'name' | 'created_at'
  depth?: number
  onSessionClick: (id: string) => void
  onSessionRename: (id: string, title: string) => void
  onSessionDelete: (id: string) => void
  onDropSession: (sessionId: string, folderId: string | null) => void
  onSessionExport?: (id: string) => void
}

export const FolderItem = memo(function FolderItem({
  folder,
  allFolders,
  sessions,
  activeSessionId,
  collapsedIds,
  sortMode,
  depth = 0,
  onSessionClick,
  onSessionRename,
  onSessionDelete,
  onDropSession,
  onSessionExport,
}: Props) {
  const { toggleCollapse, renameFolder, deleteFolder, reorderFolders } = useFolderStore()
  const [menuOpen, setMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(folder.name)
  const [dragOver, setDragOver] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const renameRef = useRef<HTMLInputElement>(null)

  const isCollapsed = collapsedIds.has(folder.id)

  const childFolders = useMemo(
    () => allFolders.filter((f) => f.parentId === folder.id),
    [allFolders, folder.id],
  )
  const folderSessions = useMemo(
    () => sessions.filter((s) => s.folderId === folder.id),
    [sessions, folder.id],
  )

  // Count affected items for delete confirmation (memoized to avoid O(n²) recursion on every render)
  const descendantCounts = useMemo(() => {
    const count = (folderId: string): { sessions: number; folders: number } => {
      const children = allFolders.filter((f) => f.parentId === folderId)
      const sessCount = sessions.filter((s) => s.folderId === folderId).length
      return children.reduce(
        (acc, child) => {
          const sub = count(child.id)
          return { sessions: acc.sessions + sub.sessions, folders: acc.folders + sub.folders }
        },
        { sessions: sessCount, folders: children.length },
      )
    }
    return count(folder.id)
  }, [allFolders, sessions, folder.id])

  useEffect(() => {
    if (renaming) renameRef.current?.focus()
  }, [renaming])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const handleRename = async () => {
    const trimmed = renameValue.trim()
    if (trimmed && trimmed !== folder.name) await renameFolder(folder.id, trimmed)
    setRenaming(false)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(true)
  }

  const handleDragLeave = () => setDragOver(false)

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const type = e.dataTransfer.getData('type')
    if (type === 'sessionId') {
      const sessionId = e.dataTransfer.getData('sessionId')
      if (sessionId) onDropSession(sessionId, folder.id)
    } else if (type === 'folderId') {
      const draggedId = e.dataTransfer.getData('folderId')
      if (draggedId && draggedId !== folder.id) {
        // Reorder: place dragged folder before this folder
        const siblings = allFolders.filter((f) => f.parentId === folder.parentId)
        const draggedIdx = siblings.findIndex((f) => f.id === draggedId)
        const targetIdx = siblings.findIndex((f) => f.id === folder.id)
        if (draggedIdx === -1 || targetIdx === -1) return
        const reordered = [...siblings]
        const [moved] = reordered.splice(draggedIdx, 1)
        reordered.splice(targetIdx, 0, moved)
        const updates = reordered.map((f, i) => ({ id: f.id, sortOrder: i }))
        reorderFolders(updates)
      }
    }
  }

  const handleFolderDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData('type', 'folderId')
    e.dataTransfer.setData('folderId', folder.id)
  }

  return (
    <div>
      {/* Folder row */}
      <div
        className={`group relative flex items-center gap-1 px-2 py-1.5 rounded-lg cursor-pointer text-sm transition-colors select-none ${
          dragOver
            ? 'bg-blue-100 dark:bg-blue-900/40 border border-dashed border-blue-400'
            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
        style={{ paddingLeft: `${8 + depth * 16}px` }}
        draggable={sortMode === 'manual'}
        onDragStart={sortMode === 'manual' ? handleFolderDragStart : undefined}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => toggleCollapse(folder.id)}
      >
        {/* Chevron */}
        <svg
          className="w-3 h-3 text-gray-400 flex-shrink-0 transition-transform duration-200"
          style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>

        {/* Icon */}
        {folder.icon ? (
          <span className="text-sm">{folder.icon}</span>
        ) : (
          <svg className="w-4 h-4 text-slate-400 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V7z" />
          </svg>
        )}

        {/* Name or rename input */}
        {renaming ? (
          <input
            ref={renameRef}
            className="flex-1 bg-transparent outline-none border-b border-blue-400 text-sm"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={handleRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleRename()
              if (e.key === 'Escape') setRenaming(false)
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="flex-1 truncate text-slate-700 dark:text-slate-300 font-medium">
            {folder.name}
          </span>
        )}

        {/* Session count badge */}
        {folderSessions.length > 0 && (
          <span className="text-xs text-slate-400 dark:text-slate-500 ml-1">
            ({folderSessions.length})
          </span>
        )}

        {/* Context menu button */}
        <button
          className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-slate-200 dark:hover:bg-slate-600 ml-1"
          onClick={(e) => {
            e.stopPropagation()
            setMenuOpen((v) => !v)
          }}
        >
          <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 6a2 2 0 110-4 2 2 0 010 4zM10 12a2 2 0 110-4 2 2 0 010 4zM10 18a2 2 0 110-4 2 2 0 010 4z" />
          </svg>
        </button>

        {/* Context menu */}
        {menuOpen && (
          <div
            ref={menuRef}
            className="absolute right-0 top-8 z-20 w-36 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg py-1"
          >
            <button
              className="w-full text-left px-3 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-700"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen(false)
                setRenaming(true)
                setRenameValue(folder.name)
              }}
            >
              重命名
            </button>
            <button
              className="w-full text-left px-3 py-1.5 text-sm text-red-500 hover:bg-slate-100 dark:hover:bg-slate-700"
              onClick={(e) => {
                e.stopPropagation()
                setMenuOpen(false)
                setShowDeleteConfirm(true)
              }}
            >
              删除
            </button>
          </div>
        )}
      </div>

      {/* Delete confirmation dialog */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-xl p-5 w-80 mx-4">
            <p className="text-sm font-medium text-gray-800 dark:text-gray-200 mb-1">删除文件夹</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              将删除 {descendantCounts.sessions} 个会话和 {descendantCounts.folders} 个子文件夹，请选择处理方式：
            </p>
            <div className="flex flex-col gap-2">
              <button
                className="w-full px-3 py-2 text-sm bg-red-500 hover:bg-red-600 text-white rounded-lg transition-colors"
                onClick={() => {
                  setShowDeleteConfirm(false)
                  deleteFolder(folder.id, 'cascade')
                }}
              >
                删除文件夹及所有会话
              </button>
              <button
                className="w-full px-3 py-2 text-sm bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 rounded-lg transition-colors"
                onClick={() => {
                  setShowDeleteConfirm(false)
                  deleteFolder(folder.id, 'ungroup')
                }}
              >
                仅删除文件夹，保留会话
              </button>
              <button
                className="w-full px-3 py-2 text-sm text-gray-500 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition-colors"
                onClick={() => setShowDeleteConfirm(false)}
              >
                取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Children (when expanded) */}
      {!isCollapsed && (
        <div>
          {/* Child folders */}
          {childFolders.map((child) => (
            <FolderItem
              key={child.id}
              folder={child}
              allFolders={allFolders}
              sessions={sessions}
              activeSessionId={activeSessionId}
              collapsedIds={collapsedIds}
              sortMode={sortMode}
              depth={depth + 1}
              onSessionClick={onSessionClick}
              onSessionRename={onSessionRename}
              onSessionDelete={onSessionDelete}
              onDropSession={onDropSession}
              onSessionExport={onSessionExport}
            />
          ))}
          {/* Sessions in this folder */}
          {folderSessions.map((session) => (
            <div key={session.id} style={{ paddingLeft: `${(depth + 1) * 16}px` }}>
              <SessionItem
                session={session}
                isActive={session.id === activeSessionId}
                onClick={() => onSessionClick(session.id)}
                onRename={(title) => onSessionRename(session.id, title)}
                onDelete={() => onSessionDelete(session.id)}
                onExport={onSessionExport ? () => onSessionExport(session.id) : undefined}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
})
