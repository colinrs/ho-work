import type { CommandContext } from './utils/commands'

export interface Attachment {
  name: string
  type: 'image' | 'text'
  content: string  // base64 data URL for images, raw text for text files
}

export interface Session {
  id: string
  title: string
  configId: string | null
  folderId: string | null
  createdAt: number
  updatedAt: number
  useRag: boolean
  systemPrompt: string | null
  lastMessagePreview: string | null
}

export interface Message {
  id: string
  sessionId: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
  isError?: boolean
  attachments?: Array<{ name: string; type: 'image' | 'text' }>
  rating?: 1 | -1
}

export interface ModelConfig {
  id: string
  name: string
  apiKey: string
  baseUrl: string
  model: string
  maxTokens: number
  temperature: number
  isDefault: boolean
  createdAt: number
  updatedAt: number
}

export interface TestResult {
  success: boolean
  latency?: number
  error?: string
}

export interface ExportData {
  version: string
  exportedAt: number
  sessions: Session[]
  messages: Message[]
}

export type KnowledgeDocStatus = 'pending' | 'indexing' | 'indexed' | 'failed' | 'deleted'

export interface KnowledgeDoc {
  id: string
  filename: string
  filePath: string
  fileSize: number
  mimeType: string
  chunkCount: number
  status: KnowledgeDocStatus
  errorMessage: string | null
  embeddingModel: string
  createdAt: number
  updatedAt: number
  lastUsedAt: number | null
}

export interface Citation {
  filename: string
  chunkText: string
  page: number | null
  chunkIndex: number
}

export interface Folder {
  id: string
  name: string
  parentId: string | null
  icon: string | null
  defaultConfigId: string | null
  defaultSystemPrompt: string | null
  sortOrder: number | null
  createdAt: number
  updatedAt: number
}

export interface Draft {
  sessionId: string
  content: string
  updatedAt: number
}

export interface SearchResult {
  sessionId: string
  sessionTitle: string
  messageId: string | null
  messagePreview: string | null
  messageCreatedAt: number | null
  folderName: string | null
  matchType: 'title' | 'message'
}

export interface SlashCommand {
  id: string
  name: string
  description: string
  keywords: string[]
  skillId?: string  // present when this command maps to a Skill
  execute: (ctx: CommandContext) => void | Promise<void>
}

export interface SkillItem {
  id: string
  name: string
  description: string | null
  triggerCommand: string | null
  personaPrompt: string | null
  tools: string[]
  defaultParams: Record<string, unknown>
  source: 'user' | 'imported' | 'builtin'
  filePath: string | null
  createdAt: number
  updatedAt: number
  // V4.1
  category?: string
  tags?: string[]
  exampleInputs?: string[]
}

export type McpStatus = 'stopped' | 'starting' | 'running' | 'error'

export interface McpServerItem {
  id: string
  name: string
  type: 'stdio' | 'http'           // NEW
  command: string
  args: string[]
  env: Record<string, string>
  url: string                       // NEW
  headers: Record<string, string>   // NEW
  enabled: boolean
  status: McpStatus
  errorMsg: string | null
  discoveredTools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>
  createdAt: number
  updatedAt: number
}

// ─── V2.0 Desktop Integration Assistant Types ───

export type ToolSensitivity = 'read' | 'write' | 'execute'
export type ExecutionStatus = 'pending' | 'confirmed' | 'running' | 'success' | 'failed' | 'aborted'

export interface Tool {
  id: string
  name: string
  description: string
  schemaJson: string
  isBuiltin: boolean
  sensitivity: ToolSensitivity
  createdAt: number
}

export interface ToolExecution {
  id: string
  sessionId: string
  toolName: string
  parametersJson: string
  resultStatus: ExecutionStatus
  errorMessage: string | null
  durationMs: number | null
  createdAt: number
}

export interface PendingConfirmation {
  executionId: string
  toolName: string
  params: Record<string, unknown>
  previewMarkdown: string
}

export interface SandboxPermissions {
  filePermissions: string[]
  domainPermissions: string[]
  appPermissions: string[]
}

export interface SubscriptionInfo {
  level: 'free' | 'pro'
  trialEnd: number | null
  dailyCount: number
  dailyLimit: number
}

// ─── V3.0 Workflow Types ───

export type WorkflowStatus = 'idle' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled'
export type WorkflowNodeType = 'start' | 'action' | 'decision' | 'end'
export type WorkflowLogStatus = 'running' | 'completed' | 'failed' | 'skipped'

export interface WorkflowNode {
  id: string
  type: WorkflowNodeType
  label: string
  data: {
    agentType?: string
    tool?: string
    params?: Record<string, unknown>
    condition?: string
    timeout?: number
    retryCount?: number
  }
}

export interface WorkflowEdge {
  id: string
  source: string
  target: string
  label?: string
}

export interface WorkflowGraph {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}

export interface WorkflowLog {
  id: string
  workflowId: string
  nodeId: string
  status: WorkflowLogStatus
  inputJson: string | null
  outputJson: string | null
  errorMessage: string | null
  startedAt: number
  completedAt: number | null
}

export interface Workflow {
  id: string
  name: string
  graphJson: string
  status: WorkflowStatus
  checkpointJson: string | null
  logs?: WorkflowLog[]
  createdAt: number
  updatedAt: number
}

// ─── V3.0 Memory Types ───

export type MemoryCategory = 'preference' | 'fact' | 'habit' | 'task_pattern'

export interface Memory {
  id: string
  content: string
  category: MemoryCategory
  sourceSessionId: string | null
  createdAt: number
  lastAccessedAt: number
}

export interface MemoryStats {
  total: number
  byCategory: Record<MemoryCategory, number>
  maxItems: number
}

// ─── V3.0 Trigger Types ───

export type TriggerType = 'cron' | 'file_event'

export interface Trigger {
  id: string
  name: string
  type: TriggerType
  config: Record<string, unknown>
  workflowTemplateId: string | null
  enabled: boolean
  isActive: boolean
  lastRunAt: number | null
  nextRunAt: number | null
  createdAt: number
  updatedAt: number
}

// ─── V3.0 Agent Types ───

export interface Agent {
  id: string
  name: string
  personaPrompt: string
  tools: string[]
  isBuiltin: boolean
  createdAt: number
  updatedAt: number
}

// ─── V4.0 Notification Types ───

export type ToastVariant = 'success' | 'error' | 'warning' | 'info'

export interface Toast {
  id: string
  variant: ToastVariant
  title?: string
  message: string
  duration?: number // Auto-dismiss in ms (default: 4000, 0 = no auto-dismiss)
  action?: {
    label: string
    onClick: () => void
  }
}

export type ConfirmDialogVariant = 'danger' | 'warning' | 'info'

export interface ConfirmDialogConfig {
  title: string
  message: string
  variant?: ConfirmDialogVariant // default: 'danger'
  confirmLabel?: string // default: '确认'
  cancelLabel?: string // default: '取消'
}
