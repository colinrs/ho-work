import { Router } from 'express'
import path from 'path'
import { streamChat, streamChatWithTools } from './chat.service.js'
import type { ChatConfig, ChatMessage, RagOptions } from './chat.service.js'
import { systemPromptService } from '../system-prompt/system-prompt.service.js'
import { settingService } from '../setting/setting.service.js'
import { executionService } from '../execution/execution.service.js'
import { toolService } from '../tool/tool.service.js'
import { skillRepository } from '../skill/skill.repository.js'
import { skillsToDirectTools } from '../skill/skill.service.js'
import { matchSkills } from '../skill/skill.matcher.js'
import { sandboxService } from '../sandbox/sandbox.service.js'
import { mcpService } from '../mcp/mcp.service.js'
import type { StructuredTool } from '@langchain/core/tools'
import { memoryService } from '../memory/memory.service.js'

// ── Helper: slash command handling (/remember, /forget) ───────────────────────

async function handleSlashCommand(
  content: string,
  sessionId: string,
  memEnabled: boolean,
  send: (event: string, data: unknown) => void,
): Promise<boolean> {
  const remMatch = content.match(/^\/remember\s+(.+)/is)
  if (remMatch) {
    if (!memEnabled) {
      send('chunk', { chunk: '记忆功能已关闭，请在设置中开启' })
      send('done', { citations: [] })
      return true
    }
    const text = remMatch[1].trim().slice(0, 500)
    if (!text) {
      send('chunk', { chunk: '请输入要记住的内容' })
      send('done', { citations: [] })
      return true
    }
    await memoryService.store(text, 'fact', sessionId).catch(() => {})
    send('chunk', { chunk: `已记住：${text}` })
    send('done', { citations: [] })
    return true
  }

  const forgetMatch = content.match(/^\/forget\s+(.+)/is)
  if (forgetMatch) {
    if (!memEnabled) {
      send('chunk', { chunk: '记忆功能已关闭，请在设置中开启' })
      send('done', { citations: [] })
      return true
    }
    const query = forgetMatch[1].trim().slice(0, 500)
    if (!query) {
      send('chunk', { chunk: '请输入要忘记的内容' })
      send('done', { citations: [] })
      return true
    }
    const candidates = await memoryService.retrieve(query, 1).catch(() => [])
    if (candidates[0]) {
      await memoryService.delete(candidates[0].id).catch(() => {})
      send('chunk', { chunk: `已忘记：${candidates[0].content}` })
    } else {
      send('chunk', { chunk: '未找到相关记忆' })
    }
    send('done', { citations: [] })
    return true
  }

  return false
}

// ── Helper: build enriched message list ──────────────────────────────────────
// Merges system prompt sources, injects memories, processes attachments.
// MT4: validates workDir is absolute before registering it in the sandbox.

async function buildEnrichedMessages(
  messages: ChatMessage[],
  sessionId: string | undefined,
  opts: {
    skillId?: string
    workDir?: string
    attachments?: Array<{ name: string; type: 'image' | 'text'; content: string }>
    memEnabled: boolean
  },
): Promise<{
  enrichedMessages: ChatMessage[]
  imageAttachments: Array<{ name: string; content: string }>
  usedMemories: Array<{ id: string; content: string; category: string }>
}> {
  const { skillId, workDir, attachments, memEnabled } = opts
  const systemParts: string[] = []

  // 1. Skill personaPrompt (highest priority)
  if (skillId) {
    const skill = skillRepository.findById(skillId)
    if (skill?.personaPrompt) systemParts.push(skill.personaPrompt)
  }

  // 2. Session / folder / global system prompt
  const baseMessages = sessionId ? systemPromptService.inject(messages, sessionId) : [...messages]
  const existingSystem = baseMessages[0]?.role === 'system' ? baseMessages.shift()!.content : null
  if (existingSystem) systemParts.push(existingSystem)

  // 3. Working directory context
  // Only register as a sandbox workDir if the path is absolute — rejects path traversal attempts.
  if (workDir && sessionId) {
    if (path.isAbsolute(workDir)) {
      sandboxService.setActiveWorkDir(sessionId, workDir)
      systemParts.push(`【工作目录】${workDir}\n所有文件路径操作默认基于此目录。使用相对路径时自动解析为此目录下的路径。禁止访问此目录之外的位置。`)
    } else {
      console.warn(`[chat] rejected non-absolute workDir: "${workDir}"`)
    }
  }

  // 4. Memory injection (500ms timeout, silent on failure)
  let usedMemories: Array<{ id: string; content: string; category: string }> = []
  if (sessionId && memEnabled) {
    const lastUserMsg = messages.filter(m => m.role === 'user').at(-1)?.content ?? ''
    const retrieved = await Promise.race([
      memoryService.retrieve(lastUserMsg, 5),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 500)),
    ]).catch(() => null)
    if (retrieved && retrieved.length > 0) {
      usedMemories = retrieved.map(m => ({ id: m.id, content: m.content, category: m.category }))
      systemParts.push('【用户相关记忆】\n以下是系统记录的用户偏好和历史信息，请自然地融入回答中（无需逐条引用）：\n' + retrieved.map(m => `- [${m.category}] ${m.content}`).join('\n'))
    }
  }

  // Assemble final message list: one merged system message + conversation
  // (many providers reject requests with multiple system messages)
  let enrichedMessages: ChatMessage[] = baseMessages
  if (systemParts.length > 0) {
    enrichedMessages = [{ role: 'system', content: systemParts.join('\n\n') }, ...baseMessages]
  }

  // 5. Inject text attachments; collect image attachments separately
  const imageAttachments: Array<{ name: string; content: string }> = []
  if (attachments && attachments.length > 0) {
    const lastUserIdx = enrichedMessages.map(m => m.role).lastIndexOf('user')
    if (lastUserIdx >= 0) {
      const textParts: string[] = []
      for (const att of attachments) {
        if (att.type === 'text') {
          textParts.push(`[文件: ${att.name}]\n${att.content}`)
        } else if (att.type === 'image') {
          imageAttachments.push({ name: att.name, content: att.content })
        }
      }
      if (textParts.length > 0) {
        enrichedMessages[lastUserIdx] = {
          ...enrichedMessages[lastUserIdx],
          content: enrichedMessages[lastUserIdx].content + '\n\n' + textParts.join('\n\n'),
        }
      }
    }
  }

  return { enrichedMessages, imageAttachments, usedMemories }
}

// ── Helper: build direct tool map (skill wrappers + MCP tools) ────────────────

function buildDirectTools(
  skillId: string | undefined,
  enrichedMessages: ChatMessage[],
  sessionId: string,
  config: ChatConfig,
  signal: AbortSignal,
  send: (event: string, data: unknown) => void,
): Map<string, StructuredTool> | undefined {
  let directTools: Map<string, StructuredTool> | undefined

  // Auto-match skills by keyword when no explicit skillId was provided
  if (!skillId) {
    const allSkills = skillRepository.findAll()
    if (allSkills.length > 0) {
      const lastUserMsg = [...enrichedMessages].reverse().find(m => m.role === 'user')?.content ?? ''
      const matched = matchSkills(allSkills, lastUserMsg, 5)
      if (matched.length > 0) {
        directTools = skillsToDirectTools(
          matched, config, sessionId,
          (chunk) => send('chunk', { chunk }),
          (call) => send('tool_call', call),
          (result) => send('tool_result', result),
          (event) => send('confirmation_required', event),
          signal,
        )
      }
    }
  }

  // Merge running MCP tools
  const mcpTools = mcpService.getAllRunningTools()
  if (mcpTools.length > 0) {
    if (!directTools) directTools = new Map()
    for (const t of mcpTools) directTools.set(t.name, t)
  }

  return directTools
}

// ── Route ─────────────────────────────────────────────────────────────────────

export const chatRouter = Router()

chatRouter.post('/stream', async (req, res) => {
  const { messages, config, useRag, sessionId, useTools, skillId, attachments, workDir } = req.body as {
    messages: ChatMessage[]
    config: ChatConfig
    useRag?: boolean
    sessionId?: string
    useTools?: boolean
    skillId?: string
    attachments?: Array<{ name: string; type: 'image' | 'text'; content: string }>
    workDir?: string
  }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = (event: string, data: unknown) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

  const controller = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) controller.abort()
    if (sessionId) {
      executionService.abortAll(sessionId)
      sandboxService.clearActiveWorkDir(sessionId)
    }
  })

  const memoryEnabled = settingService.get('memory_enabled') !== 'false'
  const lastUserContent = (messages.at(-1)?.role === 'user' ? messages.at(-1)!.content : '').trim()

  // Slash commands short-circuit the normal chat flow
  if (sessionId && await handleSlashCommand(lastUserContent, sessionId, memoryEnabled, send)) {
    return res.end()
  }

  const ragOptions: RagOptions | undefined =
    useRag && sessionId && settingService.get('rag_enabled') !== 'false'
      ? { enabled: true, sessionId }
      : undefined

  const { enrichedMessages, imageAttachments, usedMemories } = await buildEnrichedMessages(
    messages, sessionId, { skillId, workDir, attachments, memEnabled: memoryEnabled },
  )

  if (usedMemories.length > 0) {
    send('memory_used', { memories: usedMemories })
  }

  try {
    if (useTools && sessionId) {
      const tools = toolService.toLangChainTools()
      const directTools = buildDirectTools(skillId, enrichedMessages, sessionId, config, controller.signal, send)
      const { citations } = await streamChatWithTools(
        enrichedMessages, config, tools, sessionId,
        (chunk) => send('chunk', { chunk }),
        (call) => send('tool_call', call),
        (result) => send('tool_result', result),
        (event) => send('confirmation_required', event),
        controller.signal,
        ragOptions,
        () => send('rag_timeout', {}),
        directTools,
        imageAttachments.length > 0 ? imageAttachments : undefined,
      )
      send('done', { citations })
    } else {
      const { citations } = await streamChat(
        enrichedMessages, config,
        (chunk) => send('chunk', { chunk }),
        controller.signal,
        ragOptions,
        () => send('rag_timeout', {}),
        imageAttachments.length > 0 ? imageAttachments : undefined,
      )
      send('done', { citations })
    }
  } catch (e: any) {
    if (e.name !== 'AbortError') {
      const msg = e.status === 401 ? 'API Key 无效，请检查配置'
        : e.status === 429 ? '请求频率超限，请稍后重试'
        : e.message ?? '请求失败'
      send('error', { error: msg })
    }
  }

  res.end()
})
