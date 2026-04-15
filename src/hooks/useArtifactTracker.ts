import { useEffect, useRef } from 'react'
import { useExecutionStore } from '../stores/executionStore'
import { useSessionStore } from '../stores/sessionStore'
import { useArtifactStore, makeArtifact } from '../stores/artifactStore'
import { useUIStore } from '../stores/uiStore'

/**
 * Watches executionStore for completed write_file tool executions and
 * registers them in artifactStore for the current session.
 */
export function useArtifactTracker() {
  const { executions } = useExecutionStore()
  const { activeSessionId } = useSessionStore()
  const { addArtifact } = useArtifactStore()
  const { setArtifactSidebarOpen } = useUIStore()

  // Track which execution IDs we've already processed so we don't add duplicates
  const seenIds = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!activeSessionId) return
    const sessionExecutions = executions[activeSessionId] ?? []

    for (const exec of sessionExecutions) {
      if (seenIds.current.has(exec.id)) continue
      if (exec.toolName !== 'write_file') continue
      if (exec.resultStatus !== 'success') continue

      seenIds.current.add(exec.id)

      try {
        const params = JSON.parse(exec.parametersJson ?? '{}')
        const path: string = params.path ?? params.file_path ?? params.filename ?? ''
        const content: string | undefined = params.content ?? params.text ?? undefined

        if (path) {
          addArtifact(activeSessionId, makeArtifact(activeSessionId, path, content))
          setArtifactSidebarOpen(true)
        }
      } catch {
        // ignore parse errors
      }
    }
  }, [executions, activeSessionId])
}
