/**
 * Shared SSE stream parser for chat streaming.
 * Extracted to eliminate ~100 lines of duplicate logic between
 * sendMessage() and resumeAfterToolResult() in sessionStore.
 */

export interface SSEHandlers {
  onChunk: (chunk: string) => void
  onRagTimeout?: () => void
  onDone: (citations: unknown[]) => Promise<void>
  onError: (errorMsg: string) => Promise<void>
  onToolCall: (data: { executionId: string; toolName: string; params: unknown }) => void
  onConfirmationRequired: (data: {
    executionId: string
    toolName: string
    params: unknown
    previewMarkdown: string
  }) => void
  onToolResult: (data: {
    executionId: string
    status: string
    durationMs: number
    error?: string
  }) => void
  onMemoryUsed?: (memories: Array<{ id: string; content: string; category: string }>) => void
}

export async function parseSSEStream(response: Response, handlers: SSEHandlers): Promise<void> {
  const reader = response.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  outer: while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n\n')
    buffer = parts.pop() ?? ''
    for (const part of parts) {
      let eventType = ''
      let dataStr = ''
      for (const line of part.split('\n')) {
        if (line.startsWith('event:')) eventType = line.slice(6).trim()
        else if (line.startsWith('data:')) dataStr = line.slice(5).trim()
      }
      if (!eventType || !dataStr) continue
      try {
        const data = JSON.parse(dataStr)
        if (eventType === 'chunk') {
          handlers.onChunk(data.chunk)
        } else if (eventType === 'rag_timeout') {
          handlers.onRagTimeout?.()
        } else if (eventType === 'done') {
          await handlers.onDone(data.citations ?? [])
          break outer
        } else if (eventType === 'error') {
          await handlers.onError(data.error)
          break outer
        } else if (eventType === 'tool_call') {
          handlers.onToolCall(data)
        } else if (eventType === 'confirmation_required') {
          handlers.onConfirmationRequired(data)
        } else if (eventType === 'tool_result') {
          handlers.onToolResult(data)
        } else if (eventType === 'memory_used') {
          handlers.onMemoryUsed?.(data.memories ?? [])
        }
      } catch {
        /* skip malformed SSE frames */
      }
    }
  }
}
