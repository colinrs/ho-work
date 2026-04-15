import { useEffect, useRef, useState, useMemo, useCallback } from "react"
import { useSessionStore } from "../../stores/sessionStore"
import { useUIStore } from "../../stores/uiStore"
import { useFolderStore, getSortedFolders } from "../../stores/folderStore"
import { useSearchStore } from "../../stores/searchStore"
import { SessionItem } from "./SessionItem"
import { FolderItem } from "./FolderItem"
import { SearchBox } from "./SearchBox"
import { SearchResultItem } from "./SearchResultItem"
import { buildSessionMarkdown, saveMarkdownFile } from '../../utils/exportSession'

interface SidebarProps {
  collapsed?: boolean
}

export function Sidebar({ collapsed = false }: SidebarProps) {
  const { sessions, activeSessionId, createSession, switchSession, renameSession, deleteSession, moveSession } = useSessionStore()
  const { theme, setTheme, openConfigModal, openSettingsModal, openWorkflowPanel, openMemoryPanel, openTriggerPanel } = useUIStore()
  const { folders, collapsedIds, sortMode, loadFolders, loadCollapseState, loadSortMode, createFolder, setSortMode, restoreCollapseIds } =
    useFolderStore()
  const { query, results, isSearching, navigateToResult } = useSearchStore()

  const [newFolderMode, setNewFolderMode] = useState(false)
  const [newFolderName, setNewFolderName] = useState("")
  const newFolderInputRef = useRef<HTMLInputElement>(null)
  const [searchSnapshot, setSearchSnapshot] = useState<Set<string> | null>(null)

  // A4: 搜索模式折叠状态快照与恢复
  useEffect(() => {
    const isActive = query.length >= 2
    if (isActive && searchSnapshot === null) {
      setSearchSnapshot(new Set(collapsedIds))
    } else if (!isActive && searchSnapshot !== null) {
      restoreCollapseIds(searchSnapshot)
      setSearchSnapshot(null)
    }
  }, [query])

  useEffect(() => {
    loadFolders().then(() => loadCollapseState())
    loadSortMode()
  }, [])

  useEffect(() => {
    if (newFolderMode) newFolderInputRef.current?.focus()
  }, [newFolderMode])

  const handleCreateFolder = async () => {
    const name = newFolderName.trim()
    if (name) await createFolder(name)
    setNewFolderMode(false)
    setNewFolderName("")
  }

  const toggleTheme = useCallback(
    () => setTheme(theme === "dark" ? "light" : "dark"),
    [theme, setTheme],
  )

  const handleExportSession = useCallback(async (sessionId: string, sessionTitle?: string) => {
    const title = sessionTitle ?? useSessionStore.getState().sessions.find((s) => s.id === sessionId)?.title ?? sessionId
    const content = await buildSessionMarkdown(sessionId, title)
    const safeName = title.replace(/[/\\?%*:|"<>]/g, '-').slice(0, 50)
    await saveMarkdownFile(content, `${safeName}-${new Date().toISOString().slice(0, 10)}.md`)
  }, [])

  const isSearchActive = query.length >= 2
  const rootFolders = useMemo(
    () => getSortedFolders(folders.filter((f) => f.parentId === null), sortMode),
    [folders, sortMode],
  )
  const uncategorizedSessions = useMemo(
    () => sessions.filter((s) => s.folderId === null),
    [sessions],
  )
  // A5: 从当前 active session 推导出当前所在文件夹
  const activeFolderId = useMemo(
    () => sessions.find((s) => s.id === activeSessionId)?.folderId ?? null,
    [sessions, activeSessionId],
  )

  // Collapsed view - icon-only sidebar
  if (collapsed) {
    return (
      <div className="flex flex-col h-full bg-surface-50 dark:bg-dark-bg border-r border-slate-200/60 dark:border-slate-800/60">
        {/* New session button */}
        <div className="p-2 pt-3">
          <button
            onClick={createSession}
            className="w-full aspect-square flex items-center justify-center bg-primary-400 hover:bg-primary-500 active:bg-primary-600 text-white rounded-xl transition-all duration-150 shadow-soft hover:shadow-glow"
            title="新建会话"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
          </button>
        </div>

        {/* Recent sessions (icons only) */}
        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-1">
          {sessions.slice(0, 8).map((session) => (
            <button
              key={session.id}
              onClick={() => switchSession(session.id)}
              className={`w-full aspect-square flex items-center justify-center rounded-xl transition-all duration-150 ${
                session.id === activeSessionId
                  ? "bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400"
                  : "text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
              title={session.title}
            >
              <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h6m-6 4h10M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </button>
          ))}
        </div>

        {/* Footer icons */}
        <div className="p-2 pb-3 border-t border-slate-200/60 dark:border-slate-800/60 space-y-1">
          <button
            onClick={openConfigModal}
            className="w-full aspect-square flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors duration-150"
            title="模型配置"
          >
            <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </button>
          <button
            onClick={toggleTheme}
            className="w-full aspect-square flex items-center justify-center text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors duration-150"
            title={theme === "dark" ? "切换到亮色" : "切换到暗色"}
          >
            {theme === "dark" ? (
              <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            ) : (
              <svg className="w-4.5 h-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
            )}
          </button>
        </div>
      </div>
    )
  }

  // Expanded view - full sidebar
  return (
    <div className="flex flex-col h-full bg-surface-50 dark:bg-dark-bg border-r border-slate-200/60 dark:border-slate-800/60">
      {/* Header */}
      <div className="px-4 pt-3 pb-3 space-y-3">
        <div className="flex gap-2">
          <button
            onClick={createSession}
            className="flex-1 flex items-center justify-center gap-2 h-11 bg-primary-400 hover:bg-primary-500 active:bg-primary-600 text-white rounded-xl text-sm font-medium transition-all duration-150 shadow-soft hover:shadow-glow"
          >
            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            新建会话
          </button>
          <button
            onClick={() => setNewFolderMode(true)}
            className="flex items-center justify-center w-11 h-11 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-slate-500 dark:text-slate-400 transition-colors duration-150"
            title="新建文件夹"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 13h6m-3-3v6m-9 1V7a2 2 0 012-2h6l2 2h6a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z" />
            </svg>
          </button>
        </div>

        {newFolderMode && (
          <input
            ref={newFolderInputRef}
            className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-800 border border-primary-400 rounded-lg outline-none text-slate-800 dark:text-slate-200 focus:ring-2 focus:ring-primary-400/20"
            placeholder="文件夹名称..."
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onBlur={handleCreateFolder}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreateFolder()
              if (e.key === "Escape") { setNewFolderMode(false); setNewFolderName("") }
            }}
          />
        )}

        {/* Search */}
        <SearchBox activeFolderId={activeFolderId} />

        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as "manual" | "name" | "created_at")}
          className="w-full text-xs px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-500 dark:text-slate-400 outline-none cursor-pointer focus:border-primary-400"
        >
          <option value="manual">手动排序</option>
          <option value="name">按名称</option>
          <option value="created_at">按创建时间</option>
        </select>
      </div>

      {/* Session list */}
      <div className="flex-1 overflow-y-auto px-3 py-1 space-y-0.5">
        {isSearchActive ? (
          isSearching ? (
            <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-6">搜索中…</p>
          ) : results.length === 0 ? (
            <p className="text-xs text-slate-400 dark:text-slate-600 text-center py-6">未找到相关会话或消息</p>
          ) : (
            results.map((result, i) => (
              <SearchResultItem
                key={`${result.sessionId}-${result.messageId ?? i}`}
                result={result}
                query={query}
                onClick={() => navigateToResult(result, switchSession)}
              />
            ))
          )
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-3">
            <svg className="w-8 h-8 text-slate-300 dark:text-slate-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
            <p className="text-xs text-slate-400 dark:text-slate-500">暂无会话，点击上方新建</p>
          </div>
        ) : (
          <>
            {uncategorizedSessions.map((session) => (
              <SessionItem
                key={session.id}
                session={session}
                isActive={session.id === activeSessionId}
                onClick={() => switchSession(session.id)}
                onRename={(title) => renameSession(session.id, title)}
                onDelete={() => deleteSession(session.id)}
                onExport={() => handleExportSession(session.id, session.title)}
              />
            ))}
            {rootFolders.map((folder) => (
              <FolderItem
                key={folder.id}
                folder={folder}
                allFolders={folders}
                sessions={sessions}
                activeSessionId={activeSessionId}
                collapsedIds={collapsedIds}
                sortMode={sortMode}
                depth={0}
                onSessionClick={switchSession}
                onSessionRename={(id, title) => renameSession(id, title)}
                onSessionDelete={deleteSession}
                onDropSession={(sessionId, folderId) => moveSession(sessionId, folderId)}
                onSessionExport={handleExportSession}
              />
            ))}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-slate-200/60 dark:border-slate-800/60 space-y-1">
        {/* V3 Feature Buttons */}
        <div className="flex gap-1">
          <button
            onClick={openWorkflowPanel}
            className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            title="工作流"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            工作流
          </button>
          <button
            onClick={openMemoryPanel}
            className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            title="记忆"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
            记忆
          </button>
          <button
            onClick={openTriggerPanel}
            className="flex-1 flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            title="触发器"
          >
            <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            触发器
          </button>
        </div>
        <div className="flex items-center gap-2">
        <button
          onClick={openConfigModal}
          className="flex-1 flex items-center gap-2 px-3 py-2 text-sm text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors duration-150"
        >
          <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          模型配置
        </button>
        <button
          onClick={openSettingsModal}
          className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors duration-150"
          title="应用设置"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15a3 3 0 100-6 3 3 0 000 6z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
          </svg>
        </button>
        <button
          onClick={toggleTheme}
          className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors duration-150"
          title={theme === "dark" ? "切换到亮色" : "切换到暗色"}
        >
          {theme === "dark" ? (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
            </svg>
          )}
        </button>
        </div>
      </div>
    </div>
  )
}
