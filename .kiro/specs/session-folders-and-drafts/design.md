# Design Document: Session Folders and Drafts

## Overview

本功能为 Desktop AI Agent 新增两项能力：**会话文件夹分组**和**输入草稿自动保存**。

文件夹功能允许用户在侧边栏将会话组织到最多两级嵌套的文件夹中，支持拖拽移动、折叠展开、独立默认模型配置，以及删除时的会话处置选项。草稿功能在用户输入时每 3 秒自动保存，切换会话或重启应用后可恢复，发送成功后自动清除。

两项功能均遵循现有的 DDD 分层架构：后端新增 `folder` 和 `draft` 两个 domain，前端新增 `folderStore` 和 `draftStore` 两个 Zustand store，数据库通过迁移守卫（migration guard）添加新表和新列。

---

## Architecture

```mermaid
graph TD
  subgraph Frontend
    Sidebar --> FolderItem
    Sidebar --> SessionItem
    FolderItem --> folderStore
    SessionItem --> sessionStore
    InputArea --> draftStore
    folderStore -->|HTTP| FolderAPI
    draftStore -->|HTTP| DraftAPI
    sessionStore -->|HTTP| SessionAPI
  end

  subgraph Backend [Express Sidecar :3001]
    FolderAPI["/api/folders"] --> FolderService
    DraftAPI["/api/drafts"] --> DraftService
    SessionAPI["/api/sessions"] --> SessionService
    FolderService --> FolderRepository
    DraftService --> DraftRepository
    SessionService --> SessionRepository
    FolderRepository --> SQLite
    DraftRepository --> SQLite
    SessionRepository --> SQLite
  end

  subgraph DB [SQLite agent.db]
    SQLite --> folders
    SQLite --> drafts
    SQLite --> sessions
    SQLite --> app_settings
  end
```

**关键设计决策：**

1. **后端新增两个 domain**：`folder` 和 `draft`，各自包含 entity / repository / service / router，与现有 domain 结构完全一致。
2. **前端新增两个 Zustand store**：`folderStore`（文件夹 CRUD、折叠状态、排序）和 `draftStore`（草稿读写、防抖保存、丢弃撤销）。
3. **数据库迁移**：沿用现有 migration guard 模式（`db.pragma('table_info(...)')` 检测列是否存在），在 `db.ts` 末尾追加迁移逻辑。
4. **折叠状态持久化**：复用现有 `app_settings` KV 表，key 格式为 `folder_collapsed_{id}`，避免引入新表。
5. **拖拽实现**：使用 HTML5 原生 Drag and Drop API，不引入额外依赖。文件夹排序拖拽与会话移动拖拽通过 `dataTransfer` 中的 type 字段区分（`"sessionId"` vs `"folderId"`）。
6. **草稿防抖**：在 `draftStore` 内部维护 `setTimeout` 引用，3 秒无新输入后调用后端 API 保存。
7. **草稿丢弃撤销**：`draftStore` 维护 `pendingDiscard` 内存 buffer，点击"丢弃"后先缓存内容 + 启动 5s timer，timer 到期才真正删除；点击"撤销"则取消 timer 并恢复内容。
8. **文件夹排序**：`folders` 表新增 `sort_order` 列，`folderStore` 维护 `sortMode` 状态（`"manual"` / `"name"` / `"created_at"`），持久化到 `app_settings` key `folder_sort_mode`。

---

## Components and Interfaces

### Backend

#### `server/src/domain/folder/`

**folder.entity.ts**
```typescript
export interface Folder {
  id: string
  name: string
  parentId: string | null
  icon: string | null
  defaultConfigId: string | null
  sortOrder: number | null
  createdAt: number
  updatedAt: number
}
```

**folder.repository.ts** — 核心方法：
- `findAll(): Folder[]` — 返回所有文件夹，按 `sort_order ASC NULLS LAST, created_at ASC` 排序
- `findById(id: string): Folder | null`
- `create(name: string, parentId?: string | null, defaultConfigId?: string | null): Folder`
- `update(id: string, fields: Partial<Pick<Folder, 'name' | 'defaultConfigId'>>): void`
- `reorder(updates: Array<{ id: string; sortOrder: number }>): void` — 批量更新 `sort_order`
- `delete(id: string): void`
- `getDepth(id: string): number` — 递归计算文件夹深度（Root = 1）

**folder.service.ts** — 核心方法：
- `getAll(): Folder[]`
- `create(name: string, parentId?: string | null, defaultConfigId?: string | null): Folder` — 校验名称长度、深度约束
- `rename(id: string, name: string): void` — 校验名称长度
- `delete(id: string, deleteMode: 'cascade' | 'ungroup'): void` — 递归处理子文件夹
- `setDefaultConfig(id: string, configId: string | null): void`
- `applyConfigToSessions(id: string, configId: string): void` — 可选批量更新
- `reorder(updates: Array<{ id: string; sortOrder: number }>): void` — 批量更新排序

**folder.router.ts** — 路由：
```
GET    /api/folders
POST   /api/folders
PATCH  /api/folders/:id
DELETE /api/folders/:id?deleteMode=cascade|ungroup
PATCH  /api/folders/:id/config
POST   /api/folders/:id/apply-config
PUT    /api/folders/reorder          body: { updates: Array<{ id, sortOrder }> }
```

#### `server/src/domain/draft/`

**draft.entity.ts**
```typescript
export interface Draft {
  sessionId: string
  content: string
  updatedAt: number
}
```

**draft.repository.ts** — 核心方法：
- `findBySessionId(sessionId: string): Draft | null`
- `upsert(sessionId: string, content: string): void`
- `delete(sessionId: string): void`

**draft.service.ts** — 核心方法：
- `load(sessionId: string): string` — 未找到时返回 `''`
- `save(sessionId: string, content: string): void` — 截断至 50,000 字符
- `delete(sessionId: string): void`

**draft.router.ts** — 路由：
```
GET    /api/drafts/:sessionId
PUT    /api/drafts/:sessionId   body: { content: string }
DELETE /api/drafts/:sessionId
```

#### 修改 `server/src/domain/session/`

- `session.entity.ts`：新增 `folderId: string | null`
- `session.repository.ts`：
  - `create()` 接受可选 `folderId`
  - `update()` 支持 `folderId` 字段
  - `findAll()` SELECT 包含 `folder_id`
- `session.service.ts`：
  - `create()` 接受可选 `folderId`，若文件夹有 `default_config_id` 则自动使用
  - `move(id: string, folderId: string | null): void`

#### 修改 `server/src/index.ts`

注册新路由：
```typescript
import { foldersRouter } from './domain/folder/folder.router.js'
import { draftsRouter } from './domain/draft/draft.router.js'
// ...
app.use('/api/folders', foldersRouter)
app.use('/api/drafts', draftsRouter)
```

### Frontend

#### `src/stores/folderStore.ts`

```typescript
type SortMode = 'manual' | 'name' | 'created_at'

interface FolderStore {
  folders: Folder[]
  collapsedIds: Set<string>
  sortMode: SortMode
  loadFolders: () => Promise<void>
  createFolder: (name: string, parentId?: string | null) => Promise<void>
  renameFolder: (id: string, name: string) => Promise<void>
  deleteFolder: (id: string, deleteMode: 'cascade' | 'ungroup') => Promise<void>
  setDefaultConfig: (id: string, configId: string | null) => Promise<void>
  applyConfigToSessions: (id: string, configId: string) => Promise<void>
  toggleCollapse: (id: string) => void        // 同步更新 + 异步持久化到 app_settings
  loadCollapseState: () => Promise<void>
  reorderFolders: (updates: Array<{ id: string; sortOrder: number }>) => Promise<void>
  setSortMode: (mode: SortMode) => Promise<void>  // 持久化到 app_settings key: folder_sort_mode
  loadSortMode: () => Promise<void>
}
```

- 折叠状态通过 `GET /api/settings/folder_collapsed_{id}` 读取，`PUT /api/settings/folder_collapsed_{id}` 写入。
- 排序模式通过 `GET /api/settings/folder_sort_mode` 读取，`PUT /api/settings/folder_sort_mode` 写入。
- `sortMode = "manual"` 时，`folders` 数组按 `sortOrder ASC NULLS LAST, createdAt ASC` 排序；其他模式在前端对 `folders` 数组重新排序，不修改 `sort_order`。
- 拖拽排序时通过 `dataTransfer.getData('type') === 'folderId'` 与会话拖拽区分。

#### `src/stores/draftStore.ts`

```typescript
interface DraftStore {
  drafts: Record<string, string>          // sessionId → content (内存缓存)
  pendingTimer: Record<string, ReturnType<typeof setTimeout>>
  pendingDiscard: Record<string, { content: string; timer: ReturnType<typeof setTimeout> }>
  loadDraft: (sessionId: string) => Promise<string>
  scheduleSave: (sessionId: string, content: string) => void  // 防抖 3s
  saveDraft: (sessionId: string, content: string) => Promise<void>
  deleteDraft: (sessionId: string) => Promise<void>
  discardDraft: (sessionId: string) => void   // 移入 pendingDiscard，启动 5s timer
  undoDiscard: (sessionId: string) => string  // 取消 timer，返回恢复的内容
  commitDiscard: (sessionId: string) => void  // timer 到期或切换会话时调用
}
```

- `discardDraft`：将当前草稿内容存入 `pendingDiscard[sessionId]`，启动 5s timer（到期调用 `commitDiscard`），清空输入框。
- `undoDiscard`：清除 `pendingDiscard[sessionId]` 的 timer，从 buffer 取回内容，返回给 InputArea 填充输入框。
- `commitDiscard`：调用 `deleteDraft(sessionId)` 真正删除 SQLite 记录，清除 `pendingDiscard[sessionId]`。
- 切换会话时（`activeSessionId` 变化），对前一个 sessionId 调用 `commitDiscard` 立即提交待删除草稿。

#### `src/types.ts` 新增类型

```typescript
export interface Folder {
  id: string
  name: string
  parentId: string | null
  icon: string | null
  defaultConfigId: string | null
  createdAt: number
  updatedAt: number
}

export interface Draft {
  sessionId: string
  content: string
  updatedAt: number
}
```

`Session` 类型新增字段：
```typescript
folderId: string | null
```

#### `src/components/Sidebar/FolderItem.tsx`（新建）

Props：
```typescript
interface Props {
  folder: Folder
  sessions: Session[]
  subFolders: Folder[]
  isCollapsed: boolean
  depth: number   // 1 = root, 2 = sub
  activeSessionId: string | null
  onToggle: () => void
  onSessionClick: (id: string) => void
  onDrop: (sessionId: string, folderId: string) => void
  onRename: (name: string) => void
  onDelete: (mode: 'cascade' | 'ungroup') => void
  onSetDefaultConfig: (configId: string | null) => void
}
```

功能：
- 折叠/展开 chevron 动画（CSS `rotate` transition）
- 右键上下文菜单：重命名、删除（带确认对话框）、文件夹设置
- HTML5 DnD：`onDragOver` + `onDrop` 接收 session 拖拽
- 深度 = 2 时禁用"新建子文件夹"菜单项

#### 修改 `src/components/Sidebar/Sidebar.tsx`

- 引入 `useFolderStore`，在 `loadSessions` 后调用 `loadFolders` 和 `loadCollapseState`
- 搜索逻辑：
  - 进入搜索时 snapshot `collapsedIds`（存入本地 state）
  - 搜索激活时展平层级，直接渲染匹配的 `SessionItem`
  - 清除搜索时从 snapshot 恢复 `collapsedIds`
- 非搜索时按文件夹分组渲染：先渲染 Uncategorized（`folderId === null`），再渲染各 `FolderItem`

#### 修改 `src/components/Chat/InputArea.tsx`

- 挂载时调用 `draftStore.loadDraft(activeSessionId)` 并填充输入框
- 输入变化时调用 `draftStore.scheduleSave(activeSessionId, content)`
- 修改 `InputArea`：点击"丢弃"时调用 `draftStore.discardDraft(sessionId)`，同时显示 5s toast "草稿已丢弃 [撤销]"；点击"撤销"时调用 `draftStore.undoDiscard(sessionId)` 并将返回内容填回输入框；toast 消失时无需额外操作（timer 自动提交）。

#### 修改 `src/components/Sidebar/SessionItem.tsx`

- 新增 `draggable` 属性，`onDragStart` 时将 `session.id` 写入 `dataTransfer`
- 右键菜单新增"移动到..."子菜单，列出所有文件夹 + "未分类"

---

## Data Models

### 数据库 Schema 变更

#### 新增 `folders` 表

```sql
CREATE TABLE IF NOT EXISTS folders (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  parent_id        TEXT REFERENCES folders(id) ON DELETE CASCADE,
  icon             TEXT,
  default_config_id TEXT REFERENCES model_configs(id) ON DELETE SET NULL,
  sort_order       INTEGER,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
```

> `parent_id ON DELETE CASCADE`：删除父文件夹时，子文件夹也被级联删除（由 FolderService 在应用层控制 deleteMode，数据库层仅保证引用完整性）。

#### 新增 `drafts` 表

```sql
CREATE TABLE IF NOT EXISTS drafts (
  session_id  TEXT PRIMARY KEY,
  content     TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);
```

#### `sessions` 表新增列

```sql
ALTER TABLE sessions ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL;
```

> `ON DELETE SET NULL`：文件夹删除时，其下会话的 `folder_id` 自动置 NULL（Uncategorized）。

### 迁移策略

在 `server/src/shared/db.ts` 末尾追加迁移守卫，与现有 `use_rag` 迁移模式一致：

```typescript
// Migration: add folders and drafts tables, add folder_id to sessions
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as {name: string}[]
const tableNames = new Set(tables.map(t => t.name))

if (!tableNames.has('folders')) {
  db.exec(`CREATE TABLE folders (...)`)
}
if (!tableNames.has('drafts')) {
  db.exec(`CREATE TABLE drafts (...)`)
}

const sessionCols = db.pragma('table_info(sessions)') as Array<{name: string}>
if (!sessionCols.some(c => c.name === 'folder_id')) {
  db.exec('ALTER TABLE sessions ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL')
}
```

### 前端类型映射

| DB 列 | 前端字段 | 说明 |
|---|---|---|
| `folder_id` | `folderId` | camelCase，与现有约定一致 |
| `parent_id` | `parentId` | camelCase |
| `default_config_id` | `defaultConfigId` | camelCase |
| `session_id` | `sessionId` | camelCase |

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Folder name validation

*For any* string used as a folder name, creating or renaming a folder should succeed if and only if the name has length between 1 and 50 characters (inclusive); any name outside this range should be rejected with a 400 error.

**Validates: Requirements 1.1, 1.2, 1.6**

---

### Property 2: Folder depth constraint

*For any* folder tree, attempting to create or move a folder such that the resulting depth would exceed 2 should be rejected with a 400 error; operations that keep depth ≤ 2 should succeed.

**Validates: Requirements 1.3, 1.4**

---

### Property 3: Folder delete cascade and ungroup

*For any* folder (including root folders with sub-folders) and any set of sessions contained within it, deleting with `deleteMode = "cascade"` should result in all contained sessions and sub-folders being deleted; deleting with `deleteMode = "ungroup"` should result in all contained sessions having `folder_id = NULL` and sub-folder sessions also being ungrouped.

**Validates: Requirements 1.7, 1.8, 1.9, 1.10**

---

### Property 4: Collapse state round-trip

*For any* folder and any collapsed/expanded boolean value, setting the collapse state via `app_settings` and then reading it back should return the same value.

**Validates: Requirements 2.3, 2.4**

---

### Property 5: Session move updates folder_id

*For any* session and any target folder (or null for Uncategorized), calling the move operation should result in the session's `folder_id` being exactly equal to the target folder's id (or NULL).

**Validates: Requirements 3.2, 3.4, 3.5**

---

### Property 6: Folder default config inheritance

*For any* folder with a `default_config_id` set, any new session created inside that folder should have its `config_id` equal to the folder's `default_config_id`.

**Validates: Requirements 4.1, 4.2**

---

### Property 7: Changing folder default config does not affect existing sessions

*For any* folder with existing sessions, changing the folder's `default_config_id` should leave all pre-existing sessions' `config_id` values unchanged.

**Validates: Requirements 4.6**

---

### Property 8: Search returns all matching sessions regardless of folder

*For any* search query and any set of sessions distributed across folders, the search results should contain exactly the sessions whose titles match the query, regardless of which folder they belong to.

**Validates: Requirements 5.1**

---

### Property 9: Search collapse state snapshot and restore

*For any* initial collapse state of folders, entering search mode and then clearing the search should restore the collapse state to exactly the pre-search snapshot.

**Validates: Requirements 5.3**

---

### Property 10: Database migration preserves existing data

*For any* existing database with sessions, messages, and model_configs records, running the migration to add `folders`, `drafts`, and `folder_id` should leave all existing records intact and unchanged.

**Validates: Requirements 6.3, 9.2**

---

### Property 11: ON DELETE SET NULL for folder_id

*For any* folder with associated sessions, deleting the folder record directly from the database should result in all those sessions having `folder_id = NULL` (enforced by the FK constraint).

**Validates: Requirements 6.4**

---

### Property 12: Draft round-trip

*For any* session_id and any content string of length ≤ 50,000 characters, saving a draft and then loading it should return the exact same content string.

**Validates: Requirements 7.2, 9.3, 9.4, 9.7**

---

### Property 13: Draft truncation

*For any* content string of length > 50,000 characters, saving it as a draft should result in the stored content being exactly 50,000 characters long.

**Validates: Requirements 7.3**

---

### Property 14: Draft lifecycle around message send

*For any* session with a saved draft, a successful message send should result in the draft being deleted (load returns empty string); a failed message send should result in the draft being retained (load returns the original content).

**Validates: Requirements 8.1, 8.2**

---

### Property 15: No cross-session draft contamination

*For any* two distinct session IDs, saving a draft for one session should not affect the draft content of the other session.

**Validates: Requirements 7.2, 9.4**

---

### Property 16: Folder sort order round-trip

*For any* set of folders and any permutation of `sort_order` values assigned to them, calling the reorder endpoint and then fetching all folders should return the folders in the exact order defined by the new `sort_order` values.

**Validates: Requirements 10.2, 10.3, 10.6**

---

### Property 17: Draft discard undo within window

*For any* session with a saved draft, calling `discardDraft` followed immediately by `undoDiscard` (before the 5-second timer expires) should result in the draft content being fully restored and the SQLite record remaining intact (load returns the original content).

**Validates: Requirements 11.1, 11.3, 11.4**

---

## Error Handling

### Backend

| 场景 | HTTP 状态码 | 响应体 |
|---|---|---|
| 文件夹名称为空或超过 50 字符 | 400 | `{ error: "Folder name must be 1–50 characters" }` |
| 嵌套深度超过 2 | 400 | `{ error: "Nesting beyond 2 levels is not allowed" }` |
| 文件夹不存在 | 404 | `{ error: "Folder not found" }` |
| `deleteMode` 参数无效 | 400 | `{ error: "deleteMode must be 'cascade' or 'ungroup'" }` |
| 草稿内容超过 50,000 字符 | 自动截断，不报错 | — |
| 会话不存在（移动操作） | 404 | `{ error: "Session not found" }` |

### Frontend

- **folderStore**：API 调用失败时 `console.error` 并向上抛出，由 UI 层捕获并显示 toast 提示。
- **draftStore**：防抖保存失败时静默重试（下次输入触发时重新调度），不打断用户输入。
- **拖拽**：`onDrop` 失败时恢复原始 `folder_id`（乐观更新回滚）。
- **搜索 snapshot 恢复**：若 snapshot 为空（首次搜索前无折叠状态），清除搜索后保持当前展开状态不变。

---

## Testing Strategy

### Unit Tests

针对具体示例、边界条件和错误路径：

- `FolderService.create`：名称边界（1 字符、50 字符、51 字符、空字符串）
- `FolderService.delete`：cascade 和 ungroup 两种模式的具体示例
- `FolderService.getDepth`：深度 1、2、尝试创建深度 3 的拒绝
- `DraftService.save`：恰好 50,000 字符、50,001 字符截断
- `DraftService.load`：不存在的 sessionId 返回空字符串
- 数据库 schema 验证：`folders`、`drafts` 表存在，`sessions.folder_id` 列存在
- `SessionService.create`：文件夹有 `default_config_id` 时继承，无时使用全局默认

### Property-Based Tests

使用 **fast-check**（TypeScript 生态首选 PBT 库）对每个 Correctness Property 编写属性测试。

每个属性测试最少运行 **100 次迭代**。

测试文件位置：`server/src/__tests__/`

**标注格式**：每个属性测试用注释标注对应的设计属性：
```typescript
// Feature: session-folders-and-drafts, Property 1: Folder name validation
```

**属性测试示例：**

```typescript
// Property 1: Folder name validation
it('rejects names outside 1–50 chars', () => {
  fc.assert(fc.property(
    fc.oneof(fc.constant(''), fc.string({ minLength: 51 })),
    (name) => {
      expect(() => folderService.create(name)).toThrow()
    }
  ), { numRuns: 100 })
})

// Property 12: Draft round-trip
it('save then load returns same content', () => {
  fc.assert(fc.property(
    fc.uuid(),
    fc.string({ maxLength: 50000 }),
    (sessionId, content) => {
      draftService.save(sessionId, content)
      expect(draftService.load(sessionId)).toBe(content)
    }
  ), { numRuns: 100 })
})

// Property 15: No cross-session draft contamination
it('saving draft for one session does not affect another', () => {
  fc.assert(fc.property(
    fc.uuid(), fc.uuid(), fc.string({ maxLength: 50000 }), fc.string({ maxLength: 50000 }),
    (sessionA, sessionB, contentA, contentB) => {
      fc.pre(sessionA !== sessionB)
      draftService.save(sessionA, contentA)
      draftService.save(sessionB, contentB)
      expect(draftService.load(sessionA)).toBe(contentA)
    }
  ), { numRuns: 100 })
})
```

**属性测试覆盖列表：**

| Property | 测试描述 | 模式 |
|---|---|---|
| P1 | 文件夹名称验证 | Error Conditions |
| P2 | 文件夹深度约束 | Invariant |
| P3 | 删除 cascade/ungroup | Metamorphic |
| P4 | 折叠状态 round-trip | Round Trip |
| P5 | 会话移动更新 folder_id | Round Trip |
| P6 | 文件夹默认配置继承 | Invariant |
| P7 | 修改默认配置不影响已有会话 | Invariant |
| P8 | 搜索跨文件夹返回所有匹配 | Metamorphic |
| P9 | 搜索 snapshot 恢复 | Round Trip |
| P10 | 迁移保留现有数据 | Invariant |
| P11 | ON DELETE SET NULL | Invariant |
| P12 | 草稿 round-trip | Round Trip |
| P13 | 草稿截断 | Invariant |
| P14 | 发送后草稿生命周期 | Metamorphic |
| P15 | 跨会话草稿隔离 | Invariant |
| P16 | 文件夹排序 round-trip | Round Trip |
| P17 | 草稿丢弃撤销窗口 | Metamorphic |
