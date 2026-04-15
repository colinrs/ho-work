import type { SlashCommand } from '../types'

/**
 * CommandContext：命令执行时需要的 store actions 引用
 * 由 InputArea 在调用 execute 时注入
 */
export interface CommandContext {
  createSession: () => Promise<void>
  openConfigModal: () => void
  toggleSessionRag: (id: string) => Promise<void>
  enableSessionRag: (id: string) => Promise<void>
  disableSessionRag: (id: string) => Promise<void>
  activeSessionId: string | null
  deleteMessages: (sessionId: string) => Promise<void>
  openPersonaPanel: () => void
  exportSession: () => void
  saveDraft: () => void
  showHelp: () => void
  openWorkflowPanel: () => void
  openMemoryPanel: () => void
  openTriggerPanel: () => void
}

export const COMMANDS: SlashCommand[] = [
  {
    id: 'new',
    name: 'new',
    description: '创建新会话',
    keywords: ['新建', '新会话', 'create', 'session'],
    execute: (ctx: CommandContext) => ctx.createSession(),
  },
  {
    id: 'model',
    name: 'model',
    description: '打开模型选择面板',
    keywords: ['模型', '配置', 'config', 'settings'],
    execute: (ctx: CommandContext) => ctx.openConfigModal(),
  },
  {
    id: 'rag-on',
    name: 'rag on',
    description: '开启知识库检索增强',
    keywords: ['rag', '知识库', '开启', 'enable'],
    execute: (ctx: CommandContext) => {
      if (ctx.activeSessionId) ctx.enableSessionRag(ctx.activeSessionId)
    },
  },
  {
    id: 'rag-off',
    name: 'rag off',
    description: '关闭知识库检索增强',
    keywords: ['rag', '知识库', '关闭', 'disable'],
    execute: (ctx: CommandContext) => {
      if (ctx.activeSessionId) ctx.disableSessionRag(ctx.activeSessionId)
    },
  },
  {
    id: 'clear',
    name: 'clear',
    description: '清空当前会话消息',
    keywords: ['清空', '删除', 'delete', 'reset'],
    execute: (ctx: CommandContext) => {
      if (ctx.activeSessionId) ctx.deleteMessages(ctx.activeSessionId)
    },
  },
  {
    id: 'persona',
    name: 'persona',
    description: '打开 Persona 选择面板',
    keywords: ['角色', '系统提示', 'system', 'prompt', 'role'],
    execute: (ctx: CommandContext) => ctx.openPersonaPanel(),
  },
  {
    id: 'export',
    name: 'export',
    description: '导出当前会话',
    keywords: ['导出', '下载', 'download', 'save'],
    execute: (ctx: CommandContext) => ctx.exportSession(),
  },
  {
    id: 'save-draft',
    name: 'save-draft',
    description: '立即保存当前输入为草稿',
    keywords: ['草稿', '保存', 'draft', 'save'],
    execute: (ctx: CommandContext) => ctx.saveDraft(),
  },
  {
    id: 'help',
    name: 'help',
    description: '显示所有可用命令',
    keywords: ['帮助', '命令', 'commands', '?'],
    execute: (ctx: CommandContext) => ctx.showHelp(),
  },
  {
    id: 'workflow',
    name: 'workflow',
    description: '打开工作流面板',
    keywords: ['工作流', '自动化', '任务', 'workflow', 'automate'],
    execute: (ctx: CommandContext) => ctx.openWorkflowPanel(),
  },
  {
    id: 'memory',
    name: 'memory',
    description: '查看长期记忆',
    keywords: ['记忆', '记住', '历史', 'memory'],
    execute: (ctx: CommandContext) => ctx.openMemoryPanel(),
  },
  {
    id: 'trigger',
    name: 'trigger',
    description: '管理定时/事件触发器',
    keywords: ['触发器', '定时', '调度', 'trigger', 'cron', 'schedule'],
    execute: (ctx: CommandContext) => ctx.openTriggerPanel(),
  },
  {
    id: 'remember',
    name: 'remember',
    description: '记住一条信息（如：/remember 我偏好 TypeScript）',
    keywords: ['记住', '记忆', '保存', 'save', 'memory'],
    execute: (_ctx: CommandContext) => { /* pre-filled by InputArea.executeCommand */ },
  },
  {
    id: 'forget',
    name: 'forget',
    description: '忘记相关记忆（如：/forget TypeScript 偏好）',
    keywords: ['忘记', '删除', '记忆', 'delete', 'memory'],
    execute: (_ctx: CommandContext) => { /* pre-filled by InputArea.executeCommand */ },
  },
]
