import { StructuredTool } from '@langchain/core/tools'
import { executionRepository } from './execution.repository.js'
import { toolService } from '../tool/tool.service.js'
import { fileSystemService } from '../file-system/file-system.service.js'
import { browserService } from '../browser/browser.service.js'
import { webSearchService } from '../web-search/web-search.service.js'
import { copilotService } from '../copilot/copilot.service.js'
import { sandboxService } from '../sandbox/sandbox.service.js'
import { subscriptionService } from '../subscription/subscription.service.js'
import type { ToolExecution } from './execution.entity.js'
import { debugLog } from '../../shared/debug-logger.js'
import { settingService } from '../setting/setting.service.js'

function getToolPermission(sensitivity: 'write' | 'execute', toolName?: string): 'auto' | 'confirm' {
  if (toolName) {
    const override = settingService.get(`tool_permission_override_${toolName}`)
    if (override === 'auto' || override === 'confirm') return override
  }
  return settingService.get(`tool_permission_${sensitivity}`) === 'auto' ? 'auto' : 'confirm'
}

// AbortController management: Map<sessionId, Set<AbortController>>
const activeControllers = new Map<string, Set<AbortController>>()

function trackController(sessionId: string, controller: AbortController): void {
  let set = activeControllers.get(sessionId)
  if (!set) {
    set = new Set()
    activeControllers.set(sessionId, set)
  }
  set.add(controller)
}

function untrackController(sessionId: string, controller: AbortController): void {
  const set = activeControllers.get(sessionId)
  if (set) {
    set.delete(controller)
    if (set.size === 0) activeControllers.delete(sessionId)
  }
}

// ── Tool Registry ───────────────────────────────────────────────

/** Collect all LangChain StructuredTool instances from every domain */
function getAllToolInstances(): StructuredTool[] {
  return [
    ...fileSystemService.getTools(),
    ...browserService.getTools('__registry__'),
    ...webSearchService.getTools(),
    ...copilotService.getTools(),
  ]
}

/** Find a StructuredTool instance by name */
function getToolInstance(toolName: string): StructuredTool | null {
  return getAllToolInstances().find(t => t.name === toolName) ?? null
}

// ── Sandbox permission routing ──────────────────────────────────

const FILE_TOOLS = new Set([
  'read_file', 'write_file', 'list_dir', 'move_file',
  'rename_file', 'create_folder', 'delete_file', 'batch_rename',
])

const BROWSER_TOOLS = new Set([
  'open_url', 'navigate_to', 'click_selector',
  'type_text', 'extract_text', 'submit_form', 'get_current_url',
])

/**
 * Run sandbox permission checks based on tool category.
 * Returns an error message string if blocked, or null if allowed.
 */
function checkSandboxPermission(
  toolName: string,
  params: Record<string, unknown>,
): string | null {
  if (FILE_TOOLS.has(toolName)) {
    // File-system tools: check path(s)
    const filePath = (params.path ?? params.source) as string | undefined
    if (filePath) {
      const check = sandboxService.checkFilePath(filePath)
      if (!check.allowed) return check.message!
    }
    // For move_file also check destination
    if (toolName === 'move_file' && params.destination) {
      const check = sandboxService.checkFilePath(params.destination as string)
      if (!check.allowed) return check.message!
    }
    // For batch_rename check each file path
    if (toolName === 'batch_rename' && Array.isArray(params.files)) {
      for (const f of params.files as Array<{ path: string }>) {
        const check = sandboxService.checkFilePath(f.path)
        if (!check.allowed) return check.message!
      }
    }
  } else if (BROWSER_TOOLS.has(toolName)) {
    // Browser tools: check URL/domain
    const url = params.url as string | undefined
    if (url) {
      const check = sandboxService.checkDomain(url)
      if (!check.allowed && !check.needsConfirmation) {
        return `域名未授权：${check.domain}`
      }
      // needsConfirmation is handled by the sensitivity flow
    }
  } else if (toolName === 'read_editor_context' || toolName === 'insert_suggestion') {
    // Copilot tools: check app permission
    const appName = params.appName as string | undefined
    if (appName && !sandboxService.checkApp(appName)) {
      return `应用 "${appName}" 未授权，请在设置中添加 App 权限`
    }
  }

  return null
}

// ── Invoke a tool instance ──────────────────────────────────────

async function invokeTool(
  toolName: string,
  params: Record<string, unknown>,
  signal: AbortSignal,
  sessionId?: string,
): Promise<unknown> {
  const toolInstance = getToolInstance(toolName)
  if (!toolInstance) {
    throw new Error(`工具实例 "${toolName}" 未找到`)
  }

  if (signal.aborted) throw new Error('aborted')

  // Browser tools require sessionId to find/create the correct Playwright instance.
  // The LLM never knows the actual sessionId, so we inject it here from the execution context.
  const enrichedParams = BROWSER_TOOLS.has(toolName) && sessionId
    ? { ...params, sessionId }
    : params

  const result = await toolInstance.invoke(enrichedParams)
  return result
}

// ── Execution Service ───────────────────────────────────────────

export const executionService = {
  /**
   * 核心执行入口：工具解析 → 配额检查 → 沙盒权限 → 确认（如需）→ 调用 → 日志
   */
  async executeTool(
    sessionId: string,
    toolName: string,
    params: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<{ id: string; result?: unknown; needsConfirmation?: boolean; sandboxWarning?: string; previewMarkdown?: string }> {
    // 1. Resolve tool from registry
    const tool = toolService.getByName(toolName)
    if (!tool) {
      return { id: '', result: { error: true, message: `工具 "${toolName}" 未找到` } }
    }

    // 2. Check subscription quota
    const quota = subscriptionService.checkQuota(sessionId)
    if (!quota.allowed) {
      return { id: '', result: { error: true, message: quota.message } }
    }

    // 3. Check sandbox permissions (only block read tools immediately;
    //    write/execute tools go through confirmation first, then the tool's
    //    own _call() re-checks permissions before actually executing)
    if (tool.sensitivity === 'read') {
      const sandboxErr = checkSandboxPermission(toolName, params)
      if (sandboxErr) {
        return { id: '', result: { error: true, message: sandboxErr } }
      }
    }

    const parametersJson = JSON.stringify(params)

    // 4. If sensitivity is 'write' or 'execute', require confirmation
    //    Exception: browser URL tools whose domain is already permitted skip the dialog
    if (tool.sensitivity === 'write' || tool.sensitivity === 'execute') {
      const perm = getToolPermission(tool.sensitivity, toolName)
      if (perm === 'confirm') {
        const sandboxErr = checkSandboxPermission(toolName, params)
        const isUrlTool = toolName === 'open_url' || toolName === 'navigate_to'
        const domainAlreadyPermitted = isUrlTool && !sandboxErr && !!params.url &&
          sandboxService.checkDomain(params.url as string).allowed

        if (!domainAlreadyPermitted) {
          // Generate a human-readable preview for browser URL navigation dialogs
          let previewMarkdown: string | undefined
          if (isUrlTool && params.url) {
            const url = params.url as string
            let hostname = url
            try { hostname = new URL(url).hostname } catch { /* keep raw url */ }
            previewMarkdown = `**访问网页**: \`${hostname}\`\n\n该域名首次被访问，请确认是否允许浏览器导航到：\n\n> ${url}\n\n确认后该域名将被永久记住，下次访问无需再次确认。`
          }

          const record = executionRepository.create({
            sessionId,
            toolName,
            parametersJson,
            resultStatus: 'pending',
            errorMessage: sandboxErr ?? null,
            durationMs: null,
          })
          return { id: record.id, needsConfirmation: true, sandboxWarning: sandboxErr ?? undefined, previewMarkdown }
        }
        // Domain already permitted — fall through to immediate execution (step 5)
      }
      // if perm === 'auto': fall through to immediate execution below
    }

    // 5. For 'read' tools, execute immediately
    const record = executionRepository.create({
      sessionId,
      toolName,
      parametersJson,
      resultStatus: 'running',
      errorMessage: null,
      durationMs: null,
    })

    const controller = new AbortController()
    trackController(sessionId, controller)

    const start = Date.now()
    try {
      if (signal.aborted || controller.signal.aborted) {
        throw new Error('aborted')
      }

      const result = await invokeTool(toolName, params, signal, sessionId)
      const durationMs = Date.now() - start

      executionRepository.updateStatus(record.id, 'success', { durationMs })
      return { id: record.id, result }
    } catch (err: any) {
      const durationMs = Date.now() - start
      const errorMessage = err?.message ?? String(err)

      if (errorMessage === 'aborted' || signal.aborted) {
        executionRepository.updateStatus(record.id, 'aborted', { durationMs })
      } else {
        executionRepository.updateStatus(record.id, 'failed', { errorMessage, durationMs })
      }

      return { id: record.id, result: { error: true, message: errorMessage } }
    } finally {
      untrackController(sessionId, controller)
    }
  },

  async confirmExecution(executionId: string, signal: AbortSignal): Promise<unknown> {
    // Look up the execution record to get toolName and params
    const record = executionRepository.findById(executionId)
    if (!record) {
      return { error: true, message: `执行记录 "${executionId}" 未找到` }
    }

    executionRepository.updateStatus(executionId, 'confirmed')
    executionRepository.updateStatus(executionId, 'running')

    const controller = new AbortController()
    trackController(record.sessionId, controller)

    const start = Date.now()
    try {
      if (signal.aborted || controller.signal.aborted) {
        throw new Error('aborted')
      }

      const params = JSON.parse(record.parametersJson || '{}')
      debugLog('tool/confirmed', `${record.toolName} user confirmed, executing`, params)
      const result = await invokeTool(record.toolName, params, signal, record.sessionId)
      const durationMs = Date.now() - start

      // Auto-permit the domain after user explicitly confirms a browser URL navigation
      if ((record.toolName === 'open_url' || record.toolName === 'navigate_to') && params.url) {
        try {
          const { hostname } = new URL(params.url as string)
          sandboxService.addDomainPermission(hostname.toLowerCase())
          console.log(`[execution] auto-permitted domain: ${hostname}`)
        } catch { /* invalid URL — ignore */ }
      }

      debugLog('tool/result', `${record.toolName} status=success duration=${durationMs}ms`, { result })
      executionRepository.updateStatus(executionId, 'success', { durationMs })
      return result
    } catch (err: any) {
      const durationMs = Date.now() - start
      const errorMessage = err?.message ?? String(err)

      if (errorMessage === 'aborted' || signal.aborted) {
        executionRepository.updateStatus(executionId, 'aborted', { durationMs })
      } else {
        debugLog('tool/result', `${record.toolName} status=failed duration=${durationMs}ms`, { error: errorMessage })
        executionRepository.updateStatus(executionId, 'failed', { errorMessage, durationMs })
      }

      return { error: true, message: errorMessage }
    } finally {
      untrackController(record.sessionId, controller)
    }
  },

  abortAll(sessionId: string): void {
    // Abort all active controllers for the session
    const controllers = activeControllers.get(sessionId)
    if (controllers) {
      for (const ctrl of controllers) ctrl.abort()
      controllers.clear()
      activeControllers.delete(sessionId)
    }

    // Update all pending/running executions to aborted
    const executions = executionRepository.findBySessionId(sessionId)
    for (const exec of executions) {
      if (exec.resultStatus === 'pending' || exec.resultStatus === 'running') {
        executionRepository.updateStatus(exec.id, 'aborted')
      }
    }
  },

  /** Called once on server start to abort any records left running from a previous process. */
  cleanupStaleRecords(): void {
    const count = executionRepository.cleanupStale()
    if (count > 0) console.log(`[execution] cleaned up ${count} stale record(s) on startup`)
  },

  getSessionLog(sessionId: string): ToolExecution[] {
    return executionRepository.findBySessionId(sessionId)
  },

  exportLog(sessionId: string): string {
    const executions = executionRepository.findBySessionId(sessionId)
    if (executions.length === 0) {
      return '# 执行日志\n\n暂无执行记录。\n'
    }

    const lines = ['# 执行日志\n']
    executions.forEach((exec, index) => {
      const date = new Date(exec.createdAt)
      const timeStr = date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '')
      lines.push(`## ${index + 1}. ${exec.toolName} — ${exec.resultStatus}`)
      lines.push(`- 参数: ${exec.parametersJson}`)
      if (exec.durationMs != null) {
        lines.push(`- 耗时: ${exec.durationMs}ms`)
      }
      if (exec.errorMessage) {
        lines.push(`- 错误: ${exec.errorMessage}`)
      }
      lines.push(`- 时间: ${timeStr}`)
      lines.push('')
    })

    return lines.join('\n')
  },
}
