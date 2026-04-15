# Implementation Plan: V1.1 Enhanced Experience

## Overview

Implement four experience upgrades for Desktop AI Agent (Tauri v2 + React 19 + Node.js Express sidecar): float window quick Q&A, session/message full-text search, custom system prompts/personas, and slash command menu. Implementation order: shared DB foundation → Feature 1 (FloatWindow) → Feature 2 (Search) → Feature 3 (SystemPrompt) → Feature 4 (CommandMenu).

## Tasks

- [x] 1. Shared DB Foundation — Schema migrations
  - [x] 1.1 Apply DB migrations in `server/src/shared/db.ts`
    - Add `ALTER TABLE sessions ADD COLUMN system_prompt TEXT` with migration guard (check column existence before altering)
    - Add `ALTER TABLE folders ADD COLUMN default_system_prompt TEXT` with migration guard
    - Create `messages_fts` FTS5 virtual table (`content='messages'`, `content_rowid='id'`)
    - Create three sync triggers: `messages_ai` (INSERT), `messages_ad` (DELETE), `messages_au` (UPDATE)
    - Backfill existing messages into FTS index: `INSERT INTO messages_fts(rowid, content) SELECT id, content FROM messages`
    - _Requirements: 2.1–2.3, 3.2, 3.5_

  - [x] 1.2 Update TypeScript types in `src/types.ts`
    - Add `systemPrompt: string | null` to `Session` interface
    - Add `defaultSystemPrompt: string | null` to `Folder` interface
    - Add `SearchResult` interface (sessionId, sessionTitle, messageId, messagePreview, messageCreatedAt, folderName, matchType)
    - Add `SlashCommand` interface (id, name, description, keywords)
    - _Requirements: 2.4, 3.2, 3.5, 4.4_

  - [x] 1.3 Update backend entities
    - Add `systemPrompt: string | null` to `server/src/domain/session/session.entity.ts`
    - Add `defaultSystemPrompt: string | null` to `server/src/domain/folder/folder.entity.ts` (create file if folder domain doesn't exist yet)
    - Update `session.repository.ts` SELECT queries to include `system_prompt` column (map snake_case → camelCase)
    - Update `session.service.ts` to accept and pass through `systemPrompt` on create/update
    - _Requirements: 3.2, 3.5, 3.6_

- [x] 2. Feature 1 — FloatWindow: Tauri & Vite setup
  - [x] 2.1 Configure Vite multi-entry build
    - Add `float.html` at project root (mirrors `index.html`, loads `src/float/main.tsx`)
    - Update `vite.config.ts` to add `float` as a second rollup input entry
    - _Requirements: 1.2, 1.4_

  - [x] 2.2 Update Tauri configuration and Rust main
    - Add float window entry to `tauri.conf.json` `app.windows` array: label `float`, 520×420, `alwaysOnTop: true`, `decorations: false`, `visible: false`
    - Register `CmdOrCtrl+Shift+Q` global shortcut in `src-tauri/src/main.rs` with toggle logic (show/focus if hidden, hide if visible, create if not yet existing)
    - Handle shortcut registration failure: emit a Tauri event to the main window to display a toast
    - _Requirements: 1.1, 1.2, 1.3, 1.12, 1.13_

- [x] 3. Feature 1 — FloatWindow: Frontend implementation
  - [x] 3.1 Create `src/stores/floatStore.ts`
    - State: `question`, `answer`, `isStreaming`, `selectedConfigId`, `abortController`
    - `loadLastConfig()`: GET `/api/settings/float_window_last_config_id`, fall back to default config
    - `setSelectedConfig(id)`: update state + PUT `/api/settings/float_window_last_config_id`
    - `sendMessage(config)`: POST `/api/chat/stream` SSE, accumulate chunks into `answer`
    - `stopStreaming()`: call `abortController.abort()`
    - `openInMain()`: emit Tauri event `float:open-in-main` with `{ question, answer }`, then reset
    - `reset()`: clear question, answer, isStreaming
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 1.8, 1.9_

  - [x] 3.2 Create FloatWindow UI components
    - `src/float/FloatApp.tsx`: root component, calls `loadLastConfig` on mount, renders FloatModelSelect + FloatChatArea + FloatActionBar
    - `src/float/FloatModelSelect.tsx`: dropdown listing all configs from `/api/configs`, calls `setSelectedConfig` on change
    - `src/float/FloatChatArea.tsx`: textarea input (Enter=send, Shift+Enter=newline) + streaming response area
    - `src/float/FloatResponse.tsx`: displays `answer` with "复制回答" button (writes to clipboard via `navigator.clipboard.writeText`)
    - `src/float/FloatActionBar.tsx`: "在主窗口中打开" button; shows confirmation dialog when draft is non-empty and user triggers close/hide
    - `src/float/main.tsx`: React entry point for float.html
    - _Requirements: 1.2, 1.4, 1.5, 1.8, 1.9, 1.10, 1.11_

  - [x] 3.3 Handle main window side of FloatWindow integration
    - In `src/stores/sessionStore.ts`, add `createSessionFromFloat(payload: { question: string; answer: string })` action that POSTs a new session + two messages (user + assistant)
    - In the main app root (e.g., `App.tsx`), add a `listen('float:open-in-main', ...)` handler that calls `createSessionFromFloat` and navigates to the new session
    - Handle hotkey conflict toast: listen for Tauri event from Rust and display toast notification
    - _Requirements: 1.9, 1.13_

  - [ ]* 3.4 Write property tests for FloatWindow (Property 2, 3)
    - **Property 2: FloatWindow 模型配置持久化 Round-Trip** — for any valid config id, saving to `app_settings` and reading back returns the same id
    - **Property 3: "在主窗口中打开" 创建正确 Session** — for any question+answer strings, the created session contains exactly those two messages in order (user first, assistant second)
    - File: `server/src/__tests__/float-window.property.test.ts`
    - **Validates: Requirements 1.6, 1.7, 1.9**

- [x] 4. Checkpoint — FloatWindow
  - Ensure FloatWindow builds (Vite multi-entry), Tauri compiles, and float store unit tests pass. Ask the user if questions arise.

- [x] 5. Feature 2 — Search: Backend
  - [x] 5.1 Create `server/src/domain/search/search.service.ts`
    - Implement `isFts5Available()` runtime probe (create + drop `_fts5_probe` virtual table)
    - Implement `searchFts5(query, folderId?)`: query `messages_fts` JOIN `sessions` LEFT JOIN `folders`, return `SearchResult[]`
    - Implement `searchLike(query, folderId?)`: `LIKE '%query%'` fallback on `messages.content` and `sessions.title`
    - Implement `search(query, folderId?)`: dispatch to FTS5 or LIKE based on availability; return 400-equivalent error object if `query.length < 2`
    - Results must be flat (no nesting), include all required fields per `SearchResult` interface
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.9, 2.10_

  - [x] 5.2 Create `server/src/domain/search/search.router.ts` and register it
    - `GET /api/search?q=<string>&folder_id=<string?>` → call `searchService.search(q, folder_id)`
    - Return 400 `{ error: "query too short" }` if `q.length < 2`
    - Register router in `server/src/index.ts`
    - _Requirements: 2.2, 2.8_

  - [ ]* 5.3 Write property tests for Search (Properties 5, 6, 7, 9)
    - **Property 5: 搜索触发阈值** — queries with length < 2 never reach the DB; queries ≥ 2 always execute
    - **Property 6: 搜索结果字段完整性** — every result has non-empty sessionTitle; messagePreview/timestamp/folderName may be null only for title-only matches
    - **Property 7: 搜索结果扁平化** — results array is always a flat list regardless of folder nesting depth
    - **Property 9: 文件夹过滤** — with folderId filter, all results belong to sessions in that folder subtree
    - File: `server/src/__tests__/search.property.test.ts`
    - **Validates: Requirements 2.2, 2.4, 2.5, 2.8, 2.10**

- [x] 6. Feature 2 — Search: Frontend
  - [x] 6.1 Create `src/stores/searchStore.ts`
    - State: `query`, `results`, `isSearching`, `folderFilterEnabled`, `highlightedMessageId`
    - `setQuery(q)`: debounce 300ms, only call `GET /api/search` if `q.length >= 2`; clear results if `q.length < 2`
    - `clearSearch()`: reset all state
    - `toggleFolderFilter()`: toggle `folderFilterEnabled`, re-run search if query is active
    - `navigateToResult(result)`: switch to session, set `highlightedMessageId`, trigger scroll
    - _Requirements: 2.2, 2.6, 2.7, 2.8, 2.10_

  - [x] 6.2 Create `src/components/Sidebar/SearchBox.tsx`
    - `<input>` with placeholder "搜索会话或消息…", controlled by `searchStore.query`
    - "仅当前文件夹" toggle switch wired to `toggleFolderFilter`
    - Clear (×) button wired to `clearSearch`
    - _Requirements: 2.1, 2.7, 2.10_

  - [x] 6.3 Create `src/components/Sidebar/SearchResultItem.tsx`
    - Display: session title (bold), message preview with keyword `<mark>` highlights, timestamp, folder name (muted)
    - `highlight(text, query)` helper: splits text around matches, wraps matches in `<mark>`
    - On click: call `navigateToResult`
    - _Requirements: 2.4, 2.6_

  - [x] 6.4 Modify `src/components/Sidebar/Sidebar.tsx`
    - Add `SearchBox` at top of session list
    - When `searchStore.query.length >= 2`: replace session list with `SearchResultItem` list from `searchStore.results`; show "未找到相关会话或消息" if results empty
    - When `searchStore.query` is empty: restore original session list + folder tree
    - _Requirements: 2.4, 2.5, 2.7, 2.9_

  - [x] 6.5 Implement scroll-to-message highlight in `src/components/Chat/MessageList.tsx`
    - Watch `searchStore.highlightedMessageId`; when set, call `scrollIntoView({ behavior: 'smooth', block: 'center' })` on the target message element, then apply a highlight CSS class
    - _Requirements: 2.6_

- [x] 7. Checkpoint — Search
  - Ensure search API returns correct results, frontend renders results with highlights, folder filter works. Ask the user if questions arise.

- [x] 8. Feature 3 — SystemPrompt: Backend
  - [x] 8.1 Create `server/src/domain/system-prompt/system-prompt.service.ts`
    - `resolve(sessionId)`: query session → if `systemPrompt` non-null/non-empty return it; else query folder → if `defaultSystemPrompt` non-null/non-empty return it; else query `app_settings` for `global_default_system_prompt`; return `null` if all empty
    - `inject(messages, sessionId)`: call `resolve`, if result non-null prepend `{ role: 'system', content: resolvedPrompt }` to messages array; truncate prompt to 4000 chars with warning log if exceeded
    - _Requirements: 3.3, 3.4_

  - [x] 8.2 Modify `server/src/domain/chat/chat.router.ts`
    - Accept optional `sessionId` in request body
    - Before calling `streamChat`, call `systemPromptService.inject(messages, sessionId)` when `sessionId` is present
    - _Requirements: 3.3_

  - [x] 8.3 Update session and folder PATCH endpoints
    - `session.service.ts` + `session.router.ts`: accept `systemPrompt` in PATCH body, validate length ≤ 2000 (return 400 if exceeded), persist to DB
    - `folder.service.ts` + `folder.router.ts`: accept `defaultSystemPrompt` in PATCH body, persist to DB (create folder domain files if they don't exist)
    - `session.service.ts` `create()`: when `folderId` is provided and folder has non-empty `defaultSystemPrompt`, copy it to new session's `system_prompt`
    - Add `PUT /api/settings/global_default_system_prompt` in `setting.router.ts`
    - _Requirements: 3.1, 3.2, 3.5, 3.6, 3.10_

  - [ ]* 8.4 Write property tests for SystemPrompt backend (Properties 10, 11, 12, 13, 14)
    - **Property 10: SystemPrompt 长度校验** — strings > 2000 chars are rejected; stored value never exceeds 2000 chars
    - **Property 11: SystemPrompt 持久化 Round-Trip** — any string ≤ 2000 chars saved and read back is identical
    - **Property 12: SystemPrompt 作为首条消息注入** — when resolved prompt is non-null, first message in enriched list has role `system` and content equals resolved prompt
    - **Property 13: SystemPrompt 优先级解析** — session > folder > global; higher-priority non-empty value always wins
    - **Property 14: 新 Session 继承文件夹默认 SystemPrompt** — new session in folder with non-empty `defaultSystemPrompt` gets that value as its `systemPrompt`
    - File: `server/src/__tests__/system-prompt.property.test.ts`
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6**

- [x] 9. Feature 3 — SystemPrompt: Frontend
  - [x] 9.1 Create `src/utils/personaPresets.ts`
    - Export `PERSONA_PRESETS` array with 5 presets + "清空": id, label, prompt text
    - Presets: 翻译助手, 香港法律顾问, 粤语口语伙伴, 代码审查专家, 创意写作伙伴
    - _Requirements: 3.7, 3.8, 3.9_

  - [x] 9.2 Create `src/components/Chat/SystemPromptPanel.tsx`
    - `PersonaSelect`: dropdown from `PERSONA_PRESETS`; on select, fill textarea (or clear if "清空")
    - `<textarea>`: controlled, `maxLength={2000}`, live character counter
    - `ScopeSelector`: radio/select for scope — "仅当前会话" | "当前文件夹下所有会话" | "全局默认"
    - `PreviewButton`: opens a Modal showing a simulated exchange with the current system prompt
    - `SaveButton`: calls `sessionStore.updateSystemPrompt(sessionId, prompt, scope)`
    - _Requirements: 3.1, 3.7, 3.8, 3.9, 3.10, 3.11_

  - [x] 9.3 Extend `src/stores/sessionStore.ts`
    - Add `updateSystemPrompt(sessionId, prompt, scope)` action:
      - `'session'`: PATCH `/api/sessions/:id` with `{ systemPrompt: prompt }`
      - `'folder'`: PATCH `/api/folders/:folderId` with `{ defaultSystemPrompt: prompt }`
      - `'global'`: PUT `/api/settings/global_default_system_prompt` with `{ value: prompt }`
    - Pass `sessionId` in the body of POST `/api/chat/stream` requests
    - _Requirements: 3.2, 3.3, 3.5, 3.10_

  - [ ]* 9.4 Write property test for SystemPrompt UI (Property 15)
    - **Property 15: Persona 选择填充文本域** — for any preset (excluding "清空"), textarea value equals the preset's prompt text; selecting "清空" results in empty string
    - File: `src/__tests__/system-prompt-ui.property.test.ts`
    - **Validates: Requirements 3.7, 3.8, 3.9**

- [x] 10. Checkpoint — SystemPrompt
  - Ensure system prompt is injected correctly in chat requests, priority resolution works, and persona presets fill the textarea. Ask the user if questions arise.

- [x] 11. Feature 4 — CommandMenu: Utilities
  - [x] 11.1 Create `src/utils/fuzzyMatch.ts`
    - `fuzzyMatch(query, target)`: returns true if query is a subsequence of target (case-insensitive)
    - `filterCommands(input, commands)`: strips leading `/` from input, returns commands where `fuzzyMatch` is true against `name` or any `keywords` entry, or `description`
    - _Requirements: 4.2, 4.9_

  - [x] 11.2 Create `src/utils/commands.ts`
    - Define `SlashCommand` interface with `execute: (ctx: CommandContext) => void`
    - Define `CommandContext` type (references to store actions needed by commands)
    - Export `COMMANDS` array with all 9 built-in commands: `new`, `model`, `rag on`, `rag off`, `clear`, `persona`, `export`, `save-draft`, `help`
    - Each command's `execute` calls the appropriate store action (e.g., `new` → `sessionStore.createSession()`)
    - _Requirements: 4.4, 4.11_

  - [ ]* 11.3 Write property tests for CommandMenu utilities (Properties 16, 17, 18, 19)
    - **Property 16: CommandMenu 斜杠触发** — input starting with `/` (not `//`) → menu visible; input starting with `//` or not starting with `/` → menu not visible
    - **Property 17: CommandMenu 模糊匹配过滤** — every command in filtered results matches the query; no non-matching commands appear
    - **Property 18: CommandMenu 键盘导航** — for N commands and any sequence of ↑/↓ presses, highlighted index stays in [0, N-1] and wraps correctly
    - **Property 19: CommandMenu Enter 执行命令** — pressing Enter on a highlighted command calls `execute` exactly once and closes the menu; command text is not sent as a message
    - File: `src/__tests__/command-menu.property.test.ts`
    - **Validates: Requirements 4.1, 4.2, 4.5, 4.6, 4.8**

- [x] 12. Feature 4 — CommandMenu: UI Component
  - [x] 12.1 Create `src/components/Chat/CommandMenu.tsx`
    - Popover absolutely positioned above InputArea
    - Renders filtered `COMMANDS` list using `filterCommands(input, COMMANDS)`
    - Each `CommandItem`: icon placeholder + name + description, highlighted state via CSS class
    - Keyboard: ↑/↓ move highlight with wrap-around; Enter executes highlighted command + closes; Esc closes + preserves input text
    - Click outside closes Popover
    - Empty state: "无匹配命令" when `filterCommands` returns empty array
    - Response time target: visible within 100ms of `/` input (200ms delay for IME compatibility)
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 4.6, 4.7, 4.9, 4.10_

  - [x] 12.2 Modify `src/components/Chat/InputArea.tsx`
    - Detect slash trigger: `value === '/'` or (`value.startsWith('/')` and `!value.startsWith('//')`)
    - Apply 200ms debounce before showing CommandMenu (IME compatibility), check `event.isComposing`
    - When CommandMenu is visible, intercept ↑/↓/Enter/Esc key events (prevent default)
    - On command execution: clear input field, do not submit as message
    - Double-slash `//` prefix: pass through as normal text, no CommandMenu
    - _Requirements: 4.1, 4.3, 4.6, 4.7, 4.8_

- [x] 13. Final Checkpoint — Full integration
  - Ensure all four features work end-to-end: FloatWindow toggles with hotkey, search returns highlighted results, system prompt is injected in chat, slash commands execute correctly. Ensure all non-optional tests pass. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Property tests use `fast-check` (already in project) with `numRuns: 100`
- DB migrations use migration guard pattern consistent with existing `server/src/shared/db.ts`
- FloatWindow shares the Express sidecar on port 3001 — no new backend processes needed
- `sessionId` must be forwarded from frontend to `/api/chat/stream` for system prompt injection to work
