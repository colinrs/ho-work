import { useState, useCallback, useEffect, useRef, type DragEvent, type ReactNode } from 'react'

import { API_BASE } from '../../config'
import { useDraftStore } from '../../stores/draftStore'

const ALLOWED_EXTENSIONS = new Set(['pdf', 'docx', 'txt', 'md', 'csv', 'xlsx'])
const MAX_FILES = 5

interface DragDropZoneProps {
  children: ReactNode
  sessionId: string | null
}

interface IndexingProgress {
  current: number
  total: number
}

interface ToastState {
  message: string
  type: 'info' | 'error' | 'success'
}

function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return dot >= 0 ? filename.slice(dot + 1).toLowerCase() : ''
}

function validateFiles(files: File[]): { valid: File[]; errors: string[] } {
  const errors: string[] = []

  if (files.length > MAX_FILES) {
    return { valid: [], errors: ['每次最多拖入 5 个文件'] }
  }

  const valid: File[] = []
  for (const file of files) {
    const ext = getFileExtension(file.name)
    if (ALLOWED_EXTENSIONS.has(ext)) {
      valid.push(file)
    } else {
      errors.push(`不支持该文件类型，请转换为文本格式后重试`)
    }
  }

  return { valid, errors }
}

export function DragDropZone({ children, sessionId }: DragDropZoneProps) {
  const [isDragging, setIsDragging] = useState(false)
  const [indexingProgress, setIndexingProgress] = useState<IndexingProgress | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const dragCounterRef = useRef(0)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Try to listen for Tauri drag-drop events
  useEffect(() => {
    let unlisten: (() => void) | null = null

    async function setupTauriDragDrop() {
      try {
        const { listen } = await import('@tauri-apps/api/event')
        const unlistenFn = await listen<{ paths: string[] }>('tauri://drag-drop', (event) => {
          // Tauri drag-drop provides file paths, not File objects.
          // We convert them to a drop-like flow by creating a synthetic upload.
          const paths = event.payload.paths ?? []
          if (paths.length > 0) {
            handleTauriFilePaths(paths)
          }
        })
        unlisten = unlistenFn
      } catch {
        // Tauri API not available (e.g., running in browser), ignore
      }
    }

    setupTauriDragDrop()
    return () => { unlisten?.() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId])

  const showToast = useCallback((message: string, type: ToastState['type'], duration = 4000) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    setToast({ message, type })
    toastTimerRef.current = setTimeout(() => setToast(null), duration)
  }, [])

  const uploadFiles = useCallback(async (files: File[]) => {
    if (!sessionId) {
      showToast('请先选择一个会话', 'error')
      return
    }

    const { valid, errors } = validateFiles(files)

    if (errors.length > 0) {
      showToast(errors[0], 'error')
      return
    }

    if (valid.length === 0) return

    const controller = new AbortController()
    abortControllerRef.current = controller
    setIndexingProgress({ current: 0, total: valid.length })

    let successCount = 0
    for (let i = 0; i < valid.length; i++) {
      if (controller.signal.aborted) break

      setIndexingProgress({ current: i + 1, total: valid.length })

      try {
        const formData = new FormData()
        formData.append('file', valid[i])

        const res = await fetch(`${API_BASE}/knowledge/upload`, {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        })

        if (!res.ok) {
          const data = await res.json().catch(() => ({ error: '上传失败' }))
          showToast(data.error ?? '上传失败', 'error')
        } else {
          successCount++
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          showToast('索引已取消', 'info')
          break
        }
        showToast('上传失败，请重试', 'error')
      }
    }

    setIndexingProgress(null)
    abortControllerRef.current = null

    if (successCount > 0 && !controller.signal.aborted) {
      showToast(`已成功索引 ${successCount} 个文件`, 'success')
    }
  }, [sessionId, showToast])

  // Batch upload using native file paths — server reads directly from disk (no blob transfer)
  const batchUploadFiles = useCallback(async (
    files: Array<{ filePath: string; filename: string; fileSize: number }>
  ) => {
    if (!sessionId) { showToast('请先选择一个会话', 'error'); return }
    if (files.length === 0) return

    const controller = new AbortController()
    abortControllerRef.current = controller
    setIndexingProgress({ current: 0, total: files.length })

    let result: { accepted: Array<{ id: string; filename: string }>; rejected: Array<{ filename: string; reason: string }> }
    try {
      const res = await fetch(`${API_BASE}/knowledge/drag-drop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files }),
        signal: controller.signal,
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: '批量上传失败' }))
        showToast(data.error ?? '批量上传失败', 'error')
        setIndexingProgress(null); abortControllerRef.current = null; return
      }
      result = await res.json()
    } catch (err: unknown) {
      setIndexingProgress(null); abortControllerRef.current = null
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast('索引已取消', 'info')
      } else {
        showToast('上传失败，请重试', 'error')
      }
      return
    }

    for (const rej of result.rejected) showToast(`${rej.filename}: ${rej.reason}`, 'error')
    if (result.accepted.length === 0) {
      setIndexingProgress(null); abortControllerRef.current = null; return
    }

    const acceptedIds = new Set(result.accepted.map(d => d.id))
    const filenames = result.accepted.map(d => d.filename)
    let attempts = 0

    const poll = async (): Promise<void> => {
      if (controller.signal.aborted || attempts >= 30) {
        setIndexingProgress(null); abortControllerRef.current = null; return
      }
      attempts++
      try {
        const listRes = await fetch(`${API_BASE}/knowledge/list`, { signal: controller.signal })
        if (!listRes.ok) { setTimeout(poll, 2000); return }
        const docs = await listRes.json() as Array<{ id: string; status: string }>
        const relevant = docs.filter(d => acceptedIds.has(d.id))
        const indexed = relevant.filter(d => d.status === 'indexed').length
        setIndexingProgress({ current: indexed, total: result.accepted.length })
        if (relevant.every(d => d.status === 'indexed' || d.status === 'failed')) {
          setIndexingProgress(null); abortControllerRef.current = null
          if (indexed > 0) {
            showToast(`已成功索引 ${indexed} 个文件`, 'success')
            // Inject suggestion into draft so InputArea picks it up on next render
            useDraftStore.getState().scheduleSave(sessionId, `已读取 ${filenames.join('、')}，帮我总结主要内容`)
          }
        } else {
          setTimeout(poll, 2000)
        }
      } catch {
        setIndexingProgress(null); abortControllerRef.current = null
      }
    }
    setTimeout(poll, 2000)
  }, [sessionId, showToast])

  const handleTauriFilePaths = useCallback(async (paths: string[]) => {
    // Use batch endpoint with native file paths — avoids loading file blobs into the webview
    const files = paths.map(p => ({
      filePath: p,
      filename: p.split(/[\\/]/).pop() ?? 'unknown',
      fileSize: 0,
    }))
    await batchUploadFiles(files)
  }, [batchUploadFiles])

  const handleDragEnter = useCallback((e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current++
    if (e.dataTransfer?.types.includes('Files')) {
      setIsDragging(true)
    }
  }, [])

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragCounterRef.current--
    if (dragCounterRef.current === 0) {
      setIsDragging(false)
    }
  }, [])

  const handleDragOver = useCallback((e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  const handleDrop = useCallback((e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    dragCounterRef.current = 0

    const files = Array.from(e.dataTransfer?.files ?? [])
    if (files.length > 0) {
      uploadFiles(files)
    }
  }, [uploadFiles])

  const handleCancelIndexing = useCallback(() => {
    abortControllerRef.current?.abort()
  }, [])

  return (
    <div
      className="relative flex-1 flex flex-col h-full overflow-hidden"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {children}

      {/* Drag overlay */}
      {isDragging && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-primary-500/10 dark:bg-primary-400/10 border-2 border-dashed border-primary-400 dark:border-primary-500 rounded-lg backdrop-blur-sm pointer-events-none">
          <div className="flex flex-col items-center gap-3">
            <svg className="w-12 h-12 text-primary-500 dark:text-primary-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
            </svg>
            <p className="text-sm font-medium text-primary-600 dark:text-primary-400">
              拖放文件到此处进行索引
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              支持 PDF, DOCX, TXT, MD, CSV, XLSX（最多 5 个）
            </p>
          </div>
        </div>
      )}

      {/* Indexing progress toast */}
      {indexingProgress && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2.5 bg-slate-800 dark:bg-slate-700 text-white rounded-lg shadow-lg text-sm">
          <svg className="w-4 h-4 animate-spin text-primary-400" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <span>正在索引 ({indexingProgress.current}/{indexingProgress.total}) 文件...</span>
          <button
            onClick={handleCancelIndexing}
            className="ml-1 px-2 py-0.5 text-xs bg-slate-600 hover:bg-slate-500 rounded transition-colors cursor-pointer"
          >
            取消
          </button>
        </div>
      )}

      {/* Toast notification */}
      {toast && !indexingProgress && (
        <div
          className={`absolute bottom-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-lg shadow-lg text-sm ${
            toast.type === 'error'
              ? 'bg-red-600 text-white'
              : toast.type === 'success'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-800 dark:bg-slate-700 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  )
}
