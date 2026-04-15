# 技术设计文档：自主工作流 Agent（autonomous-workflow-agent）

## 概述

本设计文档描述 Desktop AI Agent V3.0 的核心架构升级——从"桌面集成助理"向"自主 Agent"的跃迁。系统在现有 Tauri v2 + React 19 + Node.js Express sidecar + SQLite 架构基础上，新增四大能力模块：

1. **工作流编排引擎**：自然语言 → DAG 分解 → 可视化编辑 → 拓扑执行 → 模板复用
2. **多 Agent 协作框架**：Supervisor + Specialist Agent 团队模式，支持自定义 Agent
3. **长期向量记忆**：基于 LanceDB 的用户偏好/任务摘要存储与检索
4. **自动化触发系统**：Cron 定时 + 文件系统/内部事件触发，后台无人值守执行

设计原则：
- **渐进式扩展**：新增 6 个 DDD 领域模块，不修改现有领域接口
- **渐进式验证**：先实现单 Agent 简单执行 → 多 Agent 协作 → 长期记忆 → 后台触发，逐步上线
- **复用现有基础设施**：SQLite（better-sqlite3）、LanceDB 向量存储、LangChain/LangGraph、SSE 流式通信
- **安全优先**：敏感操作确认机制、工具权限授权、崩溃恢复检查点


## 架构

### 系统架构总览

```mermaid
graph TB
    subgraph "Tauri v2 Shell"
        TrayManager["系统托盘管理<br/>TrayManager"]
        NotificationBridge["通知桥接<br/>Tauri Notification API"]
    end

    subgraph "React 19 Frontend"
        WorkflowEditor["工作流编辑器<br/>React Flow"]
        AgentManager["Agent 管理页"]
        MemoryManager["记忆管理页"]
        TriggerManager["触发器管理页"]
        ExecutionConsole["执行控制台"]
        RecoveryDialog["崩溃恢复对话框"]
        ConfirmDialog["敏感操作确认弹窗"]
        
        subgraph "Zustand Stores"
            WorkflowStore["workflowStore"]
            AgentStore["agentStore"]
            MemoryStore["memoryStore"]
            TriggerStore["triggerStore"]
        end
    end

    subgraph "Node.js Express Sidecar (server/src/domain/)"
        subgraph "新增领域模块"
            WorkflowDomain["workflow/<br/>entity + repo + service + router"]
            AgentDomain["agent/<br/>entity + repo + service + router"]
            MemoryDomain["memory/<br/>entity + repo + service + router"]
            TriggerDomain["trigger/<br/>entity + repo + service + router"]
        end

        subgraph "核心引擎"
            TaskPlanner["TaskPlanner<br/>LangGraph DAG 生成"]
            WorkflowEngine["WorkflowEngine<br/>拓扑执行 + 重试 + 检查点"]
            Orchestrator["Orchestrator<br/>LangGraph createSupervisor<br/>+ createReactAgent"]
            CronScheduler["CronScheduler<br/>node-cron 定时调度"]
            EventTrigger["EventTrigger<br/>chokidar 文件监控"]
        end

        subgraph "共享基础设施"
            DB["SQLite<br/>better-sqlite3"]
            VectorStore["LanceDB<br/>memory.lance"]
            LLM["LangChain ChatOpenAI"]
        end
    end

    WorkflowEditor --> WorkflowStore
    AgentManager --> AgentStore
    MemoryManager --> MemoryStore
    TriggerManager --> TriggerStore

    WorkflowStore -->|"HTTP /api/workflows"| WorkflowDomain
    AgentStore -->|"HTTP /api/agents"| AgentDomain
    MemoryStore -->|"HTTP /api/memories"| MemoryDomain
    TriggerStore -->|"HTTP /api/triggers"| TriggerDomain

    WorkflowDomain --> TaskPlanner
    WorkflowDomain --> WorkflowEngine
    WorkflowEngine --> Orchestrator
    Orchestrator --> LLM
    
    TriggerDomain --> CronScheduler
    TriggerDomain --> EventTrigger
    CronScheduler --> WorkflowEngine
    EventTrigger --> WorkflowEngine

    WorkflowEngine --> DB
    MemoryDomain --> VectorStore
    TaskPlanner --> LLM

    WorkflowEngine -->|"完成/失败"| NotificationBridge
    TrayManager --> NotificationBridge
```

> **注意**：所有后台任务（Cron/Event）在 Tauri tray 模式下运行，依赖 `tauri-plugin-notification` 和系统托盘 API。macOS/Windows/Linux 需分别测试后台权限和长时运行（24h+）稳定性。

### 新增后端领域模块

遵循现有 DDD 分层模式（entity → repository → service → router），新增 4 个领域：

```
server/src/domain/
├── workflow/                    # 工作流领域
│   ├── workflow.entity.ts       # Workflow, WorkflowNode, WorkflowEdge, WorkflowLog
│   ├── workflow.repository.ts   # CRUD + 状态查询
│   ├── workflow.service.ts      # TaskPlanner + WorkflowEngine 集成
│   ├── workflow.router.ts       # REST API
│   ├── task-planner.ts          # LangGraph DAG 生成器
│   ├── workflow-engine.ts       # 拓扑执行引擎
│   └── workflow-template.repository.ts  # 模板 CRUD
├── agent/                       # Agent 领域
│   ├── agent.entity.ts          # Agent, AgentRegistry
│   ├── agent.repository.ts      # CRUD
│   ├── agent.service.ts         # 内置 Agent 初始化 + 自定义 Agent 管理
│   ├── agent.router.ts          # REST API
│   └── orchestrator.ts          # Supervisor + Specialist 协调
├── memory/                      # 记忆领域
│   ├── memory.entity.ts         # MemoryEntry
│   ├── memory.repository.ts     # SQLite CRUD
│   ├── memory.service.ts        # 向量嵌入 + 检索 + 自动提取
│   └── memory.router.ts         # REST API
└── trigger/                     # 触发器领域
    ├── trigger.entity.ts        # Trigger (Cron + Event)
    ├── trigger.repository.ts    # CRUD
    ├── trigger.service.ts       # CronScheduler + EventTrigger 管理
    └── trigger.router.ts        # REST API
```

### 新增前端模块

```
src/
├── components/
│   ├── Workflow/                # 工作流相关组件
│   │   ├── WorkflowEditor.tsx   # React Flow 编辑器主组件
│   │   ├── NodePalette.tsx      # 节点拖拽面板
│   │   ├── NodeConfigPanel.tsx  # 节点属性编辑侧边栏
│   │   ├── ExecutionConsole.tsx # 实时执行日志
│   │   └── TemplateLibrary.tsx  # 模板库页面
│   ├── Agent/                   # Agent 管理
│   │   └── AgentManager.tsx     # Agent CRUD 页面
│   ├── Memory/                  # 记忆管理
│   │   └── MemoryManager.tsx    # 记忆列表 + 搜索 + 导入导出
│   └── Trigger/                 # 触发器管理
│       └── TriggerManager.tsx   # 触发器列表 + CRUD
├── stores/
│   ├── workflowStore.ts         # 工作流状态 + 执行监控
│   ├── agentStore.ts            # Agent 列表 + CRUD
│   ├── memoryStore.ts           # 记忆列表 + 搜索
│   └── triggerStore.ts          # 触发器列表 + CRUD
```


## 组件与接口

### 1. TaskPlanner（任务规划器）

**职责**：接收自然语言目标，通过 LangGraph 生成 DAG 工作流。

**文件**：`server/src/domain/workflow/task-planner.ts`

```typescript
import { ChatOpenAI } from '@langchain/openai'
import { StateGraph } from '@langchain/langgraph'

interface PlannerConfig {
  apiKey: string
  baseUrl: string
  model: string  // 推理模型（o1, Claude 3.5 Sonnet, Qwen-Max 等）
}

interface PlanResult {
  success: boolean
  workflow?: { nodes: WorkflowNode[]; edges: WorkflowEdge[] }
  clarificationQuestions?: string[]  // 目标模糊时返回澄清问题
  error?: string
  estimatedTokens?: number  // 预估 token 消耗
}

// 核心函数签名
export async function decomposeGoal(
  goal: string,
  config: PlannerConfig,
  memoryContext: string[],  // 从 MemoryService 注入的相关记忆
  signal: AbortSignal,      // 10s 超时控制
  tokenBudget?: number,     // 可选 token 预算上限（默认 50000）
): Promise<PlanResult>
```

**算法流程**：
1. 从 MemoryService 检索 top-3 相关记忆作为上下文
2. 构造 system prompt，包含可用工具列表 + 输出 JSON schema
3. 预估 token 消耗（基于目标长度 + 记忆上下文），若超过 tokenBudget 则返回 `{ success: false, error: "目标过于复杂，token 预算超限，请简化目标" }`
4. 调用推理模型，要求输出 `{ nodes: [...], edges: [...] }` JSON
5. 校验 DAG 合法性（有且仅有 1 个 start 节点、至少 1 个 end 节点、无环）
6. 节点数量限制 2-20，超出则要求模型精简
7. 若模型返回澄清问题，直接透传给前端

### 2. WorkflowEngine（工作流执行引擎）

**职责**：按拓扑序执行 DAG 节点，管理并发、重试、超时、检查点。

**文件**：`server/src/domain/workflow/workflow-engine.ts`

```typescript
interface EngineConfig {
  maxConcurrentWorkflows: number  // 默认 3
  nodeTimeoutMs: number           // 默认 60000
  maxRetries: number              // 默认 3
  retryBackoffMs: number[]        // [1000, 2000, 4000]
}

interface ExecutionEvent {
  type: 'node_start' | 'node_complete' | 'node_failed' | 'node_skipped' |
        'workflow_paused' | 'workflow_completed' | 'workflow_failed'
  workflowId: string
  nodeId?: string
  timestamp: number
  data?: Record<string, unknown>
}

type EventCallback = (event: ExecutionEvent) => void

export class WorkflowEngine {
  private runningCount: number
  private queue: { workflowId: string; priority: number }[]  // 优先级队列：用户手动触发 priority=1（高），自动触发 priority=0（低）
  private abortControllers: Map<string, AbortController>
  private tokenCounter: Map<string, number>  // 每个工作流的累计 token 消耗

  constructor(config: EngineConfig)

  // 启动执行（若超并发限制则排队）
  async startExecution(workflowId: string, onEvent: EventCallback): Promise<void>

  // 从检查点恢复执行
  async resumeFromCheckpoint(workflowId: string, onEvent: EventCallback): Promise<void>

  // 暂停 / 取消
  pauseExecution(workflowId: string): void
  cancelExecution(workflowId: string): void

  // 用户干预：跳过失败节点
  skipNode(workflowId: string, nodeId: string): void

  // 用户干预：手动修复后重试
  retryNode(workflowId: string, nodeId: string): void

  // 查询当前运行数
  getRunningCount(): number
}
```

**拓扑执行算法**：
```
1. 解析 graph_json 构建邻接表
2. 计算入度，找到 start 节点
3. 初始化 token 计数器（tokenCounter[workflowId] = 0）
4. BFS/Kahn 算法按拓扑序遍历：
   a. 对当前可执行节点（入度为 0 且前驱均完成）：
      - 检查 token 预算：若 tokenCounter >= 50000，interrupt 并汇总部分结果
      - 通过 Orchestrator 分配 Agent 执行
      - 设置 60s 超时定时器
      - 成功 → 记录 output，累加 token 消耗，更新 checkpoint，推进后继节点
      - 失败 → 指数退避重试（1s, 2s, 4s），3 次后暂停等待用户干预
   b. decision 节点：评估条件表达式，选择对应出边
5. 每个节点完成后持久化 checkpoint_json 到 workflows 表
6. 所有节点完成 → 标记 completed，发送通知
```

### 3. Orchestrator（多 Agent 协调器 — 基于 LangGraph 原生方案）

**职责**：使用 `@langchain/langgraph-supervisor` 和 `@langchain/langgraph/prebuilt` 构建 Supervisor + Specialist 多 Agent 团队，由 LLM 自动决策任务路由。

**设计决策**：不手搓 Agent 选择/协作逻辑，直接复用 LangGraph 生态的 `createReactAgent` + `createSupervisor`，获得以下开箱即用能力：
- ReAct 循环（自动 tool calling + 推理）
- Supervisor 自动路由（LLM 决策分配给哪个 Agent）
- 消息历史管理（`outputMode` 控制）
- Checkpointer 集成（状态持久化 / 崩溃恢复）
- Human-in-the-loop（interrupt 机制）

**文件**：`server/src/domain/agent/orchestrator.ts`

```typescript
import { createReactAgent } from '@langchain/langgraph/prebuilt'
import { createSupervisor } from '@langchain/langgraph-supervisor'
import { MemorySaver } from '@langchain/langgraph'
import { ChatOpenAI } from '@langchain/openai'
import { tool } from '@langchain/core/tools'
import { z } from 'zod'
import { agentRepository } from './agent.repository.js'

// ─── Tool 定义（每个 Specialist 绑定的工具）─────────────
// 工具通过 @langchain/core/tools 的 tool() 函数定义
// 示例：
const webSearchTool = tool(
  async ({ query }) => { /* 调用搜索 API */ },
  { name: 'web_search', description: '搜索网络信息', schema: z.object({ query: z.string() }) }
)

const readFileTool = tool(
  async ({ path }) => { /* 读取文件 */ },
  { name: 'read_file', description: '读取本地文件内容', schema: z.object({ path: z.string() }) }
)

// ... writeFileTool, codeExecuteTool, httpRequestTool 等

// ─── 工具注册表 ──────────────────────────────────────
// 所有可用工具的映射，Agent 通过 tools 字段引用
const toolRegistry: Record<string, ReturnType<typeof tool>> = {
  web_search: webSearchTool,
  read_file: readFileTool,
  write_file: writeFileTool,
  code_execute: codeExecuteTool,
  http_request: httpRequestTool,
}

// ─── 核心接口 ────────────────────────────────────────
interface OrchestratorConfig {
  apiKey: string
  baseUrl: string
  model: string
  tokenBudget?: number  // 默认 50000
}

interface OrchestratorResult {
  output: string
  tokensUsed: number
  messageRounds: number
}

// ─── 从数据库动态构建 Agent 团队 ─────────────────────
export function buildAgentTeam(config: OrchestratorConfig) {
  const llm = new ChatOpenAI({
    apiKey: config.apiKey,
    model: config.model,
    configuration: { baseURL: config.baseUrl },
  })

  // 从 agents 表读取所有 Agent（内置 + 自定义）
  const agentDefs = agentRepository.findAll()

  // 为每个 Agent 定义创建 LangGraph ReAct Agent
  const agents = agentDefs.map(def => {
    const agentTools = def.tools
      .map(t => toolRegistry[t])
      .filter(Boolean)

    return createReactAgent({
      llm,
      tools: agentTools,
      name: def.id,  // e.g. 'search-agent', 'file-agent'
      prompt: def.personaPrompt || `你是 ${def.name}，${def.description}`,
    })
  })

  // 创建 Supervisor（LLM 自动决策路由）
  const checkpointer = new MemorySaver()
  const supervisor = createSupervisor({
    agents,
    llm,
    prompt:
      '你是团队主管 Agent。根据当前任务需求，将子任务分配给最合适的专家 Agent。' +
      '如果任务完成，汇总结果并返回。如果某个 Agent 无法完成，尝试分配给其他 Agent。',
    outputMode: 'last_message',  // 只保留最终结果，避免消息爆炸
  })

  return supervisor.compile({ checkpointer })
}

// ─── 执行单个工作流节点 ──────────────────────────────
export async function executeNodeWithAgents(
  team: ReturnType<typeof buildAgentTeam>,
  nodeTask: string,
  input: Record<string, unknown>,
  threadId: string,  // 用于 checkpointer 的线程 ID
): Promise<OrchestratorResult> {
  const result = await team.invoke(
    { messages: [{ role: 'user', content: nodeTask }] },
    { configurable: { thread_id: threadId } },
  )

  // 从 result.messages 提取最终输出和 token 统计
  const lastMessage = result.messages[result.messages.length - 1]
  return {
    output: typeof lastMessage.content === 'string' ? lastMessage.content : JSON.stringify(lastMessage.content),
    tokensUsed: /* 从 callback 或 response metadata 提取 */ 0,
    messageRounds: result.messages.length,
  }
}
```

**与手搓方案的对比**：

| 维度 | 手搓 Orchestrator | LangGraph 原生方案 |
|------|-------------------|-------------------|
| Agent 路由 | 手写 tool matching 算法 | LLM 自动决策（更智能） |
| 协作通信 | 手动消息传递 | 内置 handoff 机制 |
| 状态持久化 | 手写 checkpoint | `MemorySaver` / 自定义 checkpointer |
| 重试/超时 | 手写逻辑 | LangGraph interrupt + resume |
| 消息历史 | 手动管理 | `outputMode` 一行配置 |
| 自定义 Agent | 需要大量胶水代码 | `createReactAgent` 几行搞定 |
| 多级层次 | 不支持 | `createSupervisor` 嵌套即可 |

**Token 预算控制**：通过 LangGraph 的 callback 机制在每次 LLM 调用后累计 token 使用量，超过 50k 时通过 `interrupt` 暂停执行。WorkflowEngine 维护全局 `tokenCounter` Map，每个工作流独立计数，超支时自动 interrupt 并汇总部分结果，前端显示 toast "任务过长，已部分完成" + 提供日志导出。

**协作轮次限制**：在 Supervisor prompt 中明确指示"最多 10 轮协作"，同时在 callback 中计数，超限时强制终止并汇总部分结果。

### 4. MemoryService（长期记忆服务）

**职责**：管理向量记忆的嵌入、存储、检索和生命周期。

**文件**：`server/src/domain/memory/memory.service.ts`

```typescript
export const memoryService = {
  // 存储新记忆（自动嵌入向量）
  async addMemory(content: string, category: MemoryCategory, sourceSessionId?: string): Promise<MemoryEntry>

  // 向量相似度检索 top-k（cosine similarity > 0.6）
  async retrieve(query: string, topK?: number): Promise<MemoryEntry[]>

  // 从工作流执行日志自动提取记忆（含 LLM 质量过滤）
  async extractFromWorkflowLog(workflowId: string): Promise<void>

  // 检测用户偏好语句并存储
  async detectAndStorePreference(message: string, sessionId: string): Promise<boolean>

  // LLM 质量过滤：判断提取的内容是否值得记忆（避免低质噪声）
  async isWorthRemembering(content: string): Promise<boolean>

  // 批量删除
  deleteMany(ids: string[]): void

  // 清除所有记忆
  deleteAll(): void

  // 导出 / 导入
  exportAll(): MemoryEntry[]
  importFromJson(entries: MemoryEntry[]): number

  // 容量管理（FIFO 淘汰）
  enforceCapacity(maxItems: number): void
}
```

**向量存储架构**：
- 复用现有 `server/src/shared/vector-store/lancedb.ts` 的 LanceDB 连接
- 新建独立表 `memories`（与知识库的 `docs` 表分离）
- 嵌入模型复用 `LocalEmbeddings`（Xenova/paraphrase-multilingual-MiniLM-L12-v2）
- SQLite `memories` 表存储元数据，LanceDB 存储向量

**记忆质量控制**：
- `extractFromWorkflowLog` 提取后调用 `isWorthRemembering(content)` 进行 LLM 质量过滤，避免低质噪声记忆污染检索结果
- 过滤 prompt："以下内容是否包含值得长期记忆的用户偏好、关键事实或任务结论？仅回答 yes/no"
- 过滤通过后才执行嵌入和存储

**首次索引优化**：
- 大量历史数据首次嵌入可能耗时 10-60s，采用异步后台索引
- 前端显示 loading 提示 "正在优化记忆索引，请稍候"
- 索引完成前 `retrieve()` 返回空结果而非阻塞

### 5. CronScheduler（定时调度器）

**文件**：`server/src/domain/trigger/cron-scheduler.ts`

```typescript
import cron from 'node-cron'

export class CronScheduler {
  private jobs: Map<string, cron.ScheduledTask>
  private maxActiveJobs: number  // 默认 20

  // 解析自然语言为 cron 表达式（通过 LLM），返回人类可读确认文本
  // 例如输入 "每周一上午9点" → { cronPattern: "0 9 * * 1", humanReadable: "每周一 09:00 (系统时区)" }
  async parseNaturalLanguage(description: string, config: ChatConfig): Promise<{ cronPattern: string; humanReadable: string }>

  // 注册定时任务
  register(triggerId: string, cronPattern: string, callback: () => Promise<void>): void

  // 启用 / 禁用
  enable(triggerId: string): void
  disable(triggerId: string): void

  // 移除
  remove(triggerId: string): void

  // 检测错过的执行
  detectMissedRuns(trigger: Trigger, lastStartupTime: number): number

  // 获取下次执行时间
  getNextRunTime(cronPattern: string): number
}
```

### 6. EventTrigger（事件触发器）

**文件**：`server/src/domain/trigger/event-trigger.ts`

```typescript
import chokidar from 'chokidar'

interface FileEventConfig {
  watchPath: string
  events: ('add' | 'change' | 'unlink')[]
}

export class EventTriggerManager {
  private watchers: Map<string, chokidar.FSWatcher>
  private debounceTimers: Map<string, NodeJS.Timeout>
  private debounceMs: number  // 默认 2000

  // 注册文件系统监控
  registerFileWatcher(triggerId: string, config: FileEventConfig, callback: () => Promise<void>): void

  // 注册内部事件监听
  registerInternalEvent(triggerId: string, eventType: string, callback: () => Promise<void>): void

  // 移除监控
  remove(triggerId: string): void

  // 检查路径可访问性
  async validatePath(watchPath: string): Promise<boolean>
}
```

### 7. REST API 接口

#### 工作流 API（`/api/workflows`）

| 方法 | 路径 | 描述 |
|------|------|------|
| POST | `/api/workflows/plan` | 自然语言目标分解为 DAG |
| GET | `/api/workflows` | 获取所有工作流列表 |
| GET | `/api/workflows/:id` | 获取工作流详情（含 graph_json） |
| PATCH | `/api/workflows/:id` | 更新工作流（编辑器保存） |
| POST | `/api/workflows/:id/execute` | 启动执行 |
| POST | `/api/workflows/:id/pause` | 暂停执行 |
| POST | `/api/workflows/:id/cancel` | 取消执行 |
| POST | `/api/workflows/:id/skip-node` | 跳过失败节点 |
| POST | `/api/workflows/:id/retry-node` | 重试失败节点 |
| DELETE | `/api/workflows/:id` | 删除工作流 |
| GET | `/api/workflows/:id/logs` | 获取执行日志 |
| GET | `/api/workflows/:id/logs/export` | 导出日志为 Markdown |
| GET | `/api/workflows/:id/events` | SSE 实时执行事件流 |

#### 模板 API（`/api/workflow-templates`）

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/workflow-templates` | 获取模板列表 |
| POST | `/api/workflow-templates` | 保存为模板 |
| POST | `/api/workflow-templates/:id/instantiate` | 从模板创建工作流 |
| DELETE | `/api/workflow-templates/:id` | 删除模板 |
| GET | `/api/workflow-templates/:id/export` | 导出模板 JSON |
| POST | `/api/workflow-templates/import` | 导入模板 JSON |

#### Agent API（`/api/agents`）

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/agents` | 获取所有 Agent（含内置） |
| POST | `/api/agents` | 创建自定义 Agent |
| PATCH | `/api/agents/:id` | 编辑 Agent |
| DELETE | `/api/agents/:id` | 删除 Agent（内置不可删） |

#### 记忆 API（`/api/memories`）

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/memories` | 分页列表（支持 category/time 过滤） |
| POST | `/api/memories/search` | 向量相似度搜索 |
| DELETE | `/api/memories` | 批量删除（body: { ids: [] }） |
| DELETE | `/api/memories/all` | 清除所有记忆 |
| GET | `/api/memories/export` | 导出 JSON |
| POST | `/api/memories/import` | 导入 JSON |

#### 触发器 API（`/api/triggers`）

| 方法 | 路径 | 描述 |
|------|------|------|
| GET | `/api/triggers` | 获取所有触发器 |
| POST | `/api/triggers` | 创建触发器 |
| PATCH | `/api/triggers/:id` | 编辑触发器 |
| PATCH | `/api/triggers/:id/toggle` | 启用/禁用 |
| POST | `/api/triggers/:id/test` | 手动测试触发 |
| DELETE | `/api/triggers/:id` | 删除触发器 |
| POST | `/api/triggers/parse-cron` | 自然语言 → cron 表达式 |


## 数据模型

### 数据库 Schema（SQLite）

#### 新增表

```sql
-- 工作流表
CREATE TABLE IF NOT EXISTS workflows (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  session_id        TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  status            TEXT NOT NULL DEFAULT 'draft',  -- draft/queued/running/paused/completed/failed
  graph_json        TEXT NOT NULL,                   -- DAG 结构 JSON
  checkpoint_json   TEXT,                            -- 当前执行状态快照
  last_checkpoint_at INTEGER,                        -- 最近检查点时间戳
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);

-- 工作流模板表
CREATE TABLE IF NOT EXISTS workflow_templates (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT,
  graph_json  TEXT NOT NULL,
  folder_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- 工作流执行日志表
CREATE TABLE IF NOT EXISTS workflow_logs (
  id            TEXT PRIMARY KEY,
  workflow_id   TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
  node_id       TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending',  -- pending/running/success/failed/skipped
  input_json    TEXT,
  output_json   TEXT,
  error_message TEXT,
  started_at    INTEGER,
  completed_at  INTEGER
);

-- Agent 表
CREATE TABLE IF NOT EXISTS agents (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  description    TEXT,
  persona_prompt TEXT,
  tools          TEXT NOT NULL DEFAULT '[]',  -- JSON array of tool names
  is_builtin     INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);

-- 记忆元数据表（向量存储在 LanceDB memory.lance）
CREATE TABLE IF NOT EXISTS memories (
  id                TEXT PRIMARY KEY,
  content           TEXT NOT NULL,
  category          TEXT NOT NULL,  -- preference/task_summary/fact
  source_session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  created_at        INTEGER NOT NULL,
  last_accessed_at  INTEGER NOT NULL
);

-- 触发器表（统一 cron + event）
CREATE TABLE IF NOT EXISTS triggers (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  type                  TEXT NOT NULL,           -- cron/event
  cron_pattern          TEXT,                    -- cron 类型专用
  event_config          TEXT,                    -- event 类型专用，JSON
  workflow_template_id  TEXT NOT NULL REFERENCES workflow_templates(id) ON DELETE CASCADE,
  enabled               INTEGER NOT NULL DEFAULT 1,
  status                TEXT NOT NULL DEFAULT 'active',  -- active/error
  last_run_at           INTEGER,
  next_run_at           INTEGER,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);
```

#### 新增 app_settings 键值

| Key | Default | 描述 |
|-----|---------|------|
| `memory_enabled` | `"true"` | 是否启用自动记忆收集 |
| `max_memory_items` | `"10000"` | 记忆条目上限 |
| `minimize_to_tray` | `"true"` | 关闭窗口时最小化到托盘 |
| `notification_email` | `""` | 邮件通知地址（空=不发） |
| `auto_execute_enabled` | `"true"` | 触发器自动执行开关 |
| `sensitive_ops_require_confirm` | `"true"` | 敏感操作需确认 |

### TypeScript 类型定义（`src/types.ts` 扩展）

```typescript
// ─── 工作流 ───────────────────────────────────────────
export type WorkflowStatus = 'draft' | 'queued' | 'running' | 'paused' | 'completed' | 'failed'
export type WorkflowNodeType = 'start' | 'action' | 'decision' | 'end'
export type WorkflowLogStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped'

export interface WorkflowNode {
  id: string
  type: WorkflowNodeType
  label: string
  toolBinding?: string        // action 节点绑定的工具名
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  position: { x: number; y: number }  // React Flow 布局坐标
}

export interface WorkflowEdge {
  id: string
  source: string   // source node id
  target: string   // target node id
  condition?: string  // decision 节点出边的条件表达式
}

export interface WorkflowGraph {
  nodes: WorkflowNode[]
  edges: WorkflowEdge[]
}

export interface Workflow {
  id: string
  name: string
  sessionId: string | null
  status: WorkflowStatus
  graphJson: WorkflowGraph
  checkpointJson: Record<string, unknown> | null
  lastCheckpointAt: number | null
  createdAt: number
  updatedAt: number
}

export interface WorkflowLog {
  id: string
  workflowId: string
  nodeId: string
  status: WorkflowLogStatus
  inputJson: Record<string, unknown> | null
  outputJson: Record<string, unknown> | null
  errorMessage: string | null
  startedAt: number | null
  completedAt: number | null
}

// ─── 工作流模板 ───────────────────────────────────────
export interface WorkflowTemplate {
  id: string
  name: string
  description: string | null
  graphJson: WorkflowGraph
  folderId: string | null
  createdAt: number
  updatedAt: number
}

// ─── Agent ────────────────────────────────────────────
export interface Agent {
  id: string
  name: string
  description: string | null
  personaPrompt: string | null
  tools: string[]       // 工具名列表
  isBuiltin: boolean
  createdAt: number
  updatedAt: number
}

// ─── 记忆 ─────────────────────────────────────────────
export type MemoryCategory = 'preference' | 'task_summary' | 'fact'

export interface MemoryEntry {
  id: string
  content: string
  category: MemoryCategory
  sourceSessionId: string | null
  createdAt: number
  lastAccessedAt: number
}

// ─── 触发器 ───────────────────────────────────────────
export type TriggerType = 'cron' | 'event'
export type TriggerStatus = 'active' | 'error'

export interface FileEventConfig {
  watchPath: string
  events: ('add' | 'change' | 'unlink')[]
}

export interface InternalEventConfig {
  eventType: 'workflow_completed' | 'memory_threshold'
  params?: Record<string, unknown>
}

export interface Trigger {
  id: string
  name: string
  type: TriggerType
  cronPattern: string | null
  eventConfig: FileEventConfig | InternalEventConfig | null
  workflowTemplateId: string
  enabled: boolean
  status: TriggerStatus
  lastRunAt: number | null
  nextRunAt: number | null
  createdAt: number
  updatedAt: number
}
```

### 实体关系图

```mermaid
erDiagram
    sessions ||--o{ workflows : "session_id (SET NULL)"
    workflows ||--o{ workflow_logs : "workflow_id (CASCADE)"
    workflow_templates ||--o{ triggers : "workflow_template_id (CASCADE)"
    folders ||--o{ workflow_templates : "folder_id (SET NULL)"
    sessions ||--o{ memories : "source_session_id (SET NULL)"

    workflows {
        text id PK
        text name
        text session_id FK
        text status
        text graph_json
        text checkpoint_json
        integer last_checkpoint_at
        integer created_at
        integer updated_at
    }

    workflow_templates {
        text id PK
        text name
        text description
        text graph_json
        text folder_id FK
        integer created_at
        integer updated_at
    }

    workflow_logs {
        text id PK
        text workflow_id FK
        text node_id
        text status
        text input_json
        text output_json
        text error_message
        integer started_at
        integer completed_at
    }

    agents {
        text id PK
        text name
        text description
        text persona_prompt
        text tools
        integer is_builtin
        integer created_at
        integer updated_at
    }

    memories {
        text id PK
        text content
        text category
        text source_session_id FK
        integer created_at
        integer last_accessed_at
    }

    triggers {
        text id PK
        text name
        text type
        text cron_pattern
        text event_config
        text workflow_template_id FK
        integer enabled
        text status
        integer last_run_at
        integer next_run_at
        integer created_at
        integer updated_at
    }
```

### 数据库迁移策略

沿用现有 `db.ts` 的 migration guard 模式（检查表/列是否存在再创建），在 `server/src/shared/db.ts` 末尾追加：

```typescript
// ─── V3 Migrations ────────────────────────────────────
const v3Tables = ['workflows', 'workflow_templates', 'workflow_logs', 'agents', 'memories', 'triggers']
for (const table of v3Tables) {
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)
  if (!exists) {
    db.exec(/* 对应的 CREATE TABLE 语句 */)
  }
}

// 初始化默认 app_settings
const defaultSettings = {
  memory_enabled: 'true',
  max_memory_items: '10000',
  minimize_to_tray: 'true',
  notification_email: '',
  auto_execute_enabled: 'true',
  sensitive_ops_require_confirm: 'true',
}
for (const [key, value] of Object.entries(defaultSettings)) {
  db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)').run(key, value)
}

// 初始化 4 个内置 Agent
const builtinAgents = [
  { id: 'search-agent', name: 'Search Agent', description: '网络搜索', tools: '["web_search"]' },
  { id: 'file-agent', name: 'File Agent', description: '文件读写', tools: '["read_file","write_file"]' },
  { id: 'code-agent', name: 'Code Agent', description: '代码生成与执行', tools: '["code_execute"]' },
  { id: 'api-agent', name: 'API Agent', description: 'HTTP API 调用', tools: '["http_request"]' },
]
for (const agent of builtinAgents) {
  db.prepare('INSERT OR IGNORE INTO agents (id, name, description, persona_prompt, tools, is_builtin, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)')
    .run(agent.id, agent.name, agent.description, '', agent.tools, Date.now(), Date.now())
}
```


## 正确性属性

*正确性属性是指在系统所有合法执行路径中都应成立的特征或行为——本质上是对系统应做什么的形式化陈述。属性是连接人类可读规格说明与机器可验证正确性保证之间的桥梁。*

### Property 1: 工作流图结构合法性

*For any* 工作流图（WorkflowGraph），以下结构不变量必须同时成立：
- 所有节点的 type 必须是 `start`、`action`、`decision`、`end` 之一
- 每个节点必须包含 id、type、label 字段；action 节点必须包含 toolBinding
- 每条边的 source 和 target 必须引用图中存在的节点 ID
- 节点数量在 [2, 20] 范围内

**Validates: Requirements 1.3, 1.4, 1.5, 1.6**

### Property 2: 工作流持久化往返一致性

*For any* 合法的 WorkflowGraph，将其序列化为 JSON 存入 `workflows` 表后再读取并反序列化，得到的图结构应与原始图等价（节点集合和边集合相同）。

**Validates: Requirements 1.7**

### Property 3: DAG 验证器正确性

*For any* 图结构，DAG 验证函数应满足：
- 恰好包含 1 个 start 节点且至少 1 个 end 节点时返回 valid
- 包含环时返回 invalid 并标识参与环的节点
- 缺少 start 或 end 节点时返回 invalid

**Validates: Requirements 2.6**

### Property 4: 节点删除级联清理边

*For any* 工作流图和图中任意节点，删除该节点后，所有以该节点为 source 或 target 的边也应被移除，且其余节点和边不受影响。

**Validates: Requirements 2.3**

### Property 5: 拓扑序执行顺序

*For any* 合法 DAG，WorkflowEngine 的执行顺序必须是该 DAG 的一个有效拓扑排序——即对于每条边 (u, v)，节点 u 的执行完成时间必须早于节点 v 的开始时间。

**Validates: Requirements 3.1**

### Property 6: 工作流并发限制

*For any* 数量的工作流执行请求，同时处于 `running` 状态的工作流数量不超过 3；超出的工作流状态为 `queued`。

**Validates: Requirements 3.2**

### Property 7: 节点执行日志完整性

*For any* 已完成执行的工作流节点，`workflow_logs` 表中必须存在对应记录，且包含 workflow_id、node_id、status、started_at、completed_at 字段，且 completed_at >= started_at。

**Validates: Requirements 3.5**

### Property 8: 失败重试与暂停不变量

*For any* 执行失败的工作流节点，重试次数不超过 3 次；若 3 次重试后仍失败，工作流状态必须变为 `paused`。

**Validates: Requirements 3.7, 3.8**

### Property 9: 跳过节点的下游传播

*For any* DAG 中被跳过的节点，仅不依赖该节点输出的下游节点继续执行；直接或间接依赖该节点的下游节点不应被执行（除非有其他路径提供输入）。

**Validates: Requirements 3.9**

### Property 10: 工作流终态判定

*For any* 工作流，当所有节点均处于终态（success 或 skipped）时，工作流状态必须为 `completed`。

**Validates: Requirements 3.10**

### Property 11: 模板持久化往返一致性

*For any* 合法的 WorkflowGraph，保存为模板后再读取，graph_json 应与原始图等价。

**Validates: Requirements 4.2**

### Property 12: 模板实例化保真

*For any* 工作流模板，从模板创建新工作流实例后，实例的 graph_json 中的节点集合和边集合应与模板完全一致（ID 可不同）。

**Validates: Requirements 4.4**

### Property 13: 模板删除不影响已有工作流

*For any* 从模板创建的工作流实例，删除源模板后，该工作流实例的 graph_json 和执行日志应完整保留。

**Validates: Requirements 4.6**

### Property 14: 模板导出导入往返

*For any* 工作流模板，导出为 JSON 文件后再导入，应产生等价的模板（name、description、graph_json 一致）。

**Validates: Requirements 4.7**

### Property 15: Agent 选择匹配工具绑定

*For any* 工作流节点的 toolBinding 和 Agent 注册表，Orchestrator 选择的 Agent 的 tools 列表必须包含该 toolBinding；自定义 Agent 与内置 Agent 在选择逻辑中被同等对待。

**Validates: Requirements 5.3, 6.4**

### Property 16: 协作轮次上限

*For any* 单个工作流节点的多 Agent 协作过程，消息轮次不超过 10 轮。

**Validates: Requirements 5.7**

### Property 17: Token 预算不变量

*For any* 工作流执行过程，累计消耗的 token 数不超过 50,000；超支时通过 interrupt 暂停执行并汇总部分结果返回给用户。

**Validates: Requirements 5.8**

### Property 18: 自定义 Agent 创建往返

*For any* 合法的 Agent 创建输入（name、description、persona_prompt、tools），创建后从 `agents` 表读取的记录应包含所有提供的字段且值一致。

**Validates: Requirements 6.2, 6.3**

### Property 19: 内置 Agent 不可删除

*For any* `is_builtin = true` 的 Agent，删除操作应被拒绝并返回错误。

**Validates: Requirements 6.6**

### Property 20: Agent 删除引用检查

*For any* 被活跃工作流（status 为 running 或 queued）引用的自定义 Agent，删除时应返回警告信息包含引用工作流数量。

**Validates: Requirements 6.5**

### Property 21: 记忆检索相似度阈值

*For any* 查询，MemoryService 返回的记忆条目的余弦相似度均 > 0.6，且数量不超过 top-k（默认 3）。

**Validates: Requirements 7.5**

### Property 22: 记忆容量 FIFO 淘汰

*For any* 记忆插入操作，若当前条目数已达上限（默认 10,000），则最早创建的条目应被删除，总数不超过上限。

**Validates: Requirements 7.6**

### Property 23: 记忆批量删除

*For any* 选中的记忆 ID 集合，执行批量删除后，这些 ID 对应的记忆条目不再存在于数据库中。

**Validates: Requirements 8.4**

### Property 24: 记忆开关控制

*For any* `memory_enabled` 设置为 `false` 的状态，MemoryService 的自动提取和检索操作应被跳过（不执行嵌入计算，不返回记忆上下文）。

**Validates: Requirements 8.5, 8.6**

### Property 25: 记忆过滤查询

*For any* category 和时间范围过滤条件，返回的记忆条目必须全部满足指定的 category 且 created_at 在指定时间范围内。

**Validates: Requirements 8.8**

### Property 26: 记忆导出导入往返

*For any* 记忆条目集合，导出为 JSON 后再导入，应产生等价的条目集合（content、category、created_at 一致）。

**Validates: Requirements 8.9**

### Property 27: 触发器持久化往返

*For any* 合法的触发器配置（cron 或 event 类型），持久化到 `triggers` 表后再读取，所有字段应与原始配置一致。

**Validates: Requirements 9.2, 10.4**

### Property 28: 活跃触发器数量上限

*For any* 触发器启用操作，活跃（enabled=true）触发器总数不超过 20。

**Validates: Requirements 9.4**

### Property 29: 错过执行检测

*For any* cron 触发器和上次启动时间，检测到的错过执行次数应等于在离线期间应触发的次数（基于 cron_pattern 和时间差计算）。

**Validates: Requirements 9.7**

### Property 30: 文件事件去抖

*For any* 在 2 秒窗口内的连续文件事件序列，仅触发一次工作流执行。

**Validates: Requirements 10.3**

### Property 31: 不可访问路径标记错误

*For any* 不存在或不可访问的监控路径，对应的事件触发器状态应被标记为 `error`。

**Validates: Requirements 10.6**

### Property 32: V3 数据库迁移完整性

*For any* 已有数据库状态（包含 V2 表和数据），运行 V3 迁移后：
- 6 个新表（workflows、workflow_templates、workflow_logs、agents、memories、triggers）均存在且列定义正确
- 现有表的数据不受影响

**Validates: Requirements 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7**

### Property 33: 外键 SET NULL 行为

*For any* 关联了 session 的 workflow，删除该 session 后 workflow.session_id 应为 NULL 且 workflow 记录保留；*For any* 关联了 folder 的 workflow_template，删除该 folder 后 template.folder_id 应为 NULL 且 template 记录保留。

**Validates: Requirements 12.9, 12.10**

### Property 34: 操作安全分类确定性

*For any* 工作流节点动作，安全分类函数应将 read/search/summarize 归为 safe，将 write_file/send_email/http_post/http_put/http_delete/code_execute 归为 sensitive，且分类结果是确定性的（相同输入总是相同输出）。

**Validates: Requirements 13.2**

### Property 35: 敏感操作确认机制

*For any* 敏感操作，当 `sensitive_ops_require_confirm` 为 `true` 时执行应暂停等待确认；当为 `false` 时应直接执行不暂停。

**Validates: Requirements 13.3, 13.5**

### Property 36: 崩溃恢复发现中断工作流

*For any* 数据库中 status 为 `running` 或 `paused` 的工作流，启动时恢复查询应返回这些工作流。

**Validates: Requirements 14.1**

### Property 37: 检查点恢复从正确节点继续

*For any* 有检查点数据的工作流，恢复执行时应从 workflow_logs 中最后一个 status=success 的节点之后的下一个待执行节点开始。

**Validates: Requirements 14.3**

### Property 38: 节点完成后检查点持久化

*For any* 工作流节点执行完成后，`workflows` 表的 checkpoint_json 和 last_checkpoint_at 应被更新，且 last_checkpoint_at >= 节点的 completed_at。

**Validates: Requirements 14.4, 14.5**

### Property 39: 执行日志 Markdown 导出完整性

*For any* 工作流的执行日志集合，导出为 Markdown 后应包含每条日志的 node_id、status、started_at、completed_at 信息。

**Validates: Requirements 14.6**


## 错误处理

### 分层错误处理策略

#### 1. TaskPlanner 错误

| 错误场景 | 处理方式 | HTTP 状态码 | 用户感知 |
|----------|----------|-------------|----------|
| 未配置推理模型 | 返回 `{ needsConfig: true, message: "请先配置推理模型" }` | 400 | 弹出模型配置引导 |
| 分解超时（>10s） | AbortController 取消，返回超时错误消息 | 408 | toast "任务分解超时，请简化目标描述后重试" |
| 目标模糊 | 返回澄清问题列表，前端展示在聊天中 | 200（正常响应） | 聊天中显示编号问题列表 |
| LLM API 错误（401/429） | 透传错误码和消息 | 401/429 | toast "API Key 无效" 或 "请求频率超限" |
| 生成的 DAG 不合法 | 重试一次，仍失败则返回错误 | 422 | toast "生成的工作流结构无效，请重新描述" |
| Token 预算预估超限 | 拒绝分解，返回错误 | 400 | toast "目标过于复杂，请简化目标描述" |

#### 2. WorkflowEngine 错误

| 错误场景 | 处理方式 | 用户感知 |
|----------|----------|----------|
| 节点执行超时（60s） | 视为失败，进入重试逻辑 | 执行控制台显示超时警告 |
| 节点执行失败 | 指数退避重试 3 次（1s, 2s, 4s） | 节点闪烁黄色，控制台显示重试计数 |
| 3 次重试后仍失败 | 暂停工作流，通知前端弹出干预选项 | 节点变红，弹出"跳过/重试/终止"选项 |
| 并发超限（>3） | 新工作流排队，返回 queued 状态 | toast "工作流已排队，当前有 N 个正在执行" |
| Token 预算耗尽 | interrupt + 汇总部分结果，通知用户 | toast "任务过长，已部分完成" + 日志导出按钮 |
| 协作轮次超限（>10） | 终止协作，返回部分结果，记录警告日志 | 控制台显示 "协作轮次超限，已返回部分结果" |

#### 3. Orchestrator 错误

| 错误场景 | 处理方式 | 用户感知 |
|----------|----------|----------|
| 无匹配 Agent | Supervisor Agent 直接执行，或升级给用户 | 团队日志显示 "无匹配专家，主管直接处理" |
| Agent 执行超时（60s） | 尝试分配替代 Agent；无替代则升级给用户 | 团队日志显示重分配过程 |
| Agent 返回无效结果 | 记录错误日志，重试或升级 | 团队日志显示错误详情 |

#### 4. Trigger 错误

| 错误场景 | 处理方式 | 用户感知 |
|----------|----------|----------|
| Cron 表达式无效 | 创建时校验，返回 400 | 提示 "无法理解时间描述，请用更明确的表达" |
| Cron 自然语言解析歧义 | 返回人类可读确认文本 | 显示 "将在每周一 09:00 执行，确认？" |
| 监控路径不可访问 | 标记触发器 status=error，发送系统通知 | 系统通知 + 触发器列表显示红色错误状态 |
| 触发器数量超限（>20） | 拒绝启用，返回 400 | toast "活跃触发器已达上限（20个）" |
| 离线期间错过执行 | 启动时检测，提示用户选择补执行策略 | 弹窗 "错过 N 次执行" + 补执行选项 |

#### 5. 崩溃恢复

| 错误场景 | 处理方式 |
|----------|----------|
| 应用崩溃重启 | 查询 status=running/paused 的工作流，展示恢复对话框 |
| 检查点数据损坏 | 提供"重新开始"选项，从头执行 |
| 数据库迁移失败 | 记录错误日志，不阻塞应用启动，降级运行 |

### 前端错误处理

- 所有 API 调用统一在 Zustand store 的 action 中 try/catch
- 网络错误显示 toast 通知
- 敏感操作确认弹窗使用 Promise 模式等待用户响应
- SSE 连接断开时自动重连（最多 3 次）
- 工作流编辑器的 DAG 验证错误实时显示在节点旁

### 错误码映射

| HTTP 状态码 | 含义 |
|-------------|------|
| 400 | 请求参数无效（无效 cron、缺少必填字段等） |
| 401 | API Key 无效 |
| 404 | 资源不存在（工作流/Agent/模板/触发器） |
| 408 | 操作超时（任务分解超时） |
| 409 | 冲突（删除正在使用的 Agent） |
| 422 | 数据不合法（DAG 验证失败） |
| 429 | 频率超限 / 并发超限 |
| 500 | 服务器内部错误 |


## 平台兼容性注意事项

| 平台 | 关注点 | 测试要求 |
|------|--------|----------|
| macOS | 托盘模式需 `NSApplication` 后台权限；chokidar 需文件系统访问权限 | 测试 24h+ 长时运行稳定性 |
| Windows | 系统托盘 API 差异；文件路径分隔符；UAC 权限 | 测试 Windows Defender 对后台进程的影响 |
| Linux | 托盘支持依赖桌面环境（GNOME/KDE）；通知 API 差异 | 测试主流桌面环境兼容性 |

**Kick-off 前需验证**：
- FloatWindow / Tray 模式的 macOS/Windows/Linux 兼容性
- LangGraph 复杂 DAG（10+ 节点）的 token 消耗实测
- LanceDB 首次索引的耗时优化（目标 < 5s）


## 测试策略

### 双轨测试方法

本项目采用单元测试 + 属性测试互补的双轨策略：

- **单元测试**：验证具体示例、边界条件、集成点
- **属性测试**：验证跨所有输入的通用属性，通过随机化实现全面覆盖

两者互补：单元测试捕获具体 bug，属性测试验证通用正确性。

### 属性测试配置

- **库**：`fast-check`（已在项目中安装）
- **运行器**：`node:test`（与现有测试一致）
- **每个属性测试最少 100 次迭代**
- **每个测试必须注释引用设计文档中的属性编号**
- **标签格式**：`Feature: autonomous-workflow-agent, Property {N}: {property_text}`

### 测试文件组织

```
server/src/__tests__/
├── workflow.property.test.ts      # Property 1-10: 工作流图、引擎、执行
├── workflow-template.property.test.ts  # Property 11-14: 模板管理
├── agent.property.test.ts         # Property 15-20: Agent 选择、CRUD
├── memory.property.test.ts        # Property 21-26: 记忆存储、检索、管理
├── trigger.property.test.ts       # Property 27-31: 触发器持久化、调度
├── migration.property.test.ts     # Property 32-33: 数据库迁移
├── security.property.test.ts      # Property 34-35: 安全分类、确认机制
├── recovery.property.test.ts      # Property 36-39: 崩溃恢复、检查点
```

### 属性测试与设计属性映射

| 测试文件 | 覆盖属性 | 关键生成器 |
|----------|----------|-----------|
| workflow.property.test.ts | P1-P10 | `fc.record` 生成随机 WorkflowNode/Edge，`fc.array` 组合为 DAG |
| workflow-template.property.test.ts | P11-P14 | 复用 workflow 生成器，加 name/description |
| agent.property.test.ts | P15-P20 | `fc.record` 生成 Agent，`fc.subarray` 选择 tools |
| memory.property.test.ts | P21-P26 | `fc.string` 生成 content，`fc.constantFrom` 选择 category |
| trigger.property.test.ts | P27-P31 | `fc.oneof` 生成 cron/event 配置 |
| migration.property.test.ts | P32-P33 | 预填充 V2 数据后运行迁移 |
| security.property.test.ts | P34-P35 | `fc.constantFrom` 生成操作类型 |
| recovery.property.test.ts | P36-P39 | 生成带检查点的工作流状态 |

### 单元测试覆盖

单元测试聚焦于属性测试不易覆盖的场景：

- **具体示例**：4 个内置 Agent 初始化验证（Req 5.2）、默认 app_settings 初始化（Req 12.8）
- **边界条件**：节点超时 60s（Req 3.3）、空工作流图验证、单节点 DAG
- **集成测试**：SSE 事件流连接/断开、LLM API 调用 mock、文件系统事件触发
- **UI 交互**：React Flow 编辑器渲染（通过 React Testing Library）

### 测试示例

```typescript
// Feature: autonomous-workflow-agent, Property 3: DAG 验证器正确性
import fc from 'fast-check'
import { validateDAG } from '../domain/workflow/dag-validator.js'

// 生成合法 DAG 的 arbitrary
const validDAGArb = fc.integer({ min: 2, max: 10 }).chain(nodeCount => {
  const nodes = Array.from({ length: nodeCount }, (_, i) => ({
    id: `node-${i}`,
    type: i === 0 ? 'start' : i === nodeCount - 1 ? 'end' : fc.sample(fc.constantFrom('action', 'decision'), 1)[0],
    label: `Node ${i}`,
  }))
  // 生成不含环的边（只允许 i → j where i < j）
  return fc.array(
    fc.tuple(
      fc.integer({ min: 0, max: nodeCount - 2 }),
      fc.integer({ min: 1, max: nodeCount - 1 })
    ).filter(([s, t]) => s < t),
    { minLength: nodeCount - 1, maxLength: nodeCount * 2 }
  ).map(edges => ({
    nodes,
    edges: edges.map(([s, t], i) => ({ id: `edge-${i}`, source: `node-${s}`, target: `node-${t}` }))
  }))
})

test('valid DAGs pass validation', () => {
  fc.assert(
    fc.property(validDAGArb, (graph) => {
      const result = validateDAG(graph)
      assert.equal(result.valid, true)
    }),
    { numRuns: 100 }
  )
})
```

### 新增依赖

**server/package.json**（生产依赖）：
- `@langchain/langgraph` — LangGraph 状态图、ReAct Agent、Checkpointer
- `@langchain/langgraph-supervisor` — 多 Agent Supervisor 编排（`createSupervisor`）
- `zod` — Tool input schema 定义（LangGraph tool 依赖）
- `node-cron` — Cron 定时调度
- `chokidar` — 文件系统监控（已在项目 node_modules 中）
- `nodemailer` — 邮件通知（可选）

**前端 package.json**（生产依赖）：
- `@xyflow/react` — React Flow 工作流编辑器
- `elkjs` — DAG 自动布局算法

**测试依赖**（已有）：
- `fast-check` — 属性测试
- `vitest` — 测试运行器

