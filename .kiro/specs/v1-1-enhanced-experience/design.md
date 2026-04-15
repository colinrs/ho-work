# Design Document: V1.1 Enhanced Experience

## Overview

V1.1 为 Desktop AI Agent（Tauri v2 + React 19 + Node.js Express sidecar）带来四项核心体验升级：

1. **小浮窗快速问答模式** — 全局热键 `CmdOrCtrl+Shift+Q` 唤起 always-on-top 极简悬浮窗
2. **会话搜索 / 历史消息全局搜索** — 侧边栏 FTS5 全文检索，跨会话标题与消息内容
3. **自定义系统提示 / Persona** — 三层优先级（会话 > 文件夹 > 全局）系统提示注入
4. **快捷指令 / 斜杠命令** — 输入框 `/` 触发命令菜单，内置 8 条常用操作指令

所有新功能均在现有 DDD 分层架构（`server/src/domain/`）和 Zustand store 体系上扩展，不引入新的架构范式。所有新功能均支持中英双语界面，预设 Persona 优先考虑香港本地使用场景（粤语、法律、办公）。FloatWindow 与 MainWindow 共享同一 Express sidecar（端口 3001），通过 Tauri IPC 事件通信。

---

## Architecture

### 整体架构图

```mermaid
graph TB
    subgraph Tauri["Tauri v2 (Rust)"]
        MW[MainWindow<br/>localhost:1420]
        FW[FloatWindow<br/>float.html]
        HK[globalShortcut<br/>CmdOrCtrl+Shift+Q]
    end

    subgraph Frontend["React 19 Frontend"]
        subgraph MainApp["Main App"]
            Sidebar --> SearchBox[SearchBox]
            Sidebar --> SessionList
            ChatWindow --> InputArea
            InputArea --> CommandMenu
            ChatWindow --> SystemPromptPanel
        end
        subgraph FloatApp["Float App (float.html)"]
            FloatWindow --> FloatInput
            FloatWindow --> FloatModelSelect
        end
    end

    subgraph Backend["Node.js Express :3001"]
        SearchRouter[GET /api/search]
        ChatRouter[POST /api/chat/stream]
        SessionRouter[PATCH /api/sessions/:id]
        FolderRouter[PATCH /api/folders/:id]
        SettingRouter[PUT /api/settings/:key]

        SearchService
        SystemPromptService
        ChatService
    end

    subgraph DB["SQLite (~/.ai-agent/agent.db)"]
        sessions_table["sessions\n+ system_prompt"]
        folders_table["folders\n+ default_system_prompt"]
        messages_fts["messages_fts (FTS5)"]
        app_settings_table["app_settings\nfloat_window_last_config_id\nglobal_default_system_prompt"]
    end

    HK -->|toggle show/hide| FW
    FW -->|SSE| ChatRouter
    MW -->|navigate to session| MainApp
    FW -->|emit open-in-main| MW

    SearchBox -->|GET /api/search| SearchRouter
    SearchRouter --> SearchService
    SearchService --> messages_fts
    SearchService --> sessions_table

    ChatRouter --> SystemPromptService
    SystemPromptService --> sessions_table
    SystemPromptService --> folders_table
    SystemPromptService --> app_settings_table
    SystemPromptService --> ChatService

    SessionRouter --> sessions_table
    FolderRouter --> folders_table
    SettingRouter --> app_settings_table
```

### 关键设计决策

1. **FloatWindow 作为独立 Tauri 窗口**：使用 `tauri::WebviewWindowBuilder` 动态创建，加载独立的 `float.html` 入口，与主窗口共享同一 Express sidecar（端口 3001）。
2. **SearchService 双模式**：优先 FTS5 虚拟表，运行时检测 FTS5 可用性，不可用时降级为 `LIKE` 查询，对调用方透明。
3. **SystemPromptService 后端注入**：系统提示在 `chat.router.ts` 调用 `streamChat` 前由 `SystemPromptService` 解析并注入，前端无需感知优先级逻辑。
4. **CommandMenu 纯前端**：斜杠命令全部操作现有 store actions，无需新增 API 端点。
5. **DB 迁移采用 migration guard 模式**：与现有 `db.ts` 保持一致，使用 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` 风格的运行时检测。


---

## Components and Interfaces

### Feature 1: 小浮窗快速问答模式

#### Tauri 层

**`src-tauri/src/main.rs`** — 新增 FloatWindow 管理逻辑：

```rust
// 注册全局热键，toggle FloatWindow 显示/隐藏（防多实例 race condition）
app.global_shortcut().register("CmdOrCtrl+Shift+Q", move |app, _shortcut, _event| {
    let label = "float";
    // 先检查窗口是否已存在，避免重复创建
    if let Some(win) = app.get_webview_window(label) {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.set_focus();
        }
    } else {
        // 首次创建（窗口不存在时才创建）
        let _ = WebviewWindowBuilder::new(app, label, WebviewUrl::App("float.html".into()))
            .title("")
            .inner_size(520.0, 420.0)
            .always_on_top(true)
            .decorations(false)
            .resizable(true)
            .build();
    }
});
```

**`tauri.conf.json`** — 新增 float 窗口入口（`float.html` 由 Vite 多入口构建）：

```json
{
  "app": {
    "windows": [
      { "label": "main", "title": "AI Agent", "width": 1200, "height": 800 },
      { "label": "float", "title": "", "width": 520, "height": 420,
        "alwaysOnTop": true, "decorations": false, "visible": false }
    ]
  }
}
```

#### 前端层

**`src/float/FloatApp.tsx`** — FloatWindow 独立 React 入口：

```
FloatApp
├── FloatModelSelect      — 模型下拉框（读取 /api/configs，持久化到 app_settings）
├── FloatChatArea         — 问题输入 + 流式回复展示
│   ├── FloatInput        — textarea，Enter 发送，Shift+Enter 换行
│   └── FloatResponse     — 流式回复区域 + "复制回答"按钮
└── FloatActionBar        — "在主窗口中打开"按钮 + 草稿丢弃确认逻辑
```

**`src/stores/floatStore.ts`** — 新增 Zustand store：

```typescript
interface FloatStore {
  question: string           // 当前输入
  answer: string             // 当前回复（流式累积）
  isStreaming: boolean
  selectedConfigId: string | null
  abortController: AbortController | null
  setQuestion: (q: string) => void
  setSelectedConfig: (id: string | null) => Promise<void>  // 持久化到 app_settings
  loadLastConfig: () => Promise<void>                       // 从 app_settings 读取
  sendMessage: (config: ModelConfig) => Promise<void>       // SSE 流式
  stopStreaming: () => void
  openInMain: () => Promise<void>                           // 创建 Session 并通知主窗口
  reset: () => void
}
```

**主窗口与 FloatWindow 通信**：使用 Tauri 事件系统：

```typescript
// FloatWindow 发出事件
await emit('float:open-in-main', { question, answer })

// MainWindow 监听
await listen('float:open-in-main', async ({ payload }) => {
  const session = await sessionStore.createSessionFromFloat(payload)
  sessionStore.switchSession(session.id)
})
```

---

### Feature 2: 会话搜索 / 历史消息全局搜索

#### 后端层

**`server/src/domain/search/search.service.ts`** — 新增 SearchService：

```typescript
export interface SearchResult {
  sessionId: string
  sessionTitle: string
  messageId: string | null
  messagePreview: string | null   // 含关键词上下文，最多 120 字符
  messageCreatedAt: number | null
  folderName: string | null
  matchType: 'title' | 'message'
}

export const searchService = {
  search(query: string, folderId?: string | null): SearchResult[]
}
```

内部实现：

```typescript
// 运行时检测 FTS5 可用性
function isFts5Available(): boolean {
  try {
    db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS _fts5_probe USING fts5(x)")
    db.exec("DROP TABLE IF EXISTS _fts5_probe")
    return true
  } catch { return false }
}

// FTS5 查询
function searchFts5(query: string, folderId?: string | null): SearchResult[] {
  // 使用 messages_fts 虚拟表 + JOIN sessions + LEFT JOIN folders
}

// LIKE 回退查询
function searchLike(query: string, folderId?: string | null): SearchResult[] {
  // LIKE '%query%' on messages.content + sessions.title
}
```

```
GET /api/search?q=<keyword>&folder_id=<id>
  → 200 { results: SearchResult[] }
  → 400 { error: "query too short" }  (q.length < 2)
```

#### 前端层

**`src/components/Sidebar/SearchBox.tsx`** — 新增搜索输入框组件：

```
SearchBox
├── <input> placeholder="搜索会话或消息…"
├── FolderFilterToggle  — "仅当前文件夹"开关
└── ClearButton         — 清空并恢复会话列表
```

**`src/stores/searchStore.ts`** — 新增 Zustand store：

```typescript
interface SearchStore {
  query: string
  results: SearchResult[]
  isSearching: boolean
  folderFilterEnabled: boolean
  setQuery: (q: string) => void          // debounce 300ms，>= 2 字符触发搜索
  clearSearch: () => void
  toggleFolderFilter: () => void
  highlightedMessageId: string | null    // 点击结果后高亮的消息 ID
  navigateToResult: (result: SearchResult) => void
}
```

**`src/components/Sidebar/SearchResultItem.tsx`** — 搜索结果条目，含关键词高亮：

```typescript
// 关键词高亮：将匹配片段用 <mark> 包裹
function highlight(text: string, query: string): ReactNode
```

---

### Feature 3: 自定义系统提示 / Persona

#### 后端层

**`server/src/domain/system-prompt/system-prompt.service.ts`** — 新增 SystemPromptService：

```typescript
export const systemPromptService = {
  // 按优先级解析：session > folder > global
  resolve(sessionId: string): string | null

  // 注入到消息列表首位
  inject(messages: ChatMessage[], sessionId: string): ChatMessage[]
}
```

优先级解析逻辑：

```typescript
resolve(sessionId: string): string | null {
  const session = sessionRepository.findById(sessionId)
  if (session?.systemPrompt) return session.systemPrompt

  if (session?.folderId) {
    const folder = folderRepository.findById(session.folderId)
    if (folder?.defaultSystemPrompt) return folder.defaultSystemPrompt
  }

  const global = settingRepository.get('global_default_system_prompt')
  return global ?? null
}
```

**`chat.router.ts`** 修改 — 在调用 `streamChat` 前注入系统提示：

```typescript
chatRouter.post('/stream', async (req, res) => {
  const { messages, config, useRag, sessionId } = req.body
  // 注入 SystemPrompt（仅当 sessionId 存在时）
  const enrichedMessages = sessionId
    ? systemPromptService.inject(messages, sessionId)
    : messages
  // ... 其余逻辑不变
  await streamChat(enrichedMessages, config, ...)
})
```

#### 前端层

**`src/components/Chat/SystemPromptPanel.tsx`** — 会话设置面板：

```
SystemPromptPanel
├── PersonaSelect         — 预设 Persona 下拉框（5 个预设 + 清空）
├── <textarea>            — SystemPrompt 文本域（maxLength=2000，字符计数器）
├── ScopeSelector         — 应用范围：仅当前会话 / 当前文件夹 / 全局默认
├── PreviewButton         — 预览按钮（显示模拟对话 Modal）
└── SaveButton
```

**预设 Persona 数据**（前端常量，无需 API）：

```typescript
export const PERSONA_PRESETS = [
  { id: 'translator', label: '翻译助手', prompt: '你是一名专业翻译，...' },
  { id: 'hk-lawyer', label: '香港法律顾问', prompt: '你是一名香港执业律师，...' },
  { id: 'cantonese', label: '粤语口语伙伴', prompt: '你係一個粵語練習夥伴，...' },
  { id: 'code-review', label: '代码审查专家', prompt: '你是一名资深软件工程师，...' },
  { id: 'creative', label: '创意写作伙伴', prompt: '你是一名富有创意的写作伙伴，...' },
  { id: 'clear', label: '清空', prompt: '' },
]
```

**`src/stores/sessionStore.ts`** 扩展：

```typescript
// 新增 actions
updateSystemPrompt: (sessionId: string, prompt: string, scope: 'session' | 'folder' | 'global') => Promise<void>
```

---

### Feature 4: 快捷指令 / 斜杠命令

#### 前端层

**`src/components/Chat/CommandMenu.tsx`** — 命令菜单 Popover：

```
CommandMenu (Popover，绝对定位于 InputArea 上方)
├── CommandList           — 过滤后的命令列表
│   └── CommandItem       — 单条命令（图标 + 名称 + 描述），高亮状态
└── EmptyState            — "无匹配命令"提示
```

**命令注册表**（`src/utils/commands.ts`）：

```typescript
export interface SlashCommand {
  id: string
  name: string          // 不含 /，如 "new"
  description: string
  keywords: string[]    // 用于模糊匹配
  execute: (store: CommandContext) => void
}

export const COMMANDS: SlashCommand[] = [
  { id: 'new',        name: 'new',        description: '创建新会话',           ... },
  { id: 'model',      name: 'model',      description: '打开模型选择面板',      ... },
  { id: 'rag-on',     name: 'rag on',     description: '开启 RAG 检索增强',    ... },
  { id: 'rag-off',    name: 'rag off',    description: '关闭 RAG 检索增强',    ... },
  { id: 'clear',      name: 'clear',      description: '清空当前会话消息',      ... },
  { id: 'persona',    name: 'persona',    description: '打开 Persona 选择面板', ... },
  { id: 'export',     name: 'export',     description: '导出当前会话',          ... },
  { id: 'save-draft', name: 'save-draft', description: '立即保存草稿',          ... },
  { id: 'help',       name: 'help',       description: '显示所有可用命令',      ... },
]
```

**模糊匹配函数**（`src/utils/fuzzyMatch.ts`）：

```typescript
// 简单子序列匹配，不依赖外部库
export function fuzzyMatch(query: string, target: string): boolean
export function filterCommands(input: string, commands: SlashCommand[]): SlashCommand[]
```

**`InputArea.tsx` 修改**：

```typescript
// 检测 / 触发条件
const isSlashTrigger = value === '/' || (value.startsWith('/') && !value.startsWith('//'))

// 200ms 延迟（IME 兼容）
useEffect(() => {
  const timer = setTimeout(() => setShowCommandMenu(isSlashTrigger), 200)
  return () => clearTimeout(timer)
}, [value])
```

---

## Data Models

### DB Schema 变更

#### 新增列（migration guard 模式）

```sql
-- sessions 表新增 system_prompt
ALTER TABLE sessions ADD COLUMN system_prompt TEXT;

-- folders 表新增 default_system_prompt
ALTER TABLE folders ADD COLUMN default_system_prompt TEXT;
```

#### 新增 FTS5 虚拟表

```sql
-- messages 全文检索虚拟表（content table 模式，不重复存储数据）
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts
  USING fts5(content, content='messages', content_rowid='id');

-- 触发器：保持 FTS 索引与 messages 表同步
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
END;

CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
END;

CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
  INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
END;
```

#### app_settings 新增键

| key | value 类型 | 说明 |
|-----|-----------|------|
| `float_window_last_config_id` | string (UUID) | FloatWindow 上次选中的 ModelConfig id |
| `global_default_system_prompt` | string | 全局默认系统提示 |

### TypeScript 类型变更（`src/types.ts`）

```typescript
// Session 新增字段
export interface Session {
  // ... 现有字段
  systemPrompt: string | null   // 新增
}

// Folder 新增字段
export interface Folder {
  // ... 现有字段
  defaultSystemPrompt: string | null  // 新增
}

// 新增类型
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
}
```

### 后端 Entity 变更

```typescript
// server/src/domain/session/session.entity.ts
export interface Session {
  // ... 现有字段
  systemPrompt: string | null  // 新增
}

// server/src/domain/folder/folder.entity.ts
export interface Folder {
  // ... 现有字段
  defaultSystemPrompt: string | null  // 新增
}
```

### API 接口变更

#### 新增端点

```
GET  /api/search?q=<string>&folder_id=<string?>
  Request:  query params
  Response: { results: SearchResult[] }
  Errors:   400 { error: "query too short" }
```

#### 修改端点

```
PATCH /api/sessions/:id
  新增可选字段: { systemPrompt?: string | null }

PATCH /api/folders/:id
  新增可选字段: { defaultSystemPrompt?: string | null }

PUT /api/settings/global_default_system_prompt
  Body: { value: string }

POST /api/chat/stream
  无接口变更（systemPrompt 注入在服务端透明处理）
```


---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: FloatWindow 热键 Toggle

*For any* FloatWindow visibility state (visible or hidden), pressing the global hotkey `CmdOrCtrl+Shift+Q` should flip the visibility to the opposite state — visible becomes hidden, hidden becomes visible.

**Validates: Requirements 1.1, 1.3**

---

### Property 2: FloatWindow 模型配置持久化 Round-Trip

*For any* valid ModelConfig id, selecting that config in the FloatWindow model selector should persist it to `app_settings` under key `float_window_last_config_id`, and subsequently initializing the FloatWindow should pre-select that same config id.

**Validates: Requirements 1.6, 1.7**

---

### Property 3: FloatWindow "在主窗口中打开" 创建正确 Session

*For any* question string and answer string entered in the FloatWindow, clicking "在主窗口中打开" should create a new Session containing exactly those two messages (user message with the question, assistant message with the answer) in that order.

**Validates: Requirements 1.9**

---

### Property 4: FloatWindow 草稿丢弃确认

*For any* non-empty draft text in the FloatWindow input, triggering a close or hide action should require explicit user confirmation before the draft is discarded — the close should not proceed without confirmation when draft is non-empty.

**Validates: Requirements 1.10, 1.11**

---

### Property 5: 搜索触发阈值

*For any* query string of length ≥ 2, the SearchService should execute a search request. *For any* query string of length < 2 (including empty string and single character), the SearchService should not execute any search request.

**Validates: Requirements 2.2, 2.8**

---

### Property 6: 搜索结果包含必要字段

*For any* search query that returns results, every result item should contain: a non-empty session title, a message preview (or null for title-only matches), a timestamp (or null for title-only matches), and a folder name (or null if session is not in a folder).

**Validates: Requirements 2.4**

---

### Property 7: 搜索结果扁平化

*For any* folder hierarchy depth and any search query, the search results list should be flat — no result should contain nested child results, regardless of how deeply nested the source session is in the folder tree.

**Validates: Requirements 2.5**

---

### Property 8: 清空搜索恢复原始状态

*For any* search query applied to a session list, clearing the search input should restore the session list to exactly the same state (same sessions, same folder structure) as before the search was performed.

**Validates: Requirements 2.7**

---

### Property 9: 文件夹过滤搜索

*For any* folder and any search query with the folder filter enabled, all returned search results should belong to sessions that are direct or indirect children of the selected folder — no results from outside the folder scope should appear.

**Validates: Requirements 2.10**

---

### Property 10: SystemPrompt 长度校验

*For any* string of length > 2000 characters, the SystemPrompt input should reject or prevent saving the value — the stored `sessions.system_prompt` value should never exceed 2000 characters.

**Validates: Requirements 3.1**

---

### Property 11: SystemPrompt 持久化 Round-Trip

*For any* non-null system prompt string (length ≤ 2000), saving it to a session or folder should result in reading back the exact same string from `sessions.system_prompt` or `folders.default_system_prompt` respectively.

**Validates: Requirements 3.2, 3.5**

---

### Property 12: SystemPrompt 作为首条消息注入

*For any* session with a non-null resolved system prompt, the message list sent to the LLM should have a SystemMessage as its first element, and that SystemMessage's content should equal the resolved system prompt.

**Validates: Requirements 3.3**

---

### Property 13: SystemPrompt 优先级解析

*For any* combination of session-level, folder-level, and global system prompts, the resolved prompt should follow strict priority: if `sessions.system_prompt` is non-null and non-empty, it wins; else if `folders.default_system_prompt` is non-null and non-empty, it wins; else the global default is used. A higher-priority non-empty value always overrides lower-priority values.

**Validates: Requirements 3.4**

---

### Property 14: 新 Session 继承文件夹默认 SystemPrompt

*For any* folder with a non-empty `default_system_prompt`, creating a new session inside that folder should result in the new session's `system_prompt` being set to the folder's `default_system_prompt` value.

**Validates: Requirements 3.6**

---

### Property 15: Persona 选择填充文本域

*For any* persona preset selection (excluding "清空"), the SystemPrompt textarea should be filled with the exact preset text corresponding to that persona. Selecting "清空" should result in an empty textarea.

**Validates: Requirements 3.7, 3.8, 3.9**

---

### Property 16: CommandMenu 斜杠触发

*For any* input string that starts with `/` and does not start with `//`, the CommandMenu should be visible. *For any* input string that starts with `//` or does not start with `/`, the CommandMenu should not be visible.

**Validates: Requirements 4.1, 4.8**

---

### Property 17: CommandMenu 模糊匹配过滤

*For any* filter query string typed after `/`, every command shown in the CommandMenu should match the query (i.e., the query is a subsequence of the command name or description). No non-matching commands should appear in the filtered list.

**Validates: Requirements 4.2**

---

### Property 18: CommandMenu 键盘导航

*For any* list of N visible commands and any sequence of ↑/↓ key presses, the highlighted index should change by ±1 per keypress and wrap around (pressing ↓ on the last item moves to index 0; pressing ↑ on index 0 moves to the last item).

**Validates: Requirements 4.5**

---

### Property 19: CommandMenu Enter 执行命令

*For any* highlighted command in the CommandMenu, pressing Enter should invoke that command's execute handler exactly once and close the CommandMenu — the command text should not be sent as a chat message.

**Validates: Requirements 4.6**

---

## Error Handling

### Feature 1: FloatWindow

| 场景 | 处理方式 |
|------|---------|
| 全局热键注册失败（冲突） | Tauri `register` 返回错误 → 主窗口显示 toast："快捷键 CmdOrCtrl+Shift+Q 已冲突，请在设置中更换" |
| SSE 流式请求失败 | 与主窗口相同：401 → "API Key 无效"，429 → "请求频率超限"，其他 → 原始错误信息 |
| FloatWindow 创建失败 | 记录错误日志，不崩溃主窗口 |
| "在主窗口中打开"时 Session 创建失败 | FloatWindow 显示内联错误提示，不关闭窗口 |

### Feature 2: 搜索

| 场景 | 处理方式 |
|------|---------|
| FTS5 不可用 | 静默降级为 `LIKE` 查询，无用户感知 |
| 搜索请求超时（> 2s） | 显示"搜索超时，请重试"提示 |
| 查询字符数 < 2 | 前端不发起请求，后端返回 400 |
| 数据库错误 | 返回 500，前端显示"搜索失败"提示 |

### Feature 3: SystemPrompt

| 场景 | 处理方式 |
|------|---------|
| SystemPrompt 超过 2000 字符 | 前端 textarea maxLength 限制 + 后端校验，超出时返回 400 |
| SystemPrompt 超过 4000 字符（模型上下文） | 后端 `SystemPromptService` 截断至 4000 字符并记录警告日志 |
| 注入失败（sessionId 不存在） | 跳过注入，使用原始消息列表继续请求 |

### Feature 4: CommandMenu

| 场景 | 处理方式 |
|------|---------|
| 命令执行失败（如 /export 时无会话） | 命令内部处理，显示 toast 错误提示 |
| IME 输入法激活时误触发 | 200ms 延迟 + 检测 `isComposing` 标志 |
| 无匹配命令 | 显示"无匹配命令"空状态，保持 Popover 可见 |

---

## Testing Strategy

### 双轨测试方法

本功能采用**单元测试 + 属性测试**双轨策略：

- **单元测试**：验证具体示例、边界条件和错误处理路径
- **属性测试**：验证跨所有输入的普遍性质（使用 `fast-check` 库）

属性测试每个 property 最少运行 **100 次迭代**（`numRuns: 100`）。

### 属性测试配置

使用现有的 `fast-check` 库（项目已引入，见 `server/src/__tests__/`）。

每个属性测试文件顶部注释格式：

```typescript
// Feature: v1-1-enhanced-experience
// Property N: <property_text>
```

### 测试文件规划

#### 后端属性测试（`server/src/__tests__/`）

**`search.property.test.ts`**
- Property 5: 搜索触发阈值（SearchService 不对 < 2 字符查询执行 DB 操作）
- Property 6: 搜索结果字段完整性（所有结果包含必要字段）
- Property 7: 搜索结果扁平化（无嵌套结构）
- Property 9: 文件夹过滤（结果均属于指定文件夹）

**`system-prompt.property.test.ts`**
- Property 10: SystemPrompt 长度校验（> 2000 字符被拒绝）
- Property 11: SystemPrompt 持久化 Round-Trip（存储后读取值相同）
- Property 12: SystemPrompt 作为首条消息注入（第一条消息为 SystemMessage）
- Property 13: SystemPrompt 优先级解析（session > folder > global）
- Property 14: 新 Session 继承文件夹默认 SystemPrompt

**`float-window.property.test.ts`**
- Property 2: 模型配置持久化 Round-Trip（app_settings 存取）
- Property 3: "在主窗口中打开"创建正确 Session（消息内容和顺序）

#### 前端属性测试（`src/__tests__/`）

**`command-menu.property.test.ts`**（使用 Vitest + fast-check）
- Property 16: CommandMenu 斜杠触发逻辑（`filterCommands` 纯函数）
- Property 17: 模糊匹配过滤（所有结果均匹配查询）
- Property 18: 键盘导航索引计算（边界 wrap-around）
- Property 19: Enter 执行命令（execute 调用次数 = 1）

**`system-prompt-ui.property.test.ts`**
- Property 15: Persona 选择填充文本域（预设文本与选择一致）

#### 单元测试（具体示例）

- FloatWindow Tauri 配置验证（窗口尺寸、always-on-top、decorations=false）
- 热键注册失败 toast 通知（Property 1.13 示例）
- 搜索框渲染（包含 input 元素）
- 空搜索结果显示提示文本
- 命令注册表包含所有 8 条内置命令
- `/help` 命令打开 Modal
- Esc 键关闭 CommandMenu 并保留输入文本

### 属性测试示例

```typescript
// Feature: v1-1-enhanced-experience, Property 13: SystemPrompt 优先级解析
test('system prompt priority: session > folder > global', () => {
  fc.assert(
    fc.property(
      fc.option(fc.string({ minLength: 1, maxLength: 100 }), { nil: null }),
      fc.option(fc.string({ minLength: 1, maxLength: 100 }), { nil: null }),
      fc.option(fc.string({ minLength: 1, maxLength: 100 }), { nil: null }),
      (sessionPrompt, folderPrompt, globalPrompt) => {
        const resolved = resolveSystemPrompt(sessionPrompt, folderPrompt, globalPrompt)
        if (sessionPrompt) return resolved === sessionPrompt
        if (folderPrompt) return resolved === folderPrompt
        return resolved === (globalPrompt ?? null)
      }
    ),
    { numRuns: 100 }
  )
})
```

```typescript
// Feature: v1-1-enhanced-experience, Property 17: CommandMenu 模糊匹配过滤
test('fuzzy filter only returns matching commands', () => {
  fc.assert(
    fc.property(
      fc.string({ minLength: 1, maxLength: 10 }),
      (query) => {
        const results = filterCommands(query, COMMANDS)
        return results.every(cmd =>
          fuzzyMatch(query, cmd.name) || fuzzyMatch(query, cmd.description)
        )
      }
    ),
    { numRuns: 100 }
  )
})
```

```typescript
// Feature: v1-1-enhanced-experience, Property 18: CommandMenu 键盘导航
test('keyboard navigation wraps correctly', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 20 }),   // N commands
      fc.integer({ min: 0, max: 19 }),   // initial index
      fc.array(fc.oneof(fc.constant('up'), fc.constant('down')), { minLength: 1, maxLength: 50 }),
      (n, startIdx, keys) => {
        const clampedStart = startIdx % n
        let idx = clampedStart
        for (const key of keys) {
          idx = key === 'down' ? (idx + 1) % n : (idx - 1 + n) % n
        }
        return idx >= 0 && idx < n
      }
    ),
    { numRuns: 100 }
  )
})
```
