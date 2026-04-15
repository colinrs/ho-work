# Design Document: Desktop Integration Assistant (V2.0)

## Overview

V2.0 将 Desktop AI Agent 从"增强型聊天助手"升级为"系统级智能助理"。核心变化是在现有 LangChain 对话流中引入 **Tool-Calling** 机制，让 LLM 能够发现、选择并调用本地工具（文件系统、浏览器、搜索、Copilot），同时通过沙盒权限和订阅分层保障安全与商业化。

### 设计目标

1. **统一工具框架**：所有能力以 LangChain Tool 形式注册，共享发现、权限检查、执行日志管道
2. **安全沙盒**：文件/域名/App 三维权限，敏感操作需用户确认，紧急停止热键
3. **渐进式商业化**：Free/Pro 分层架构已设计（subscription domain、license key 验证、7 天试用），但 V2.0 初期对所有用户免费开放全部功能，不做任何限制。订阅限制逻辑保留在代码中但默认不启用，待后续版本激活
4. **最小侵入**：复用现有 DDD 分层（entity → repository → service → router）、Zustand store 模式、SSE 流式通道

### 技术决策

| 决策 | 选择 | 理由 |
|------|------|------|
| Tool 调用协议 | LangChain `tool-calling` (bind_tools) | 已有 @langchain/openai 依赖，原生支持 tool schema |
| 浏览器引擎 | Playwright headless Chromium | 跨平台、API 稳定、支持 stealth 插件 |
| 搜索 Provider | Tavily (默认) / Serper / DuckDuckGo | LangChain 官方集成，可切换 |
| 属性测试库 | fast-check | 项目已在使用 (session.property.test.ts) |
| 前端拖拽 | Tauri drag-drop event + HTML5 DnD | Tauri 原生事件性能更好 |
| 订阅验证 | 本地签名 license key | V2.0 不依赖外部服务器 |
| 紧急中断机制 | CmdOrCtrl+Shift+Esc + AbortController | 全局热键 + 代码中止，确保用户随时掌控；热键可在设置中自定义 |

---

## Architecture

### 系统架构图

```mermaid
graph TB
    subgraph Frontend["React 19 Frontend"]
        UI[Chat Window]
        EC[Execution Console]
        SD[Settings / Sandbox UI]
        DZ[Drag-Drop Zone]
        CS[Confirmation Dialog]
        
        TS[toolStore]
        ES[executionStore]
        SS[sandboxStore]
        SubS[subscriptionStore]
    end

    subgraph Sidecar["Node.js Express Sidecar :3001"]
        subgraph NewDomains["New Domains"]
            TR[tool domain]
            EX[execution domain]
            SB[sandbox domain]
            FS[file-system domain]
            BA[browser domain]
            WS[web-search domain]
            CP[copilot domain]
            SUB[subscription domain]
        end
        
        subgraph ExistingDomains["Existing Domains"]
            CH[chat domain]
            SE[session domain]
            MSG[message domain]
            CFG[config domain]
            SET[setting domain]
            KN[knowledge domain]
        end
        
        subgraph Shared["Shared"]
            DB[(SQLite)]
            CR[crypto.ts]
            VS[vector-store/lancedb]
        end
    end

    subgraph External["External Processes"]
        PW[Playwright Chromium]
        VSC[VS Code workspace]
        OBS[Obsidian vault]
    end

    UI --> CH
    EC --> EX
    SD --> SB
    DZ --> KN
    CS --> EX

    CH -->|tool-calling| TR
    TR --> EX
    EX --> SB
    EX --> SUB
    SB --> SET
    
    EX --> FS
    EX --> BA
    EX --> WS
    EX --> CP
    
    BA --> PW
    CP --> VSC
    CP --> OBS
    
    TR --> DB
    EX --> DB
```

> 所有后台工具执行（browser/file-system）在 sidecar 进程中运行。浏览器实例作为 sidecar 子进程启动，Session 结束时强制 close() 释放资源。

### 请求流程（Tool-Calling）

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend
    participant Chat as chat.service
    participant LLM as LLM (OpenAI)
    participant Exec as execution.service
    participant SB as sandbox.service
    participant Sub as subscription.service
    participant Tool as Concrete Tool
    participant DB as SQLite

    U->>FE: 发送消息 "整理下载文件夹"
    FE->>Chat: POST /api/chat/stream
    Chat->>LLM: stream with bound tools
    LLM-->>Chat: tool_call(list_dir, {path: "~/Downloads"})
    Chat->>Exec: executeTool("list_dir", params)
    Exec->>Sub: checkQuota(sessionId)
    Sub-->>Exec: OK / 超限
    Exec->>SB: checkPermission("file", path)
    SB-->>Exec: OK / 未授权
    
    alt sensitivity == "write" | "execute"
        Exec-->>FE: SSE event: confirmation_required
        U->>FE: 点击确认
        FE->>Exec: POST /api/executions/:id/confirm
    end
    
    Exec->>Tool: invoke()
    Tool-->>Exec: result
    Exec->>DB: log to tool_executions
    Exec-->>Chat: tool result
    Chat->>LLM: continue with tool result
    LLM-->>Chat: final text response
    Chat-->>FE: SSE chunks + done
```

---

## Components and Interfaces

### 后端新增 Domain 模块

遵循现有 DDD 模式：`entity.ts` → `repository.ts` → `service.ts` → `router.ts`

#### 1. tool domain (`server/src/domain/tool/`)

```typescript
// tool.entity.ts
export type ToolSensitivity = 'read' | 'write' | 'execute'

export interface Tool {
  id: string
  name: string
  description: string
  schemaJson: string        // JSON Schema for tool parameters
  isBuiltin: boolean
  sensitivity: ToolSensitivity
  createdAt: number
}

// tool.repository.ts
export const toolRepository = {
  findAll(): Tool[]
  findByName(name: string): Tool | null
  upsert(tool: Omit<Tool, 'createdAt'>): void
  seedBuiltins(tools: Omit<Tool, 'id' | 'createdAt'>[]): void
}

// tool.service.ts
export const toolService = {
  getAll(): Tool[]
  getByName(name: string): Tool | null
  getAvailableForTier(tier: 'free' | 'pro'): Tool[]
  seedBuiltinTools(): void                    // 启动时调用
  toLangChainTools(tier: 'free' | 'pro'): StructuredTool[]  // 转为 LangChain Tool 实例
}

// tool.router.ts
// GET  /api/tools           → 列出所有工具
// GET  /api/tools/available → 按当前订阅级别过滤
```

#### 2. execution domain (`server/src/domain/execution/`)

```typescript
// execution.entity.ts
export type ExecutionStatus = 'pending' | 'confirmed' | 'running' | 'success' | 'failed' | 'aborted'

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

// execution.repository.ts
export const executionRepository = {
  create(exec: Omit<ToolExecution, 'id' | 'createdAt'>): ToolExecution
  updateStatus(id: string, status: ExecutionStatus, fields?: { errorMessage?: string; durationMs?: number }): void
  findBySessionId(sessionId: string): ToolExecution[]
  deleteBySessionId(sessionId: string): void
}

// execution.service.ts
export const executionService = {
  /**
   * 核心执行入口：权限检查 → 订阅配额 → 确认（如需）→ 调用 → 日志
   * 返回 { executionId, needsConfirmation } 或直接返回结果
   */
  async executeTool(
    sessionId: string,
    toolName: string,
    params: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<{ id: string; result?: unknown; needsConfirmation?: boolean }>

  async confirmExecution(executionId: string, signal: AbortSignal): Promise<unknown>
  abortAll(sessionId: string): void
  getSessionLog(sessionId: string): ToolExecution[]
  exportLog(sessionId: string): string   // Markdown 格式
}

// execution.router.ts
// GET    /api/executions/:sessionId       → 获取会话执行日志
// POST   /api/executions/:id/confirm      → 确认敏感操作
// POST   /api/executions/abort/:sessionId → 中止所有运行中操作
// GET    /api/executions/:sessionId/export → 导出日志 Markdown
```

#### 3. sandbox domain (`server/src/domain/sandbox/`)

```typescript
// sandbox.service.ts
export const sandboxService = {
  // 文件权限
  getFilePermissions(): string[]
  addFilePermission(folderPath: string): void
  removeFilePermission(folderPath: string): void
  checkFilePath(targetPath: string): { allowed: boolean; message?: string }

  // 域名权限
  getDomainPermissions(): string[]
  addDomainPermission(domain: string): void
  removeDomainPermission(domain: string): void
  checkDomain(url: string): { allowed: boolean; needsConfirmation?: boolean; domain?: string }

  // App 权限
  getAppPermissions(): string[]
  addAppPermission(appName: string): void
  removeAppPermission(appName: string): void
  checkApp(appName: string): boolean

  // OS 级预检
  checkPathAccessibility(targetPath: string): { accessible: boolean; message?: string }
}

// sandbox.router.ts
// GET    /api/sandbox/permissions          → 获取所有权限
// PUT    /api/sandbox/file-permissions     → 更新文件权限列表
// PUT    /api/sandbox/domain-permissions   → 更新域名权限列表
// PUT    /api/sandbox/app-permissions      → 更新 App 权限列表
// POST   /api/sandbox/check-path           → 检查路径可访问性
```

#### 4. file-system domain (`server/src/domain/file-system/`)

```typescript
// file-system.service.ts
// 注册 8 个 LangChain StructuredTool：
// read_file, write_file, list_dir, move_file, rename_file, create_folder, delete_file, batch_rename

export const fileSystemService = {
  getTools(): StructuredTool[]
}

// 每个 Tool 的 _call() 内部：
// 1. sandboxService.checkFilePath(path)
// 2. 文件大小 < 50MB 检查
// 3. 批量操作 < 100 文件检查
// 4. 执行操作，捕获 EACCES / EBUSY 等错误
// 5. 返回结构化结果
```

#### 5. browser domain (`server/src/domain/browser/`)

```typescript
// browser.service.ts
export const browserService = {
  getTools(): StructuredTool[]
  // 6 个 Tool: open_url, navigate_to, click_selector, type_text, extract_text, submit_form
  
  async launchBrowser(sessionId: string): Promise<void>
  async closeBrowser(sessionId: string): Promise<void>
  isActive(sessionId: string): boolean
  getMemoryUsage(sessionId: string): number
}

// 内部管理：
// - Map<sessionId, { browser, context, page }> 实例池
// - 1s 操作间隔 throttle
// - stealth 插件 (playwright-extra + puppeteer-extra-plugin-stealth)
// - 500MB 内存监控 (process.memoryUsage)
// - 元素未找到时 retry 2 次，间隔 2s
```

#### 6. web-search domain (`server/src/domain/web-search/`)

```typescript
// web-search.service.ts
export const webSearchService = {
  getTools(): StructuredTool[]
  // 1 个 Tool: search_web
  
  // 内部根据 setting `search_provider` 选择：
  // - TavilySearchResults
  // - SerperSearchResults  
  // - DuckDuckGoSearch
}
```

#### 7. copilot domain (`server/src/domain/copilot/`)

```typescript
// copilot.service.ts
export const copilotService = {
  getTools(): StructuredTool[]
  // 2 个 Tool: read_editor_context, insert_suggestion
  
  startWatcher(appName: string, workspacePath: string): void
  stopWatcher(appName: string): void
  getStatus(): Record<string, 'active' | 'inactive'>
}
```

#### 8. subscription domain (`server/src/domain/subscription/`)

> **V2.0 初期策略**：所有用户免费使用全部功能。subscription domain 保留完整接口设计，但 `getLevel()` 始终返回 `"pro"`，`checkQuota()` 始终返回 `{ allowed: true }`。待后续版本启用付费限制时，只需修改这两个方法的内部逻辑。

```typescript
// subscription.service.ts
export const subscriptionService = {
  getLevel(): 'free' | 'pro'           // V2.0: 始终返回 'pro'
  isTrialActive(): boolean              // V2.0: 始终返回 true
  checkQuota(sessionId: string): { allowed: boolean; message?: string }  // V2.0: 始终 allowed
  incrementDailyCount(): void           // V2.0: no-op
  getDailyCount(): number               // V2.0: 返回 0
  validateLicenseKey(key: string): boolean
  activateLicense(key: string): void
}
```

### chat.service.ts 改造

核心变化：从纯文本流式对话升级为支持 tool-calling 的 Agent 循环。

```typescript
// chat.service.ts 新增逻辑
import { createReactAgent } from '@langchain/langgraph/prebuilt'

export async function streamChatWithTools(
  messages: ChatMessage[],
  config: ChatConfig,
  tools: StructuredTool[],
  onChunk: (chunk: string) => void,
  onToolCall: (call: { toolName: string; params: Record<string, unknown> }) => void,
  onToolResult: (result: { toolName: string; status: string; duration: number }) => void,
  signal: AbortSignal,
  ragOptions?: RagOptions,
): Promise<{ citations: Citation[] }>
```

使用 `createReactAgent` 或手动 tool-calling loop：
1. LLM 返回 `tool_calls` → 触发 `onToolCall` 回调
2. `executionService.executeTool()` 执行工具
3. 如需确认 → SSE 发送 `confirmation_required` 事件，暂停等待
4. 工具结果注入回 LLM 继续生成
5. 最终文本通过 `onChunk` 流式输出

### 前端新增模块

#### Zustand Stores

```typescript
// src/stores/toolStore.ts
interface ToolStore {
  tools: Tool[]
  availableTools: Tool[]
  loadTools: () => Promise<void>
}

// src/stores/executionStore.ts
interface ExecutionStore {
  executions: Record<string, ToolExecution[]>  // sessionId → executions
  pendingConfirmation: PendingConfirmation | null
  consoleExpanded: boolean
  
  loadExecutions: (sessionId: string) => Promise<void>
  confirmExecution: (executionId: string) => Promise<void>
  rejectExecution: (executionId: string) => void
  abortAll: (sessionId: string) => Promise<void>
  toggleConsole: () => void
  exportLog: (sessionId: string) => Promise<void>
}

// src/stores/sandboxStore.ts
interface SandboxStore {
  filePermissions: string[]
  domainPermissions: string[]
  appPermissions: string[]
  
  loadPermissions: () => Promise<void>
  addFolder: () => Promise<void>       // 调用 Tauri directory picker
  removeFolder: (path: string) => Promise<void>
  addDomain: (domain: string) => Promise<void>
  removeDomain: (domain: string) => Promise<void>
}

// src/stores/subscriptionStore.ts
interface SubscriptionStore {
  level: 'free' | 'pro'
  trialEnd: number | null
  dailyCount: number
  dailyLimit: number
  
  loadSubscription: () => Promise<void>
  activateLicense: (key: string) => Promise<boolean>
}
```

#### React Components

```
src/components/
├── Execution/
│   ├── ExecutionConsole.tsx      # 执行日志面板（可折叠）
│   ├── ExecutionEntry.tsx        # 单条执行记录（展开/折叠详情）
│   └── ConfirmationDialog.tsx    # 敏感操作确认弹窗
├── Sandbox/
│   └── SandboxSettings.tsx       # 权限管理设置页
├── Subscription/
│   └── SubscriptionBanner.tsx    # 订阅状态 + 升级提示
└── Chat/
    └── DragDropZone.tsx          # 拖拽文件区域（扩展现有 ChatWindow）
```

---

## Data Models

### 新增表

```sql
-- tools 表：工具注册表
CREATE TABLE IF NOT EXISTS tools (
  id          TEXT PRIMARY KEY,
  name        TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  schema_json TEXT NOT NULL,
  is_builtin  INTEGER NOT NULL DEFAULT 1,
  sensitivity TEXT NOT NULL CHECK(sensitivity IN ('read', 'write', 'execute')),
  created_at  INTEGER NOT NULL
);

-- tool_executions 表：执行日志
CREATE TABLE IF NOT EXISTS tool_executions (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL,
  tool_name       TEXT NOT NULL,
  parameters_json TEXT,
  result_status   TEXT NOT NULL DEFAULT 'pending',
  error_message   TEXT,
  duration_ms     INTEGER,
  created_at      INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tool_executions_session 
  ON tool_executions(session_id);
```

### app_settings 新增键

| Key | 类型 | 默认值 | 说明 |
|-----|------|--------|------|
| `subscription_level` | `"free" \| "pro"` | `"free"` | 订阅级别 |
| `license_key` | string (encrypted) | `""` | Pro 许可证密钥 |
| `pro_trial_end` | number (timestamp) | 安装时 +7 天 | 试用到期时间 |
| `file_permissions` | JSON string[] | `"[]"` | 授权文件夹路径 |
| `domain_permissions` | JSON string[] | `"[]"` | 授权域名 |
| `app_permissions` | JSON string[] | `"[]"` | 授权 App |
| `search_provider` | `"tavily" \| "serper" \| "duckduckgo"` | `"tavily"` | 搜索引擎 |
| `search_api_key` | string (encrypted) | `""` | 搜索 API Key |
| `auto_execute_enabled` | `"true" \| "false"` | `"false"` | 自动执行开关 |
| `daily_executions_reset_date` | string (YYYY-MM-DD) | `""` | 每日计数重置日期 |
| `daily_execution_count` | number string | `"0"` | 当日执行次数 |

### Builtin Tools 种子数据

| name | sensitivity | 模块 |
|------|------------|------|
| `read_file` | read | file-system |
| `write_file` | write | file-system |
| `list_dir` | read | file-system |
| `move_file` | write | file-system |
| `rename_file` | write | file-system |
| `create_folder` | write | file-system |
| `delete_file` | write | file-system |
| `batch_rename` | write | file-system |
| `open_url` | execute | browser |
| `navigate_to` | execute | browser |
| `click_selector` | execute | browser |
| `type_text` | execute | browser |
| `extract_text` | read | browser |
| `submit_form` | execute | browser |
| `search_web` | read | web-search |
| `read_editor_context` | read | copilot |
| `insert_suggestion` | write | copilot |

### 前端类型扩展 (`src/types.ts`)

```typescript
// 新增类型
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
  previewMarkdown: string   // diff 预览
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
```

### REST API 端点汇总

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/tools` | 列出所有注册工具 |
| GET | `/api/tools/available` | 按订阅级别过滤可用工具 |
| GET | `/api/executions/:sessionId` | 获取会话执行日志 |
| POST | `/api/executions/:id/confirm` | 确认敏感操作 |
| POST | `/api/executions/abort/:sessionId` | 中止会话所有操作 |
| GET | `/api/executions/:sessionId/export` | 导出日志 Markdown |
| GET | `/api/sandbox/permissions` | 获取所有沙盒权限 |
| PUT | `/api/sandbox/file-permissions` | 更新文件权限 |
| PUT | `/api/sandbox/domain-permissions` | 更新域名权限 |
| PUT | `/api/sandbox/app-permissions` | 更新 App 权限 |
| POST | `/api/sandbox/check-path` | 检查路径可访问性 |
| GET | `/api/subscription` | 获取订阅状态 |
| POST | `/api/subscription/activate` | 激活 license key |
| POST | `/api/chat/stream` | (改造) 支持 tool-calling |



---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Dangerous tools require confirmation

*For any* tool with sensitivity "write" or "execute", when the execution service processes an invocation, it SHALL return `needsConfirmation: true` and NOT execute the tool until explicit confirmation is received. *For any* tool with sensitivity "read", the execution service SHALL execute immediately without confirmation.

**Validates: Requirements 1.1, 1.4**

### Property 2: Idempotent migration and tool seeding

*For any* number of consecutive calls N (N >= 1) to `seedBuiltinTools()`, the `tools` table SHALL contain exactly the same set of rows (same count, same names, same schemas) as after a single call. No duplicate rows SHALL be created.

**Validates: Requirements 1.2, 10.4**

### Property 3: Tool name resolution

*For any* tool name string, `executeTool(name)` SHALL succeed if and only if a tool with that exact name exists in the `tools` table. For non-existent names, it SHALL return a structured error with message containing the unresolved name.

**Validates: Requirements 1.3**

### Property 4: Execution logging completeness

*For any* tool invocation (whether it succeeds, fails, or is aborted), the `tool_executions` table SHALL contain exactly one record with the correct `tool_name`, `parameters_json`, `result_status`, and a non-null `created_at`. If the invocation threw an error, `error_message` SHALL be non-null and `result_status` SHALL be "failed".

**Validates: Requirements 1.5, 1.6**

### Property 5: Settings persistence round-trip

*For any* valid JSON array of strings stored via `settingService.set(key, value)` where key is one of `file_permissions`, `domain_permissions`, `app_permissions`, reading it back via `settingService.get(key)` and parsing SHALL produce an array equal to the original. The same round-trip property holds for scalar string values like `search_provider` and `subscription_level`.

**Validates: Requirements 2.1, 2.2, 2.3, 5.8**

### Property 6: File path sandbox enforcement

*For any* file path P and any set of authorized folder paths F, `sandboxService.checkFilePath(P)` SHALL return `allowed: true` if and only if P is equal to or a descendant of at least one path in F. For all other paths, it SHALL return `allowed: false` with the error message "该路径未授权，请在设置中添加文件夹权限".

**Validates: Requirements 2.4**

### Property 7: Domain sandbox enforcement

*For any* URL U and any set of authorized domains D, `sandboxService.checkDomain(U)` SHALL return `allowed: true` if the hostname of U matches or is a subdomain of any domain in D. For non-matching domains, it SHALL return `needsConfirmation: true` with the domain extracted from U.

**Validates: Requirements 2.5**

### Property 8: File system operation limits

*For any* file with size S bytes, if S > 50 * 1024 * 1024 (50 MB), the file system tool SHALL reject the operation with message "文件超过 50MB 限制". *For any* batch operation with file count C, if C > 100, the tool SHALL reject with message "批量操作限 100 个文件/次". Operations within both limits SHALL proceed normally.

**Validates: Requirements 3.6, 3.7**

### Property 9: Browser action rate limiting

*For any* sequence of browser actions within a single session, the elapsed time between the completion of action N and the start of action N+1 SHALL be >= 1000 ms. If a caller attempts to invoke an action before the interval has elapsed, the service SHALL delay execution until the minimum interval is met.

**Validates: Requirements 4.5**

### Property 10: Single browser instance per session lifecycle

*For any* session ID, at most one Playwright browser instance SHALL be active at any time. Calling `launchBrowser(sessionId)` when an instance already exists SHALL reuse the existing instance. When the session ends or `closeBrowser(sessionId)` is called, the instance SHALL be closed and removed from the instance map, and `isActive(sessionId)` SHALL return false.

**Validates: Requirements 4.7, 4.11**

### Property 11: Search result structure and count invariant

*For any* search query, the returned results array SHALL have length <= 10, and every element SHALL contain non-empty `title`, `snippet`, and `url` string fields.

**Validates: Requirements 5.2, 5.3**

### Property 12: Subscription-based access control (V2.0 deferred)

> **V2.0 初期**：所有用户免费使用全部功能，此属性测试验证 `getLevel()` 始终返回 "pro" 且 `checkQuota()` 始终返回 allowed。待后续版本启用付费限制时再扩展测试。

*For any* tool invocation, `subscriptionService.getLevel()` SHALL return "pro" and `subscriptionService.checkQuota()` SHALL return `{ allowed: true }`. All tools SHALL be executable with no daily limit.

**Validates: Requirements 8.2, 8.3, 8.4, 8.5, 8.6 (deferred enforcement)**

### Property 13: API key encryption round-trip

*For any* non-empty string K, `decrypt(encrypt(K))` SHALL produce a string equal to K. The encrypted form SHALL differ from K (i.e., encryption is not identity).

**Validates: Requirements 5.9**

### Property 14: Copilot text-only filtering

*For any* file path, if the file extension indicates a binary or image format (e.g., .png, .jpg, .gif, .exe, .dll, .zip, .pdf), `copilotService` SHALL exclude it from context reading. Only text-based files (.ts, .js, .md, .txt, .json, .py, etc.) SHALL be read.

**Validates: Requirements 6.7**

### Property 15: Drag-drop file validation

*For any* list of dropped files: (a) if the list length > 5, the operation SHALL be rejected with message "每次最多拖入 5 个文件"; (b) for each file in a valid drop (length <= 5), if its extension is one of {pdf, docx, txt, md, csv, xlsx} the file SHALL be accepted for indexing, otherwise it SHALL be rejected with message "不支持该文件类型，请转换为文本格式后重试".

**Validates: Requirements 7.1, 7.3, 7.4, 7.5**

### Property 16: Indexing concurrency limit

*For any* batch of N files submitted for indexing (N <= 5), at most 2 files SHALL be in "indexing" status concurrently at any point in time. The remaining files SHALL wait in the queue until a slot becomes available.

**Validates: Requirements 7.6**

### Property 17: License and trial lifecycle (V2.0 deferred)

> **V2.0 初期**：所有用户免费使用全部功能，`getLevel()` 始终返回 "pro"。此属性保留完整设计，待后续版本启用付费限制时激活测试。

*For any* timestamp T: if T < `pro_trial_end` and no `license_key` is set, `getLevel()` SHALL return "pro". If T >= `pro_trial_end` and no valid `license_key` is present, `getLevel()` SHALL return "free". If a valid (correctly signed, non-expired) `license_key` is present, `getLevel()` SHALL return "pro" regardless of trial status.

**Validates: Requirements 8.7, 8.8, 8.9 (deferred enforcement)**

### Property 18: Execution entry completeness

*For any* `ToolExecution` record returned by `executionRepository.findBySessionId()`, the record SHALL have non-null `toolName` and `createdAt`. If `resultStatus` is "success" or "failed", `durationMs` SHALL be a non-negative integer. If `resultStatus` is "failed", `errorMessage` SHALL be non-null.

**Validates: Requirements 9.2, 9.3**

### Property 19: Cascade delete of execution records

*For any* session with N associated `tool_executions` records (N >= 0), deleting the session SHALL result in exactly 0 records remaining in `tool_executions` for that session ID.

**Validates: Requirements 9.6, 10.5**

### Property 20: Log export contains all entries

*For any* session with N execution records, the Markdown string produced by `executionService.exportLog(sessionId)` SHALL contain exactly N entry sections, each including the tool name and result status from the corresponding record.

**Validates: Requirements 9.7**

---

## Error Handling

### 错误分层策略

| 层级 | 错误类型 | 处理方式 |
|------|---------|---------|
| **Tool 层** | EACCES, EBUSY, ENOENT, 超时 | 捕获并返回结构化错误 `{ error: true, code, message }` |
| **Execution 层** | 权限拒绝、配额超限、工具未找到 | 拦截并返回用户友好消息，不执行工具 |
| **Sandbox 层** | 路径未授权、域名未授权 | 返回 `{ allowed: false, message }` |
| **Subscription 层** | 免费版限制、试用过期 | 返回限制消息 + 升级提示（V2.0 初期不启用） |
| **Chat 层** | LLM 错误、SSE 中断 | 复用现有 401/429 错误码映射 |
| **Browser 层** | stealth 被检测 | log 警告，前端提示"网站可能限制自动化，请手动操作" |

### 具体错误消息映射

```typescript
const ERROR_MESSAGES = {
  // Sandbox
  PATH_NOT_AUTHORIZED: '该路径未授权，请在设置中添加文件夹权限',
  OS_PERMISSION_DENIED: '系统权限不足，请以管理员身份运行或检查文件夹所有者',
  
  // File System
  FILE_TOO_LARGE: '文件超过 50MB 限制',
  BATCH_TOO_LARGE: '批量操作限 100 个文件/次',
  FILE_PERMISSION_ERROR: '操作失败：请检查文件夹权限',
  FILE_LOCKED: '文件被占用，请关闭相关程序后重试',
  
  // Browser
  ELEMENT_NOT_FOUND: '操作失败：未找到目标元素，请提供更多细节',
  BROWSER_MEMORY_EXCEEDED: '浏览器内存超限，已自动关闭',
  BROWSER_BOT_DETECTED: '网站可能限制自动化，请手动操作',
  
  // Search
  SEARCH_DAILY_LIMIT: '免费版每日搜索次数已用完，请升级 Pro',
  
  // Subscription
  PRO_REQUIRED: '该功能需要 Pro 订阅',
  DAILY_LIMIT_REACHED: '免费版每日执行次数已用完，请升级 Pro',
  TRIAL_EXPIRED: 'Pro 试用已结束，部分功能已锁定',
  
  // Drag RAG
  UNSUPPORTED_FILE_TYPE: '不支持该文件类型，请转换为文本格式后重试',
  TOO_MANY_FILES: '每次最多拖入 5 个文件',
  
  // Emergency
  ALL_ABORTED: '所有操作已中止',
} as const
```

### AbortController 管理

```typescript
// 每个 session 维护一个 AbortController 集合
const activeControllers = new Map<string, Set<AbortController>>()

// 紧急停止：遍历所有 controller 调用 abort()
function abortAll(sessionId: string): void {
  const controllers = activeControllers.get(sessionId)
  if (controllers) {
    for (const ctrl of controllers) ctrl.abort()
    controllers.clear()
  }
}
```

---

## Testing Strategy

### 双轨测试方法

本项目采用 **单元测试 + 属性测试** 双轨策略：

- **属性测试 (Property-Based Testing)**：使用 `fast-check` 库（项目已有依赖），验证上述 20 个 Correctness Properties。每个属性测试运行 **最少 100 次迭代**。
- **单元测试**：覆盖具体示例、边界条件和集成点。

### 属性测试配置

- 库：`fast-check`（已在 `server/src/__tests__/` 中使用）
- 测试运行器：`node:test`（已有模式）
- 每个测试文件头部标注：`// Feature: desktop-integration-assistant, Property {N}: {title}`
- 配置：`{ numRuns: 100 }`

### 测试文件规划

```
server/src/__tests__/
├── tool-registry.property.test.ts      # Property 1, 2, 3
├── execution.property.test.ts          # Property 4, 18, 19, 20
├── sandbox.property.test.ts            # Property 5, 6, 7
├── file-system.property.test.ts        # Property 8
├── browser.property.test.ts            # Property 9, 10
├── web-search.property.test.ts         # Property 11
├── subscription.property.test.ts       # Property 12, 17
├── crypto.property.test.ts             # Property 13
├── copilot.property.test.ts            # Property 14
├── drag-rag.property.test.ts           # Property 15, 16
```

### 单元测试覆盖点

- **示例测试**：builtin tools 种子数据正确性（8 个文件工具 + 6 个浏览器工具 + 1 个搜索工具 + 2 个 copilot 工具 = 17 个）、表结构验证、首次安装试用期设置
- **边界测试**：EACCES/EBUSY 错误消息、浏览器元素未找到重试、500MB 内存阈值、UTF-8 文件名
- **集成测试**：chat.service tool-calling 流程、SSE 事件序列（chunk → tool_call → confirmation_required → tool_result → done）

### 属性测试标注格式

每个属性测试必须包含注释标注：

```typescript
// Feature: desktop-integration-assistant, Property 1: Dangerous tools require confirmation
test('write/execute tools require confirmation, read tools do not', () => {
  fc.assert(
    fc.property(/* ... */),
    { numRuns: 100 }
  )
})
```
