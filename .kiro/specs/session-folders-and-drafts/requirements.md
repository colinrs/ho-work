# Requirements Document

## Introduction

本功能为 Desktop AI Agent 桌面应用新增两项能力：

1. **会话文件夹 / 项目分组**：用户可在侧边栏将会话组织到文件夹中，支持最多两级嵌套、拖拽移动、折叠展开、独立默认模型配置，以及删除文件夹时的会话处置选项。
2. **自动保存草稿**：输入框内容每 3 秒自动保存，切换会话或重启应用后可恢复，草稿与会话一一对应，发送成功后自动清除。

## Glossary

- **Folder**：用户创建的会话分组容器，支持最多两级嵌套（父文件夹 / 子文件夹）。
- **Root Folder**：顶层文件夹，`parent_id` 为 NULL。
- **Sub-folder**：嵌套在 Root Folder 下的文件夹，`parent_id` 指向某个 Root Folder。
- **Uncategorized**：系统保留的虚拟默认分组，`folder_id` 为 NULL 的会话均属于此分组，不存储在 `folders` 表中。
- **Session**：一次对话会话，对应 `sessions` 表中的一条记录。
- **Draft**：用户在输入框中输入但尚未发送的文本内容，与特定 Session 绑定。
- **Sidebar**：应用左侧的会话列表面板。
- **FolderService**：后端负责文件夹 CRUD 的服务层。
- **DraftStore**：前端负责草稿读写的 Zustand store，通过后端 API 将草稿持久化到 SQLite。
- **SessionService**：后端负责会话 CRUD 的服务层。

---

## Requirements

### Requirement 1: 文件夹 CRUD

**User Story:** As a user, I want to create, rename, and delete folders in the sidebar, so that I can organize my sessions into logical groups.

#### Acceptance Criteria

1. THE FolderService SHALL support creating a folder with a name (1–50 characters) and an optional `parent_id`.
2. IF a folder name is empty or exceeds 50 characters, THEN THE FolderService SHALL return a 400 error with a descriptive message.
3. IF a `parent_id` references a Sub-folder, THEN THE FolderService SHALL return a 400 error indicating nesting beyond two levels is not allowed.
4. WHEN creating or updating a folder's `parent_id`, THE FolderService SHALL recursively compute the resulting depth and return a 400 error if the depth would exceed 2 (max_depth = 2, where Root Folder = depth 1).
5. WHILE the folder tree is at depth 2, THE Sidebar SHALL disable the "New Sub-folder" action to prevent a third nesting level from being created.
6. THE FolderService SHALL support renaming an existing folder; the new name MUST satisfy the same 1–50 character constraint.
7. THE FolderService SHALL support deleting a folder with a `deleteMode` parameter of either `"cascade"` (delete contained sessions) or `"ungroup"` (move contained sessions to Uncategorized).
8. WHEN a folder is deleted with `deleteMode = "cascade"`, THE FolderService SHALL delete all sessions whose `folder_id` matches the deleted folder's id.
9. WHEN a folder is deleted with `deleteMode = "ungroup"`, THE FolderService SHALL set `folder_id = NULL` for all sessions whose `folder_id` matches the deleted folder's id.
10. WHEN a Root Folder is deleted, THE FolderService SHALL apply the same `deleteMode` logic recursively to all Sub-folders and their sessions.
11. THE Sidebar SHALL display a context menu on right-click of a folder, offering "Rename" and "Delete" actions.
12. WHEN "Delete" is selected, THE Sidebar SHALL present a confirmation dialog showing the exact count of sessions and sub-folders that will be affected (e.g., "This will delete X sessions and Y sub-folders. Are you sure?"), with two options: "Delete sessions inside" and "Keep sessions (move to Uncategorized)".

---

### Requirement 2: 文件夹折叠 / 展开

**User Story:** As a user, I want to collapse and expand folders in the sidebar, so that I can manage screen space when I have many sessions.

#### Acceptance Criteria

1. THE Sidebar SHALL render each folder with a toggle control that collapses or expands the folder's session list.
2. WHEN a folder is collapsed, THE Sidebar SHALL hide all sessions and Sub-folders contained within that folder.
3. THE Sidebar SHALL persist the collapsed/expanded state of each folder in `app_settings` using the key `folder_collapsed_{id}`.
4. WHEN the application restarts, THE Sidebar SHALL restore each folder's collapsed/expanded state from `app_settings`.

---

### Requirement 3: 会话拖拽移动

**User Story:** As a user, I want to drag sessions into folders or right-click to move them, so that I can reorganize sessions without manual deletion and recreation.

#### Acceptance Criteria

1. THE Sidebar SHALL support drag-and-drop of a Session item onto a Folder item to move the session into that folder.
2. WHEN a session is dropped onto a folder, THE SessionService SHALL update the session's `folder_id` to the target folder's id.
3. THE Sidebar SHALL provide a "Move to..." context menu option on right-click of a Session item, listing all available folders and "Uncategorized".
4. WHEN a folder is selected from the "Move to..." menu, THE SessionService SHALL update the session's `folder_id` accordingly.
5. WHEN a session is moved to "Uncategorized", THE SessionService SHALL set the session's `folder_id` to NULL.
6. IF a drag-and-drop operation targets a Sub-folder that already contains the session, THEN THE Sidebar SHALL ignore the drop and make no changes.

---

### Requirement 4: 文件夹独立默认模型配置

**User Story:** As a user, I want each folder to have its own default model configuration, so that different projects can use different AI models without manual switching.

#### Acceptance Criteria

1. THE FolderService SHALL store an optional `default_config_id` on each folder, referencing a `model_configs` record.
2. WHEN a new Session is created inside a folder that has a `default_config_id`, THE SessionService SHALL set the session's `config_id` to the folder's `default_config_id`.
3. WHEN a new Session is created in Uncategorized (no folder), THE SessionService SHALL use the global default model config as the session's `config_id`.
4. THE Sidebar SHALL display a folder settings entry in the folder context menu, allowing the user to select a `default_config_id` from the list of available model configs.
5. WHERE a folder has no `default_config_id` set, THE SessionService SHALL fall back to the global default model config when creating sessions in that folder.
6. WHEN a folder's `default_config_id` is changed, THE FolderService SHALL NOT retroactively update the `config_id` of existing sessions in that folder.
7. WHERE the user opens folder settings, THE Sidebar SHALL offer an optional "Apply to all existing sessions in this folder?" action that, when confirmed, updates the `config_id` of all sessions currently in that folder to the new `default_config_id`.

---

### Requirement 5: 侧边栏搜索支持文件夹

**User Story:** As a user, I want search to work across all sessions regardless of folder, so that I can find any session without manually expanding every folder.

#### Acceptance Criteria

1. WHEN the user enters a search query in the Sidebar search box, THE Sidebar SHALL display all matching sessions across all folders and Uncategorized.
2. WHILE a search query is active, THE Sidebar SHALL flatten the folder hierarchy and show matching sessions without folder grouping.
3. WHEN the user enters a search query, THE Sidebar SHALL snapshot the current collapsed/expanded state of all folders before entering search mode. WHEN the search query is cleared, THE Sidebar SHALL restore exactly that pre-search snapshot, preserving any folders the user had collapsed.
4. IF no sessions match the search query, THEN THE Sidebar SHALL display a "No results found" message.

---

### Requirement 6: 数据模型变更

**User Story:** As a developer, I want the database schema to support folders and folder-session associations, so that folder data is persisted reliably.

#### Acceptance Criteria

1. THE Database SHALL contain a `folders` table with columns: `id` (TEXT PRIMARY KEY), `name` (TEXT NOT NULL), `parent_id` (TEXT, FK → folders.id, nullable), `icon` (TEXT, nullable), `default_config_id` (TEXT, FK → model_configs.id, nullable), `created_at` (INTEGER), `updated_at` (INTEGER).
2. THE Database SHALL add a `folder_id` column (TEXT, FK → folders.id, nullable) to the `sessions` table.
3. WHEN the application starts and the database schema version is below the required version, THE Database SHALL run the migration to add the `folders` table and `folder_id` column without data loss.
4. IF a `folders` record is deleted, THEN THE Database SHALL set `folder_id = NULL` on all referencing `sessions` rows (ON DELETE SET NULL).

---

### Requirement 7: 草稿自动保存

**User Story:** As a user, I want my unsent input to be saved automatically, so that I don't lose work when switching sessions or restarting the app.

#### Acceptance Criteria

1. WHILE the user is typing in the input box, THE DraftStore SHALL save the current input content to persistent storage at most once every 3 seconds (debounced).
2. THE DraftStore SHALL store drafts keyed by `session_id`, ensuring no cross-session contamination.
3. IF a draft's content exceeds 50,000 characters, THEN THE DraftStore SHALL truncate the content to 50,000 characters before saving.
4. WHEN the user switches to a different session, THE DraftStore SHALL load and restore the draft for the newly active session into the input box.
5. WHEN the application restarts and a session is opened that has a saved draft, THE DraftStore SHALL restore the draft content into the input box.
6. WHEN a draft is restored and the draft content is non-empty, THE Sidebar SHALL display a "Draft restored" hint with a "Discard" button.
7. WHEN the user clicks "Discard", THE DraftStore SHALL delete the draft for the current session and clear the input box.

---

### Requirement 8: 草稿发送后清除

**User Story:** As a user, I want the draft to be cleared automatically after I send a message, so that the input box is clean for the next message.

#### Acceptance Criteria

1. WHEN a message is sent successfully, THE DraftStore SHALL delete the draft associated with the current session.
2. IF a message send fails, THEN THE DraftStore SHALL retain the draft content so the user can retry.
3. THE Sidebar SHALL provide a "Clear draft" button visible when a non-empty draft exists for the current session.
4. WHEN the user clicks "Clear draft", THE DraftStore SHALL delete the draft for the current session and clear the input box.

---

### Requirement 10: 文件夹排序（低优先级）

**User Story:** As a user, I want to reorder folders or sort them by name or creation time, so that I can arrange my workspace in a way that matches my workflow.

#### Acceptance Criteria

1. THE `folders` table SHALL include a `sort_order` column (INTEGER, nullable, default NULL) to support manual ordering.
2. THE FolderService SHALL support updating a folder's `sort_order` via a dedicated reorder endpoint.
3. WHEN the user drags a folder to a new position in the Sidebar, THE Sidebar SHALL call the reorder endpoint to persist the new `sort_order` values for all affected folders.
4. THE Sidebar SHALL support sorting folders by: manual order (drag-and-drop, default), name (A–Z), or creation time (oldest first).
5. THE Sidebar SHALL persist the active sort mode in `app_settings` using the key `folder_sort_mode`, with values `"manual"`, `"name"`, or `"created_at"`.
6. WHEN `sort_mode = "manual"`, THE Sidebar SHALL render folders in ascending `sort_order` order; folders with NULL `sort_order` SHALL be sorted by `created_at ASC` as fallback.
7. WHEN `sort_mode = "name"` or `"created_at"`, THE Sidebar SHALL disable drag-to-reorder and render folders in the corresponding sorted order.

---

### Requirement 11: 草稿丢弃撤销（可选）

**User Story:** As a user, I want a brief window to undo a draft discard, so that I can recover content I accidentally dismissed.

#### Acceptance Criteria

1. WHEN the user clicks "Discard" on the draft restore banner, THE DraftStore SHALL NOT immediately delete the draft from persistent storage; instead it SHALL move the draft content to an in-memory `pendingDiscard` buffer keyed by `session_id`.
2. WHEN a draft is moved to `pendingDiscard`, THE InputArea SHALL display a toast notification: "草稿已丢弃 [撤销]" that auto-dismisses after 5 seconds.
3. WHEN the user clicks "撤销" within the 5-second window, THE DraftStore SHALL restore the draft content from `pendingDiscard` back into the input box and cancel the pending deletion.
4. WHEN the 5-second timer expires without the user clicking "撤销", THE DraftStore SHALL call `deleteDraft(sessionId)` to permanently remove the draft from SQLite.
5. IF the user switches to a different session while a discard is pending, THE DraftStore SHALL immediately commit the pending deletion for the previous session (do not carry over the undo window across session switches).
6. AT MOST ONE pending discard SHALL exist at a time per session; a new discard replaces any existing pending discard for the same session.

---

### Requirement 9: 草稿存储实现

**User Story:** As a developer, I want drafts stored in a reliable, per-session keyed store backed by SQLite, so that draft data is isolated, survives app restarts, and is not subject to browser storage quota limits.

#### Acceptance Criteria

1. THE Database SHALL contain a `drafts` table with columns: `session_id` (TEXT PRIMARY KEY), `content` (TEXT), `updated_at` (INTEGER, Unix seconds timestamp).
2. WHEN the application starts and the database schema version is below the required version, THE Database SHALL run the migration to add the `drafts` table without data loss.
3. THE DraftStore SHALL persist drafts by calling the backend API, which reads from and writes to the `drafts` table in `agent.db`.
4. THE DraftStore SHALL store each draft keyed by `session_id`, ensuring no cross-session contamination.
5. WHEN reading a draft for a session that has no stored record, THE DraftStore SHALL return an empty string.
6. THE DraftStore SHALL expose `saveDraft(sessionId, content)`, `loadDraft(sessionId)`, and `deleteDraft(sessionId)` as its public API.
7. FOR ALL valid draft records, saving then loading SHALL return the same content (round-trip property).
