import { StructuredTool } from '@langchain/core/tools'
import { z } from 'zod'
import { sandboxService } from '../sandbox/sandbox.service.js'
import fs from 'fs'
import path from 'path'

const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50MB
const MAX_BATCH_FILES = 100

// ── Helpers ─────────────────────────────────────────────────────

function handleFsError(err: any): string {
  if (err?.code === 'EACCES') return '操作失败：请检查文件夹权限'
  if (err?.code === 'EBUSY') return '文件被占用，请关闭相关程序后重试'
  return `操作失败：${err?.message ?? String(err)}`
}

function checkPermission(filePath: string): string | null {
  const check = sandboxService.checkFilePath(filePath)
  if (!check.allowed) return check.message!
  return null
}

function checkFileSize(filePath: string): string | null {
  try {
    const stats = fs.statSync(filePath)
    if (stats.size > MAX_FILE_SIZE) return '文件超过 50MB 限制'
  } catch { /* file may not exist yet */ }
  return null
}

// ── Tools ───────────────────────────────────────────────────────

class ReadFileTool extends StructuredTool {
  name = 'read_file'
  description = '读取指定路径的文件内容'
  schema = z.object({ path: z.string().describe('文件路径') })

  async _call({ path: filePath }: z.infer<typeof this.schema>): Promise<string> {
    const permErr = checkPermission(filePath)
    if (permErr) return permErr

    const sizeErr = checkFileSize(filePath)
    if (sizeErr) return sizeErr

    try {
      return fs.readFileSync(filePath, 'utf-8')
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class WriteFileTool extends StructuredTool {
  name = 'write_file'
  description = '将内容写入指定路径的文件'
  schema = z.object({
    path: z.string().describe('文件路径'),
    content: z.string().describe('文件内容'),
  })

  async _call({ path: filePath, content }: z.infer<typeof this.schema>): Promise<string> {
    const permErr = checkPermission(filePath)
    if (permErr) return permErr

    try {
      const dir = path.dirname(filePath)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(filePath, content, 'utf-8')
      return `已写入文件：${filePath}`
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class ListDirTool extends StructuredTool {
  name = 'list_dir'
  description = '列出指定目录下的文件和子目录'
  schema = z.object({ path: z.string().describe('目录路径') })

  async _call({ path: dirPath }: z.infer<typeof this.schema>): Promise<string> {
    const permErr = checkPermission(dirPath)
    if (permErr) return permErr

    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true })
      const result = entries.map(entry => {
        const fullPath = path.join(dirPath, entry.name)
        try {
          const stats = fs.statSync(fullPath)
          return {
            name: entry.name,
            type: entry.isDirectory() ? 'directory' : 'file',
            size: stats.size,
            modified: stats.mtime.toISOString(),
          }
        } catch {
          return { name: entry.name, type: entry.isDirectory() ? 'directory' : 'file' }
        }
      })
      return JSON.stringify(result, null, 2)
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class MoveFileTool extends StructuredTool {
  name = 'move_file'
  description = '将文件从源路径移动到目标路径'
  schema = z.object({
    source: z.string().describe('源路径'),
    destination: z.string().describe('目标路径'),
  })

  async _call({ source, destination }: z.infer<typeof this.schema>): Promise<string> {
    const srcPermErr = checkPermission(source)
    if (srcPermErr) return srcPermErr

    const dstPermErr = checkPermission(destination)
    if (dstPermErr) return dstPermErr

    const sizeErr = checkFileSize(source)
    if (sizeErr) return sizeErr

    try {
      const dir = path.dirname(destination)
      fs.mkdirSync(dir, { recursive: true })
      fs.renameSync(source, destination)
      return `已移动：${source} → ${destination}`
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class RenameFileTool extends StructuredTool {
  name = 'rename_file'
  description = '重命名指定路径的文件'
  schema = z.object({
    path: z.string().describe('文件路径'),
    newName: z.string().describe('新文件名'),
  })

  async _call({ path: filePath, newName }: z.infer<typeof this.schema>): Promise<string> {
    const permErr = checkPermission(filePath)
    if (permErr) return permErr

    const sizeErr = checkFileSize(filePath)
    if (sizeErr) return sizeErr

    try {
      const newPath = path.join(path.dirname(filePath), newName)
      fs.renameSync(filePath, newPath)
      return `已重命名：${path.basename(filePath)} → ${newName}`
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class CreateFolderTool extends StructuredTool {
  name = 'create_folder'
  description = '创建新的文件夹'
  schema = z.object({ path: z.string().describe('文件夹路径') })

  async _call({ path: folderPath }: z.infer<typeof this.schema>): Promise<string> {
    const permErr = checkPermission(folderPath)
    if (permErr) return permErr

    try {
      fs.mkdirSync(folderPath, { recursive: true })
      return `已创建文件夹：${folderPath}`
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class DeleteFileTool extends StructuredTool {
  name = 'delete_file'
  description = '删除指定路径的文件'
  schema = z.object({ path: z.string().describe('文件路径') })

  async _call({ path: filePath }: z.infer<typeof this.schema>): Promise<string> {
    const permErr = checkPermission(filePath)
    if (permErr) return permErr

    const sizeErr = checkFileSize(filePath)
    if (sizeErr) return sizeErr

    try {
      fs.unlinkSync(filePath)
      return `已删除文件：${filePath}`
    } catch (err) {
      return handleFsError(err)
    }
  }
}

class BatchRenameTool extends StructuredTool {
  name = 'batch_rename'
  description = '批量重命名文件'
  schema = z.object({
    files: z.array(z.object({
      path: z.string().describe('文件路径'),
      newName: z.string().describe('新文件名'),
    })).describe('文件重命名列表'),
  })

  async _call({ files }: z.infer<typeof this.schema>): Promise<string> {
    if (files.length > MAX_BATCH_FILES) return '批量操作限 100 个文件/次'

    const results: string[] = []
    for (const file of files) {
      const permErr = checkPermission(file.path)
      if (permErr) {
        results.push(`✗ ${file.path}: ${permErr}`)
        continue
      }

      const sizeErr = checkFileSize(file.path)
      if (sizeErr) {
        results.push(`✗ ${file.path}: ${sizeErr}`)
        continue
      }

      try {
        const newPath = path.join(path.dirname(file.path), file.newName)
        fs.renameSync(file.path, newPath)
        results.push(`✓ ${path.basename(file.path)} → ${file.newName}`)
      } catch (err) {
        results.push(`✗ ${file.path}: ${handleFsError(err)}`)
      }
    }
    return results.join('\n')
  }
}

// ── Export ───────────────────────────────────────────────────────

export const fileSystemService = {
  getTools(): StructuredTool[] {
    return [
      new ReadFileTool(),
      new WriteFileTool(),
      new ListDirTool(),
      new MoveFileTool(),
      new RenameFileTool(),
      new CreateFolderTool(),
      new DeleteFileTool(),
      new BatchRenameTool(),
    ]
  },
}
