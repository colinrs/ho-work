import { StructuredTool } from '@langchain/core/tools'
import { z } from 'zod'
import { sandboxService } from '../sandbox/sandbox.service.js'
import fs from 'fs'
import path from 'path'

// Binary/image extensions to exclude from context reading
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.svg', '.webp',
  '.mp3', '.mp4', '.avi', '.mov', '.wav', '.flac',
  '.zip', '.tar', '.gz', '.rar', '.7z',
  '.exe', '.dll', '.so', '.dylib',
  '.pdf', '.doc', '.xls', '.ppt',
  '.woff', '.woff2', '.ttf', '.eot',
  '.bin', '.dat', '.db', '.sqlite',
])

// Text extensions that are accepted
const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cpp', '.h',
  '.md', '.txt', '.json', '.yaml', '.yml', '.toml', '.xml', '.html', '.css', '.scss',
  '.sh', '.bash', '.zsh', '.fish',
  '.env', '.gitignore', '.editorconfig',
  '.vue', '.svelte',
])

export function isTextFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase()
  if (BINARY_EXTENSIONS.has(ext)) return false
  if (TEXT_EXTENSIONS.has(ext)) return true
  // Unknown extensions: allow if not explicitly binary
  return !BINARY_EXTENSIONS.has(ext)
}

// Watcher state: Map<appName, { watcher, workspacePath, status }>
const watchers = new Map<string, {
  watcher: any
  workspacePath: string
  status: 'active' | 'inactive'
}>()

// ── Tools ───────────────────────────────────────────────────────

class ReadEditorContextTool extends StructuredTool {
  name = 'read_editor_context'
  description = '读取授权 App workspace 中指定文件的内容（仅支持文本文件）'
  schema = z.object({
    appName: z.string().describe('应用名称（如 vscode, obsidian）'),
    filePath: z.string().describe('文件路径'),
  })

  async _call({ appName, filePath }: z.infer<typeof this.schema>): Promise<string> {
    // Check app authorization
    if (!sandboxService.checkApp(appName)) {
      return `应用 "${appName}" 未授权，请在设置中添加 App 权限`
    }

    // Check file path sandbox
    const pathCheck = sandboxService.checkFilePath(filePath)
    if (!pathCheck.allowed) {
      return pathCheck.message!
    }

    // Check if file is text (not binary/image)
    if (!isTextFile(filePath)) {
      return `不支持读取二进制/图片文件：${path.basename(filePath)}`
    }

    try {
      const content = fs.readFileSync(filePath, 'utf-8')
      return content
    } catch (err: any) {
      if (err?.code === 'ENOENT') return `文件不存在：${filePath}`
      if (err?.code === 'EACCES') return '操作失败：请检查文件夹权限'
      return `读取失败：${err?.message ?? String(err)}`
    }
  }
}

class InsertSuggestionTool extends StructuredTool {
  name = 'insert_suggestion'
  description = '将建议内容写入源文件的指定位置'
  schema = z.object({
    appName: z.string().describe('应用名称（如 vscode, obsidian）'),
    filePath: z.string().describe('文件路径'),
    content: z.string().describe('要插入的内容'),
    line: z.number().optional().describe('插入位置的行号（从 1 开始，不填则追加到文件末尾）'),
  })

  async _call({ appName, filePath, content, line }: z.infer<typeof this.schema>): Promise<string> {
    // Check app authorization
    if (!sandboxService.checkApp(appName)) {
      return `应用 "${appName}" 未授权，请在设置中添加 App 权限`
    }

    // Check file path sandbox
    const pathCheck = sandboxService.checkFilePath(filePath)
    if (!pathCheck.allowed) {
      return pathCheck.message!
    }

    try {
      if (line !== undefined && line !== null) {
        // Insert at specific line
        const existing = fs.existsSync(filePath)
          ? fs.readFileSync(filePath, 'utf-8')
          : ''
        const lines = existing.split('\n')
        const insertIndex = Math.max(0, Math.min(line - 1, lines.length))
        lines.splice(insertIndex, 0, content)
        fs.writeFileSync(filePath, lines.join('\n'), 'utf-8')
        return `已在第 ${line} 行插入建议到：${filePath}`
      } else {
        // Append to end
        fs.appendFileSync(filePath, '\n' + content, 'utf-8')
        return `已追加建议到文件末尾：${filePath}`
      }
    } catch (err: any) {
      if (err?.code === 'EACCES') return '操作失败：请检查文件夹权限'
      if (err?.code === 'EBUSY') return '文件被占用，请关闭相关程序后重试'
      return `写入失败：${err?.message ?? String(err)}`
    }
  }
}

// ── Watcher Management ──────────────────────────────────────────

async function startWatcher(appName: string, workspacePath: string): Promise<void> {
  // Stop existing watcher if any
  stopWatcher(appName)

  try {
    // Dynamic import — chokidar may not be installed yet (Task 20.4)
    const chokidar = await import('chokidar')
    const watcher = chokidar.watch(workspacePath, {
      ignored: /(^|[\/\\])\../, // ignore dotfiles
      persistent: true,
      ignoreInitial: true,
    })

    watchers.set(appName, {
      watcher,
      workspacePath,
      status: 'active',
    })

    watcher.on('error', () => {
      const entry = watchers.get(appName)
      if (entry) entry.status = 'inactive'
    })
  } catch {
    // chokidar not installed — use no-op watcher with warning
    console.warn(`[copilot] chokidar not installed, file watcher for "${appName}" is inactive`)
    watchers.set(appName, {
      watcher: null,
      workspacePath,
      status: 'inactive',
    })
  }
}

function stopWatcher(appName: string): void {
  const entry = watchers.get(appName)
  if (entry) {
    if (entry.watcher && typeof entry.watcher.close === 'function') {
      entry.watcher.close()
    }
    watchers.delete(appName)
  }
}

function getStatus(): Record<string, 'active' | 'inactive'> {
  const result: Record<string, 'active' | 'inactive'> = {}
  for (const [appName, entry] of watchers) {
    result[appName] = entry.status
  }
  return result
}

// ── Export ───────────────────────────────────────────────────────

export const copilotService = {
  getTools(): StructuredTool[] {
    return [
      new ReadEditorContextTool(),
      new InsertSuggestionTool(),
    ]
  },

  startWatcher,
  stopWatcher,
  getStatus,
}
