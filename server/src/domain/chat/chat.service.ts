import { ChatOpenAI } from '@langchain/openai'
import { HumanMessage, AIMessage, SystemMessage, ToolMessage, BaseMessage } from '@langchain/core/messages'
import type { AIMessageChunk } from '@langchain/core/messages'
import type { StructuredTool } from '@langchain/core/tools'
import { knowledgeService } from '../knowledge/knowledge.service.js'
import { executionService } from '../execution/execution.service.js'
import { debugLog } from '../../shared/debug-logger.js'

export interface ChatConfig {
  apiKey: string
  baseUrl: string
  model: string
  maxTokens: number
  temperature: number
}

export interface ChatMessage {
  role: string
  content: string
}

export interface Citation {
  filename: string
  chunkText: string
  page: number | null
  chunkIndex: number
}

export interface RagOptions {
  enabled: boolean
  sessionId: string
}

export interface ImageAttachment {
  name: string
  content: string  // base64 data URL
}

// ── RAG context injection helper ────────────────────────────────────────────

/**
 * Retrieves relevant knowledge chunks and injects them as a system message.
 * Mutates lcMessages in place. Returns any citations found.
 */
async function injectRagContext(
  lcMessages: BaseMessage[],
  query: string,
  onRagTimeout?: () => void,
): Promise<Citation[]> {
  const citations: Citation[] = []
  try {
    const { knowledgeRepository } = await import('../knowledge/knowledge.repository.js')
    const indexedDocs = knowledgeRepository.findAll().filter((d) => d.status === 'indexed')
    if (indexedDocs.length === 0) return citations

    const chunks = await Promise.race([
      knowledgeService.retrieve(query, 5),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('RAG timeout')), 8000)
      ),
    ])

    if (chunks.length > 0) {
      const seen = new Set<string>()
      const contextParts: string[] = []
      const MAX_CHUNK_CHARS = 500
      const MAX_TOTAL_CHARS = 2000

      for (const chunk of chunks) {
        const truncated = chunk.chunkText.length > MAX_CHUNK_CHARS
          ? chunk.chunkText.slice(0, MAX_CHUNK_CHARS) + '…'
          : chunk.chunkText
        const totalSoFar = contextParts.reduce((s, p) => s + p.length, 0)
        if (totalSoFar + truncated.length > MAX_TOTAL_CHARS) break
        contextParts.push(truncated)
        if (!seen.has(chunk.source)) {
          seen.add(chunk.source)
          citations.push({
            filename: chunk.source,
            chunkText: truncated,
            page: chunk.page,
            chunkIndex: chunk.chunkIndex,
          })
        }
      }

      const ragContext = `以下是从本地知识库中检索到的相关内容。请基于这些内容回答用户问题：

## 使用指南
- 优先引用知识库内容，可补充你的通用知识
- 引用时标注来源（如：根据[文件名]...）
- 知识库内容与你的知识冲突时，以知识库为准并说明
- 知识库未覆盖的部分，明确告知用户

---
${contextParts.join('\n\n---\n\n')}`
      console.log(`[RAG] injecting context: ${ragContext.length} chars, ${contextParts.length} chunks`)
      if (lcMessages.length > 0 && lcMessages[0] instanceof SystemMessage) {
        const existing = lcMessages[0].content as string
        lcMessages[0] = new SystemMessage(`${existing}\n\n${ragContext}`)
      } else {
        lcMessages.unshift(new SystemMessage(ragContext))
      }
    }
  } catch (err: any) {
    if (err?.message === 'RAG timeout') {
      console.warn('[RAG] retrieval timed out (>8s), skipping knowledge base')
      onRagTimeout?.()
      const timeoutNotice = '【系统提示】知识库检索超时，已跳过。请直接根据你的通用知识回答用户问题。如需引用特定文档内容，请建议用户稍后重试。'
      if (lcMessages.length > 0 && lcMessages[0] instanceof SystemMessage) {
        const existing = lcMessages[0].content as string
        lcMessages[0] = new SystemMessage(`${existing}\n\n${timeoutNotice}`)
      } else {
        lcMessages.unshift(new SystemMessage(timeoutNotice))
      }
    } else {
      console.error('[RAG] retrieval failed, continuing without context:', err)
    }
  }
  return citations
}

export async function streamChat(
  messages: ChatMessage[],
  config: ChatConfig,
  onChunk: (chunk: string) => void,
  signal: AbortSignal,
  ragOptions?: RagOptions,
  onRagTimeout?: () => void,
  imageAttachments?: ImageAttachment[],
): Promise<{ citations: Citation[] }> {
  const citations: Citation[] = []

  const lcMessages: BaseMessage[] = messages.map((m, i) => {
    if (m.role === 'system') return new SystemMessage(m.content)
    if (m.role === 'assistant') return new AIMessage(m.content)
    // Attach images to the last user message
    if (m.role === 'user' && imageAttachments?.length && i === messages.map(msg => msg.role).lastIndexOf('user')) {
      const content: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
        { type: 'text', text: m.content },
        ...imageAttachments.map(img => ({
          type: 'image_url' as const,
          image_url: { url: img.content },
        })),
      ]
      return new HumanMessage({ content })
    }
    return new HumanMessage(m.content)
  })

  // RAG: retrieve context and inject as SystemMessage before conversation
  if (ragOptions?.enabled) {
    const userMessage = messages.filter((m) => m.role === 'user').at(-1)?.content ?? ''
    const ragCitations = await injectRagContext(lcMessages, userMessage, onRagTimeout)
    citations.push(...ragCitations)
  }

  // maxTokens: 0 or undefined means "no limit" — don't pass 0 to the API
  const maxTokens = config.maxTokens && config.maxTokens > 0 ? config.maxTokens : undefined
  // clamp temperature to [0, 1] — some providers (e.g. Doubao, DeepSeek) reject values > 1
  const temperature = Math.min(Math.max(config.temperature ?? 0.7, 0), 1)

  const llm = new ChatOpenAI({
    apiKey: config.apiKey,
    model: config.model,
    maxTokens,
    temperature,
    configuration: { baseURL: config.baseUrl },
    streaming: true,
  })

  console.log(`[chat] starting LLM stream — model: ${config.model}, messages: ${lcMessages.length}, maxTokens: ${maxTokens ?? 'unlimited'}`)
  debugLog('LLM/request', `model=${config.model} temperature=${temperature} maxTokens=${maxTokens ?? 'unlimited'}`, {
    messages: lcMessages.map((m) => ({ role: m._getType(), content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) })),
  })

  let fullText = ''
  const stream = await llm.stream(lcMessages, { signal })
  for await (const chunk of stream) {
    const text = chunk.content
    if (typeof text === 'string' && text) {
      onChunk(text)
      fullText += text
    }
  }

  debugLog('LLM/response', `length=${fullText.length}`, { response: fullText })

  return { citations }
}

// --- Tool-Calling SSE Event Types ---

export interface ToolCallEvent {
  toolName: string
  params: Record<string, unknown>
}

export interface ToolResultEvent {
  toolName: string
  status: string
  duration: number
}

export interface ConfirmationEvent {
  executionId: string
  toolName: string
  params: Record<string, unknown>
  sandboxWarning?: string
  previewMarkdown?: string
}

// Maximum tool-calling iterations to prevent infinite loops
const MAX_TOOL_ITERATIONS = 10

/**
 * Stream chat with tool-calling support using LangChain's bindTools.
 * Uses automatic tool schema binding but manual execution loop for confirmation control.
 */
export async function streamChatWithTools(
  messages: ChatMessage[],
  config: ChatConfig,
  tools: StructuredTool[],
  sessionId: string,
  onChunk: (chunk: string) => void,
  onToolCall: (call: ToolCallEvent) => void,
  onToolResult: (result: ToolResultEvent) => void,
  onConfirmationRequired: (event: ConfirmationEvent) => void,
  signal: AbortSignal,
  ragOptions?: RagOptions,
  onRagTimeout?: () => void,
  directTools?: Map<string, StructuredTool>,
  imageAttachments?: ImageAttachment[],
): Promise<{ citations: Citation[] }> {
  const citations: Citation[] = []

  // Build LangChain messages (same logic as streamChat)
  const lcMessages: BaseMessage[] = messages.map((m, i) => {
    if (m.role === 'system') return new SystemMessage(m.content)
    if (m.role === 'assistant') return new AIMessage(m.content)
    // Attach images to the last user message
    if (m.role === 'user' && imageAttachments?.length && i === messages.map(msg => msg.role).lastIndexOf('user')) {
      const content: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
        { type: 'text', text: m.content },
        ...imageAttachments.map(img => ({
          type: 'image_url' as const,
          image_url: { url: img.content },
        })),
      ]
      return new HumanMessage({ content })
    }
    return new HumanMessage(m.content)
  })

  // RAG context injection
  if (ragOptions?.enabled) {
    const userMessage = messages.filter((m) => m.role === 'user').at(-1)?.content ?? ''
    const ragCitations = await injectRagContext(lcMessages, userMessage, onRagTimeout)
    citations.push(...ragCitations)
  }

  // Create LLM instance
  const maxTokens = config.maxTokens && config.maxTokens > 0 ? config.maxTokens : undefined
  const temperature = Math.min(Math.max(config.temperature ?? 0.7, 0), 1)

  const llm = new ChatOpenAI({
    apiKey: config.apiKey,
    model: config.model,
    maxTokens,
    temperature,
    configuration: { baseURL: config.baseUrl },
    streaming: true,
  })

  // Bind tools to LLM using LangChain's bindTools (automatic schema conversion)
  const allTools = directTools ? [...tools, ...directTools.values()] : tools
  const boundLlm = allTools.length > 0 ? llm.bindTools(allTools) : llm

  console.log(`[agent] starting tool-calling stream — model: ${config.model}, tools: ${allTools.length}, messages: ${lcMessages.length}`)
  debugLog('LLM/request', `model=${config.model} temperature=${temperature} maxTokens=${maxTokens ?? 'unlimited'} tools=${allTools.map((t) => t.name).join(',')}`, {
    messages: lcMessages.map((m) => ({ role: m._getType(), content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content) })),
  })

  // Manual tool-calling loop for confirmation control
  for (let iteration = 0; iteration < MAX_TOOL_ITERATIONS; iteration++) {
    if (signal.aborted) break

    // Collect the full response by streaming chunks
    let fullResponse: AIMessageChunk | null = null
    let fullText = ''
    const stream = await boundLlm.stream(lcMessages, { signal })

    for await (const chunk of stream) {
      if (signal.aborted) break

      // Stream text content to the client
      const text = chunk.content
      if (typeof text === 'string' && text) {
        onChunk(text)
        fullText += text
      }

      // Accumulate the full response for tool_calls detection
      if (!fullResponse) {
        fullResponse = chunk
      } else {
        fullResponse = fullResponse.concat(chunk)
      }
    }

    if (signal.aborted || !fullResponse) break

    // Check if the LLM wants to call tools
    const toolCalls = fullResponse.tool_calls
    if (!toolCalls || toolCalls.length === 0) {
      // No tool calls — LLM finished with a text response
      console.log(`[agent] iteration ${iteration + 1}: no tool calls, finishing`)
      debugLog('LLM/response', `iteration=${iteration + 1} length=${fullText.length}`, { response: fullText })
      break
    }

    debugLog('LLM/response', `iteration=${iteration + 1} tool_calls=${toolCalls.length}`, {
      text: fullText || undefined,
      tool_calls: toolCalls.map((tc) => ({ name: tc.name, args: tc.args })),
    })

    // Add the assistant message (with tool_calls) to the conversation
    lcMessages.push(fullResponse)

    // Process each tool call
    for (const tc of toolCalls) {
      if (signal.aborted) break

      const toolName = tc.name
      const toolArgs = (tc.args ?? {}) as Record<string, unknown>
      const toolCallId = tc.id ?? `call_${Date.now()}`

      console.log(`[agent] iteration ${iteration + 1}: tool_call: ${toolName}`, toolArgs)
      debugLog('tool/call', `${toolName}`, toolArgs)
      onToolCall({ toolName, params: toolArgs })

      const start = Date.now()

      // Direct tools (e.g. skill wrappers) bypass executionService — no sandbox/quota checks needed
      const directTool = directTools?.get(toolName)
      if (directTool) {
        try {
          const result = await directTool.invoke(toolArgs)
          const duration = Date.now() - start
          debugLog('tool/result', `${toolName} status=success duration=${duration}ms`, { result })
          onToolResult({ toolName, status: 'success', duration })
          lcMessages.push(new ToolMessage({
            tool_call_id: toolCallId,
            content: typeof result === 'string' ? result : JSON.stringify(result),
          }))
        } catch (err: any) {
          const duration = Date.now() - start
          const errorMessage = err?.message ?? String(err)
          console.error(`[agent] tool error (direct): ${toolName}`, errorMessage)
          debugLog('tool/result', `${toolName} status=failed duration=${duration}ms`, { error: errorMessage })
          onToolResult({ toolName, status: 'failed', duration })
          lcMessages.push(new ToolMessage({
            tool_call_id: toolCallId,
            content: JSON.stringify({ error: true, message: errorMessage }),
          }))
        }
        continue
      }

      // Execute via executionService (handles permission checks, logging, confirmation)
      try {
        const execResult = await executionService.executeTool(sessionId, toolName, toolArgs, signal)

        if (execResult.needsConfirmation) {
          // Sensitive tool — emit confirmation_required and stop the loop.
          // The confirmation flow continues via POST /api/executions/:id/confirm
          console.log(`[agent] tool ${toolName} requires confirmation, pausing agent`)
          debugLog('tool/confirmation', `${toolName} requires user confirmation`, toolArgs)
          onConfirmationRequired({
            executionId: execResult.id,
            toolName,
            params: toolArgs,
            sandboxWarning: execResult.sandboxWarning,
            previewMarkdown: execResult.previewMarkdown,
          })

          // Add a placeholder ToolMessage so the conversation state is consistent
          lcMessages.push(new ToolMessage({
            tool_call_id: toolCallId,
            content: JSON.stringify({ status: 'confirmation_required', executionId: execResult.id }),
          }))

          return { citations }
        }

        // Tool executed successfully — emit result and inject into conversation
        const duration = Date.now() - start
        const resultStr = typeof execResult.result === 'string'
          ? execResult.result
          : JSON.stringify(execResult.result ?? { success: true })

        debugLog('tool/result', `${toolName} status=success duration=${duration}ms`, { result: execResult.result })
        onToolResult({ toolName, status: 'success', duration })

        lcMessages.push(new ToolMessage({
          tool_call_id: toolCallId,
          content: resultStr,
        }))
      } catch (err: any) {
        const duration = Date.now() - start
        const errorMessage = err?.message ?? String(err)

        console.error(`[agent] tool error: ${toolName}`, errorMessage)
        debugLog('tool/result', `${toolName} status=failed duration=${duration}ms`, { error: errorMessage })
        onToolResult({ toolName, status: 'failed', duration })

        lcMessages.push(new ToolMessage({
          tool_call_id: toolCallId,
          content: JSON.stringify({ error: true, message: errorMessage }),
        }))
      }
    }

    // Loop back — the LLM will see the tool results and continue generating
    console.log(`[agent] iteration ${iteration + 1} complete, continuing with tool results`)
  }

  return { citations }
}
