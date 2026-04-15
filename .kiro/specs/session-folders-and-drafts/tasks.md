# Implementation Tasks: Session Folders and Drafts

## Task List

- [x] 1. 数据库迁移
  - [x] 1.1 在 `server/src/shared/db.ts` 末尾追加迁移守卫：检测 `folders` 表不存在时创建，包含 `id`、`name`、`parent_id`、`icon`、`default_config_id`、`sort_order`、`created_at`、`updated_at` 列及外键约束
  - [x] 1.2 在同一迁移守卫中检测 `drafts` 表不存在时创建，包含 `session_id`、`content`、`updated_at` 列
  - [x] 1.3 在同一迁移守卫中检测 `sessions.folder_id` 列不存在时执行 `ALTER TABLE sessions ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL`

- [x] 2. 前端类型更新
  - [x] 2.1 在 `src/types.ts` 中为 `Session` 接口新增 `folderId: string | null` 字段
  - [x] 2.2 在 `src/types.ts` 中新增 `Folder` 接口（`id`、`name`、`parentId`、`icon`、`defaultConfigId`、`sortOrder`、`createdAt`、`updatedAt`）
  - [x] 2.3 在 `src/types.ts` 中新增 `Draft` 接口（`sessionId`、`content`、`updatedAt`）

- [x] 3. 后端 folder domain
  - [x] 3.1 创建 `server/src/domain/folder/folder.entity.ts`，导出 `Folder` 接口
  - [x] 3.2 创建 `server/src/domain/folder/folder.repository.ts`，实现 `findAll`、`findById`、`create`、`update`、`reorder`、`delete`、`getDepth` 方法，使用 better-sqlite3 同步 API；`findAll` 按 `sort_order ASC NULLS LAST, created_at ASC` 排序
  - [x] 3.3 创建 `server/src/domain/folder/folder.service.ts`，实现 `getAll`、`create`（含名称长度校验和深度约束）、`rename`、`delete`（含 cascade/ungroup 递归逻辑）、`setDefaultConfig`、`applyConfigToSessions`、`reorder` 方法
  - [x] 3.4 创建 `server/src/domain/folder/folder.router.ts`，注册 `GET /`、`POST /`、`PATCH /:id`、`DELETE /:id`、`PATCH /:id/config`、`POST /:id/apply-config`、`PUT /reorder` 路由
  - [x] 3.5 在 `server/src/index.ts` 中导入并注册 `foldersRouter` 到 `/api/folders`

- [x] 4. 后端 draft domain
  - [x] 4.1 创建 `server/src/domain/draft/draft.entity.ts`，导出 `Draft` 接口
  - [x] 4.2 创建 `server/src/domain/draft/draft.repository.ts`，实现 `findBySessionId`、`upsert`、`delete` 方法
  - [x] 4.3 创建 `server/src/domain/draft/draft.service.ts`，实现 `load`（未找到返回空字符串）、`save`（截断至 50,000 字符）、`delete` 方法
  - [x] 4.4 创建 `server/src/domain/draft/draft.router.ts`，注册 `GET /:sessionId`、`PUT /:sessionId`、`DELETE /:sessionId` 路由
  - [x] 4.5 在 `server/src/index.ts` 中导入并注册 `draftsRouter` 到 `/api/drafts`

- [x] 5. 后端 session domain 更新
  - [x] 5.1 在 `server/src/domain/session/session.entity.ts` 中新增 `folderId: string | null` 字段
  - [x] 5.2 在 `server/src/domain/session/session.repository.ts` 中更新 `mapRow` 映射 `folder_id`，`findAll` SELECT 包含 `folder_id`，`create` 接受可选 `folderId`，`update` 支持 `folderId` 字段
  - [x] 5.3 在 `server/src/domain/session/session.service.ts` 中更新 `create` 接受可选 `folderId`（若文件夹有 `default_config_id` 则自动继承），新增 `move(id, folderId)` 方法
  - [x] 5.4 在 `server/src/domain/session/session.router.ts` 中为 `PATCH /:id` 支持 `folderId` 字段，新增 `POST /:id/move` 路由调用 `sessionService.move`

- [x] 6. 前端 folderStore
  - [x] 6.1 创建 `src/stores/folderStore.ts`，实现 `folders`、`collapsedIds`、`sortMode` 状态及 `loadFolders`、`createFolder`、`renameFolder`、`deleteFolder`、`setDefaultConfig`、`applyConfigToSessions` actions，所有 actions 调用 `/api/folders` 对应端点
  - [x] 6.2 在 `folderStore` 中实现 `toggleCollapse(id)`：同步更新 `collapsedIds` Set，异步调用 `PUT /api/settings/folder_collapsed_{id}` 持久化
  - [x] 6.3 在 `folderStore` 中实现 `loadCollapseState()`：遍历所有 folders，调用 `GET /api/settings/folder_collapsed_{id}` 读取并初始化 `collapsedIds`
  - [x] 6.4 在 `folderStore` 中实现 `reorderFolders(updates)`：调用 `PUT /api/folders/reorder`，乐观更新本地 `folders` 数组的 `sortOrder`，失败时回滚
  - [x] 6.5 在 `folderStore` 中实现 `setSortMode(mode)` 和 `loadSortMode()`：通过 `PUT/GET /api/settings/folder_sort_mode` 持久化排序模式；`sortMode = "name"` 或 `"created_at"` 时在前端对 `folders` 数组重新排序，不修改 `sort_order`

- [x] 7. 前端 draftStore
  - [x] 7.1 创建 `src/stores/draftStore.ts`，实现 `drafts` 内存缓存、`pendingTimer` 映射及 `loadDraft`、`saveDraft`、`deleteDraft` actions，调用 `/api/drafts/:sessionId` 对应端点
  - [x] 7.2 在 `draftStore` 中实现 `scheduleSave(sessionId, content)`：清除该 sessionId 的旧 timer，设置新 3 秒 timer，触发时调用 `saveDraft`
  - [x] 7.3 在 `draftStore` 中实现 `discardDraft(sessionId)`：将当前草稿内容存入 `pendingDiscard[sessionId]` 内存 buffer，启动 5 秒 timer（到期调用 `commitDiscard`），不立即删除 SQLite 记录
  - [x] 7.4 在 `draftStore` 中实现 `undoDiscard(sessionId)`：清除 `pendingDiscard[sessionId]` 的 timer，从 buffer 取回内容并返回给调用方，清除 buffer 条目
  - [x] 7.5 在 `draftStore` 中实现 `commitDiscard(sessionId)`：调用 `deleteDraft(sessionId)` 真正删除 SQLite 记录，清除 `pendingDiscard[sessionId]`；切换会话时对前一个 sessionId 立即调用此方法

- [x] 8. 前端 FolderItem 组件
  - [x] 8.1 创建 `src/components/Sidebar/FolderItem.tsx`，渲染文件夹行（chevron 图标 + 名称），支持点击 toggle 折叠/展开，chevron 使用 CSS `rotate` transition 动画
  - [x] 8.2 在 `FolderItem` 中实现右键上下文菜单，包含"重命名"、"删除"、"文件夹设置"选项；"删除"触发确认对话框，显示受影响的会话数和子文件夹数，提供"删除会话"和"移至未分类"两个选项
  - [x] 8.3 在 `FolderItem` 中实现 HTML5 DnD 接收：`onDragOver` 阻止默认行为并显示高亮，`onDrop` 检查 `dataTransfer` 中的 type 字段——`"sessionId"` 时调用 `onDropSession` prop，`"folderId"` 时调用 `onReorder` prop
  - [x] 8.4 在 `FolderItem` 中递归渲染子文件夹（`depth = 2` 时不再渲染子文件夹的"新建子文件夹"选项），折叠时隐藏所有子内容
  - [x] 8.5 在 `FolderItem` 中实现文件夹拖拽排序：`sortMode = "manual"` 时为文件夹行添加 `draggable`，`onDragStart` 时写入 `dataTransfer.setData('type', 'folderId')` 和 `dataTransfer.setData('folderId', folder.id)`；`sortMode` 非 manual 时禁用拖拽手柄

- [x] 9. 前端 SessionItem 更新
  - [x] 9.1 在 `src/components/Sidebar/SessionItem.tsx` 中为根元素添加 `draggable` 属性，`onDragStart` 时调用 `e.dataTransfer.setData('sessionId', session.id)`
  - [x] 9.2 在 `SessionItem` 右键菜单中新增"移动到..."选项，展开后列出所有文件夹名称及"未分类"，选择后调用新增的 `onMove` prop

- [x] 10. 前端 Sidebar 更新
  - [x] 10.1 在 `src/components/Sidebar/Sidebar.tsx` 中引入 `useFolderStore`，在初始化时依次调用 `loadFolders`、`loadCollapseState`、`loadSortMode`
  - [x] 10.2 在 `Sidebar` 中实现按文件夹分组渲染：先渲染 `folderId === null` 的会话（Uncategorized），再按 `folderStore` 当前排序顺序渲染各根文件夹的 `FolderItem`（含其子文件夹和会话）
  - [x] 10.3 在 `Sidebar` 中实现搜索逻辑：进入搜索时 snapshot 当前 `collapsedIds`；搜索激活时展平层级，仅渲染标题匹配的 `SessionItem`；清除搜索时从 snapshot 恢复 `collapsedIds`
  - [x] 10.4 在 `Sidebar` 中新增"新建文件夹"按钮，点击后弹出输入框，调用 `folderStore.createFolder`
  - [x] 10.5 在 `Sidebar` 中新增排序模式切换控件（下拉或图标按钮），选项为"手动排序"、"按名称"、"按创建时间"，选择后调用 `folderStore.setSortMode`

- [x] 11. 前端 InputArea 更新
  - [x] 11.1 在 `src/components/Chat/InputArea.tsx` 中，当 `activeSessionId` 变化时调用 `draftStore.loadDraft(activeSessionId)` 并将结果填充到输入框
  - [x] 11.2 在 `InputArea` 中，输入框 `onChange` 时调用 `draftStore.scheduleSave(activeSessionId, content)`
  - [x] 11.3 在 `InputArea` 中，若加载的草稿非空，在输入框上方显示"草稿已恢复"banner 和"丢弃"按钮；点击"丢弃"调用 `draftStore.discardDraft(sessionId)` 并清空输入框，同时显示 5 秒 toast "草稿已丢弃 [撤销]"；点击"撤销"调用 `draftStore.undoDiscard(sessionId)` 并将返回内容填回输入框
  - [x] 11.4 在 `InputArea` 中，消息发送成功后调用 `draftStore.deleteDraft(activeSessionId)`；发送失败时不调用（保留草稿）
  - [x] 11.5 在 `InputArea` 中，当 `activeSessionId` 变化时（切换会话），对前一个 sessionId 调用 `draftStore.commitDiscard(prevSessionId)` 立即提交任何待删除草稿

- [x] 12. 属性测试
  - [x] 12.1 安装 `fast-check` 到 server 开发依赖：`npm install -D fast-check` （在 `server/` 目录下）
  - [x] 12.2 创建 `server/src/__tests__/folder.property.test.ts`，使用 fast-check 实现 Property 1（名称验证）和 Property 2（深度约束）的属性测试，每个最少 100 次迭代，添加 `// Feature: session-folders-and-drafts, Property N: ...` 注释
  - [x] 12.3 在同一文件或新文件中实现 Property 3（cascade/ungroup 删除）和 Property 6（默认配置继承）和 Property 7（修改配置不影响已有会话）的属性测试
  - [x] 12.4 创建 `server/src/__tests__/draft.property.test.ts`，实现 Property 12（草稿 round-trip）、Property 13（截断）、Property 14（发送后生命周期）、Property 15（跨会话隔离）的属性测试
  - [x] 12.5 创建 `server/src/__tests__/session.property.test.ts`，实现 Property 5（会话移动更新 folder_id）、Property 10（迁移保留数据）、Property 11（ON DELETE SET NULL）的属性测试
  - [x] 12.6 在 `folder.property.test.ts` 中补充 Property 16（文件夹排序 round-trip）的属性测试：生成任意文件夹列表和排列顺序，调用 reorder 后 findAll 返回顺序应与 sort_order 一致
  - [x] 12.7 在 `draft.property.test.ts` 中补充 Property 17（草稿丢弃撤销窗口）的属性测试：对任意 sessionId 和内容，discardDraft 后立即 undoDiscard，load 应返回原始内容且 SQLite 记录未被删除
