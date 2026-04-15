import { toolRepository } from './tool.repository.js'
import { fileSystemService } from '../file-system/file-system.service.js'
import { browserService } from '../browser/browser.service.js'
import { webSearchService } from '../web-search/web-search.service.js'
import { copilotService } from '../copilot/copilot.service.js'
import type { Tool, ToolSensitivity } from './tool.entity.js'

interface BuiltinToolDef {
  name: string
  description: string
  schemaJson: string
  isBuiltin: boolean
  sensitivity: ToolSensitivity
}

const BUILTIN_TOOLS: BuiltinToolDef[] = [
  // File system (8)
  { name: 'read_file', description: '读取指定路径的文件内容', schemaJson: JSON.stringify({ type: 'object', properties: { path: { type: 'string', description: '文件路径' } }, required: ['path'] }), isBuiltin: true, sensitivity: 'read' },
  { name: 'write_file', description: '将内容写入指定路径的文件', schemaJson: JSON.stringify({ type: 'object', properties: { path: { type: 'string', description: '文件路径' }, content: { type: 'string', description: '文件内容' } }, required: ['path', 'content'] }), isBuiltin: true, sensitivity: 'write' },
  { name: 'list_dir', description: '列出指定目录下的文件和子目录', schemaJson: JSON.stringify({ type: 'object', properties: { path: { type: 'string', description: '目录路径' } }, required: ['path'] }), isBuiltin: true, sensitivity: 'read' },
  { name: 'move_file', description: '将文件从源路径移动到目标路径', schemaJson: JSON.stringify({ type: 'object', properties: { source: { type: 'string', description: '源路径' }, destination: { type: 'string', description: '目标路径' } }, required: ['source', 'destination'] }), isBuiltin: true, sensitivity: 'write' },
  { name: 'rename_file', description: '重命名指定路径的文件', schemaJson: JSON.stringify({ type: 'object', properties: { path: { type: 'string', description: '文件路径' }, newName: { type: 'string', description: '新文件名' } }, required: ['path', 'newName'] }), isBuiltin: true, sensitivity: 'write' },
  { name: 'create_folder', description: '创建新的文件夹', schemaJson: JSON.stringify({ type: 'object', properties: { path: { type: 'string', description: '文件夹路径' } }, required: ['path'] }), isBuiltin: true, sensitivity: 'write' },
  { name: 'delete_file', description: '删除指定路径的文件', schemaJson: JSON.stringify({ type: 'object', properties: { path: { type: 'string', description: '文件路径' } }, required: ['path'] }), isBuiltin: true, sensitivity: 'write' },
  { name: 'batch_rename', description: '批量重命名文件', schemaJson: JSON.stringify({ type: 'object', properties: { files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string' }, newName: { type: 'string' } }, required: ['path', 'newName'] }, description: '文件重命名列表' } }, required: ['files'] }), isBuiltin: true, sensitivity: 'write' },

  // Browser (6)
  { name: 'open_url', description: '在浏览器中打开指定 URL', schemaJson: JSON.stringify({ type: 'object', properties: { url: { type: 'string', description: 'URL 地址' } }, required: ['url'] }), isBuiltin: true, sensitivity: 'execute' },
  { name: 'navigate_to', description: '导航到指定 URL', schemaJson: JSON.stringify({ type: 'object', properties: { url: { type: 'string', description: 'URL 地址' } }, required: ['url'] }), isBuiltin: true, sensitivity: 'execute' },
  { name: 'click_selector', description: '点击页面上匹配选择器的元素', schemaJson: JSON.stringify({ type: 'object', properties: { selector: { type: 'string', description: 'CSS 选择器' } }, required: ['selector'] }), isBuiltin: true, sensitivity: 'execute' },
  { name: 'type_text', description: '在指定元素中输入文本', schemaJson: JSON.stringify({ type: 'object', properties: { selector: { type: 'string', description: 'CSS 选择器' }, text: { type: 'string', description: '输入文本' } }, required: ['selector', 'text'] }), isBuiltin: true, sensitivity: 'execute' },
  { name: 'extract_text', description: '提取页面或指定元素的文本内容', schemaJson: JSON.stringify({ type: 'object', properties: { selector: { type: 'string', description: 'CSS 选择器（可选）' } }, required: [] }), isBuiltin: true, sensitivity: 'read' },
  { name: 'submit_form', description: '提交指定表单', schemaJson: JSON.stringify({ type: 'object', properties: { selector: { type: 'string', description: '表单 CSS 选择器' } }, required: ['selector'] }), isBuiltin: true, sensitivity: 'execute' },
  { name: 'get_current_url', description: '获取当前浏览器页面的 URL', schemaJson: JSON.stringify({ type: 'object', properties: {}, required: [] }), isBuiltin: true, sensitivity: 'read' },

  // Web search (1)
  { name: 'search_web', description: '使用搜索引擎搜索网页信息', schemaJson: JSON.stringify({ type: 'object', properties: { query: { type: 'string', description: '搜索关键词' } }, required: ['query'] }), isBuiltin: true, sensitivity: 'read' },

  // Copilot (2)
  { name: 'read_editor_context', description: '读取当前编辑器的活跃文件内容', schemaJson: JSON.stringify({ type: 'object', properties: { appName: { type: 'string', description: '应用名称' } }, required: ['appName'] }), isBuiltin: true, sensitivity: 'read' },
  { name: 'insert_suggestion', description: '将建议内容插入到编辑器文件中', schemaJson: JSON.stringify({ type: 'object', properties: { appName: { type: 'string', description: '应用名称' }, content: { type: 'string', description: '建议内容' }, filePath: { type: 'string', description: '目标文件路径' } }, required: ['appName', 'content', 'filePath'] }), isBuiltin: true, sensitivity: 'write' },
]

export const toolService = {
  getAll(): Tool[] {
    return toolRepository.findAll()
  },

  getByName(name: string): Tool | null {
    return toolRepository.findByName(name)
  },

  seedBuiltinTools(): void {
    toolRepository.seedBuiltins(BUILTIN_TOOLS)
  },

  toLangChainTools(): any[] {
    return [
      ...fileSystemService.getTools(),
      ...browserService.getTools('__registry__'),
      ...webSearchService.getTools(),
      ...copilotService.getTools(),
    ]
  },
}
