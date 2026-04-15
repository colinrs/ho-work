# Requirements Document

## Introduction

V2.0 标志着 Desktop AI Agent 从"增强型聊天助手"向"系统级智能助理"的跃迁。核心目标是通过本地工具执行和桌面控制能力，让 Agent 从"回答问题"转向"替用户做事"。

基于现有技术栈（Tauri v2 + React 19 + Node.js Express sidecar + LangChain + SQLite），本版本引入五大能力模块：

1. 文件系统读写/整理：安全读写本地文件、批量操作文件夹
2. 浏览器自动化控制：打开网页、搜索、填表、提取信息（纯 headless 模式，无视觉依赖）
3. 网页搜索 + 实时信息工具：联网搜索、总结网页内容
4. 初步应用内 Copilot：插件式集成 VS Code / Obsidian，提供上下文感知操作（纯文本模式）
5. 拖拽文件直接 RAG：扩展 V1.0 RAG，支持拖拽文件即时分析 + 操作（限文本文件）

所有能力均在本地沙盒内运行，数据不离本地。图片理解 / OCR / 截图分析等视觉相关功能推迟到后续版本。

目标用户：办公/开发者用户，需要自动化日常任务。

## Glossary

- **App**: Desktop AI Agent Tauri v2 桌面应用程序
- **Tool_Registry**: 工具注册表，维护所有可用 LangChain Tool 的定义、schema 和权限级别
- **Execution_Service**: 执行服务，协调 Tool 调用链、安全检查和用户确认流程
- **Sand_Box**: 本地沙盒，限制工具访问权限的用户授权范围（文件夹/域名/App）
- **File_System_Tool**: 文件系统工具集，支持读写/整理/批量操作的 LangChain Tool 集合
- **Browser_Automation**: 浏览器自动化模块，使用 Playwright headless 浏览器执行网页操作
- **Web_Search_Tool**: 网页搜索工具，使用 Tavily / Serper / DuckDuckGo 等 LangChain Tool 检索实时信息
- **App_Copilot**: 应用内 Copilot 模块，以插件形式集成外部 App（VS Code / Obsidian）
- **Drag_RAG**: 拖拽文件 RAG 模块，扩展 V1.0 知识库，支持拖拽文件即时索引 + 工具操作
- **Chat_Service**: 现有后端 SSE 流式对话服务
- **Setting_Service**: 现有后端 KV 设置服务
- **Session**: 现有会话实体，扩展为可关联工具执行日志
- **Confirmation_Dialog**: 用户确认对话框，在执行敏感操作前展示预览并等待用户批准

---

## Requirements

### Requirement 1: Tool Registry and Execution Framework

**User Story:** As a developer, I want a unified tool registration and execution framework, so that all agent capabilities (file, browser, search, copilot) share consistent discovery, permission checking, and invocation patterns.

#### Acceptance Criteria

1. THE Tool_Registry SHALL maintain a `tools` table in SQLite with columns: id, name, description, schema_json, is_builtin, sensitivity, created_at. THE sensitivity field SHALL be one of: "read" (safe), "write" (dangerous), "execute" (dangerous); tools with sensitivity "write" or "execute" SHALL always trigger Confirmation_Dialog.
2. WHEN the App starts, THE Tool_Registry SHALL seed all builtin tools (file, browser, search, copilot) into the `tools` table using an idempotent migration guard.
3. THE Execution_Service SHALL resolve the requested tool name against the Tool_Registry before invocation.
4. WHEN a tool with sensitivity "write" or "execute" is invoked, THE Execution_Service SHALL present a Confirmation_Dialog showing the planned action details and wait for user approval before proceeding.
5. THE Execution_Service SHALL log each tool invocation (tool_name, parameters, result_status, duration_ms, timestamp) to a `tool_executions` table in SQLite.
6. IF a tool invocation throws an unhandled exception, THEN THE Execution_Service SHALL catch the error, log the error details, and return a structured error message to the Chat_Service for display.
7. THE Chat_Service SHALL integrate with LangChain tool-calling to allow the LLM to select and invoke registered tools during a conversation turn.
8. THE App SHALL support a global emergency stop hotkey (CmdOrCtrl+Shift+Esc) that aborts all running tool executions via AbortController and displays a toast "所有操作已中止".

---

### Requirement 2: Sandbox Permission Management

**User Story:** As a user, I want to control which folders, domains, and apps the Agent can access, so that my data remains safe and the Agent operates within boundaries I define.

#### Acceptance Criteria

1. THE Sand_Box SHALL persist authorized folder paths as a JSON array under the app_settings key `file_permissions`.
2. THE Sand_Box SHALL persist authorized domains as a JSON array under the app_settings key `domain_permissions`.
3. THE Sand_Box SHALL persist authorized app integrations as a JSON array under the app_settings key `app_permissions`.
4. WHEN a tool attempts to access a file path outside authorized folders, THE Sand_Box SHALL block the operation and return an error message "该路径未授权，请在设置中添加文件夹权限".
5. WHEN a tool attempts to navigate to a domain not in the authorized list, THE Sand_Box SHALL prompt the user with a Confirmation_Dialog "允许访问 {domain} 及其子域名？" and persist both the domain and its subdomains (e.g., *.taobao.com) upon approval.
6. THE App SHALL provide a settings page section where the user can add, remove, and view authorized folders (via Tauri directory picker dialog), domains, and app integrations.
7. WHEN the user adds a folder via the directory picker, THE Setting_Service SHALL append the selected path to the `file_permissions` JSON array.
8. BEFORE any file system operation on an authorized path, THE Sand_Box SHALL pre-check path existence and write accessibility; IF the path is inaccessible due to OS-level restrictions (e.g., macOS SIP, Windows UAC), THE Sand_Box SHALL return the message "系统权限不足，请以管理员身份运行或检查文件夹所有者".

---

### Requirement 3: File System Read/Write/Organize

**User Story:** As a user, I want the Agent to read, write, and organize my local files, so that it can automate file management tasks like renaming, sorting, and batch operations.

#### Acceptance Criteria

1. THE File_System_Tool SHALL register the following LangChain Tools with the Tool_Registry: read_file, write_file, list_dir, move_file, rename_file, create_folder, delete_file, batch_rename.
2. WHEN the user commands a file organization task (e.g., "整理下载文件夹"), THE File_System_Tool SHALL use list_dir to enumerate files, classify files by extension and metadata, and compose a batch operation plan.
3. BEFORE any write, delete, or move operation, THE Execution_Service SHALL display a preview diff in the Confirmation_Dialog as a markdown list (e.g., "- 重命名: old_name.jpg → 2025-02-28_发票_123.jpg") with a total changes count summary, and wait for user approval.
4. IF a file operation fails due to OS permission denial, THEN THE File_System_Tool SHALL log the error and return the message "操作失败：请检查文件夹权限" to the user.
5. IF a file operation fails due to the target file being locked by another process, THEN THE File_System_Tool SHALL log the error and return the message "文件被占用，请关闭相关程序后重试".
6. THE File_System_Tool SHALL reject any single file operation on a file larger than 50 MB and return the message "文件超过 50MB 限制".
7. THE File_System_Tool SHALL reject any batch operation involving more than 100 files and return the message "批量操作限 100 个文件/次".
8. THE File_System_Tool SHALL support UTF-8 encoded file paths and filenames on all platforms (macOS, Windows, Linux).

---

### Requirement 4: Browser Automation

**User Story:** As a user, I want the Agent to control a headless browser, so that it can automate web tasks like searching, filling forms, and extracting page content without visual dependencies.

#### Acceptance Criteria

1. THE Browser_Automation SHALL use Playwright in headless Chromium mode, launched as a child process of the sidecar.
2. THE Browser_Automation SHALL register the following LangChain Tools with the Tool_Registry: open_url, navigate_to, click_selector, type_text, extract_text, submit_form.
3. WHEN the user commands a web task (e.g., "在淘宝搜无线耳机"), THE Browser_Automation SHALL open the target page, perform the requested interactions via selectors, and extract results as structured text.
4. THE Browser_Automation SHALL use an isolated browser profile with no persistent cookies or login state between sessions.
5. THE Browser_Automation SHALL enforce a minimum interval of 1 second between consecutive browser actions to reduce detection risk.
6. THE Browser_Automation SHALL apply stealth mode (playwright-extra + stealth plugin) with randomized user-agent strings to reduce bot detection risk.
7. THE Browser_Automation SHALL limit to 1 active browser instance per Session.
8. THE Execution_Service SHALL log each browser action (action_type, url, selector, timestamp) to the UI execution console in real time.
9. IF a browser action fails because the target element is not found, THEN THE Browser_Automation SHALL retry the action up to 2 times with a 2-second wait between retries.
10. IF a browser action still fails after retries, THEN THE Browser_Automation SHALL return the message "操作失败：未找到目标元素，请提供更多细节" to the user.
11. WHEN a Session ends or the user explicitly requests, THE Browser_Automation SHALL close the browser instance and release all associated resources.
12. IF the browser instance memory usage exceeds 500 MB, THEN THE Browser_Automation SHALL force-close the instance, log a warning, and notify the user "浏览器内存超限，已自动关闭".

---

### Requirement 5: Web Search and Real-Time Information

**User Story:** As a user, I want the Agent to search the web and summarize results, so that it can access real-time information beyond its training data.

#### Acceptance Criteria

1. THE Web_Search_Tool SHALL integrate with LangChain-compatible search providers (Tavily, Serper, or DuckDuckGo) and register a `search_web` Tool with the Tool_Registry.
2. WHEN the user commands a search query, THE Web_Search_Tool SHALL execute the search and return structured JSON containing an array of results, each with fields: title, snippet, url.
3. THE Web_Search_Tool SHALL return a maximum of 10 results per search query.
4. THE Web_Search_Tool SHALL support search operators (e.g., "site:reddit.com") passed through to the underlying provider.
5. WHEN search results are returned, THE Execution_Service SHALL inject the results into the RAG context for the current conversation turn so the LLM can reference them in its response.
6. WHILE the subscription_level in app_settings is "free", THE Web_Search_Tool SHALL enforce a limit of 5 searches per calendar day and return the message "免费版每日搜索次数已用完，请升级 Pro" when the limit is reached.
7. WHILE the subscription_level in app_settings is "pro", THE Web_Search_Tool SHALL allow unlimited searches.
8. THE Setting_Service SHALL persist the user's preferred search provider under the key `search_provider` with a default value of "tavily".
9. THE Setting_Service SHALL persist the search provider API key under the key `search_api_key`, encrypted using the existing AES-256-GCM crypto module.

---

### Requirement 6: App Copilot Integration

**User Story:** As a user, I want the Agent to integrate with VS Code and Obsidian, so that it can read my current editing context and provide context-aware suggestions.

#### Acceptance Criteria

1. THE App_Copilot SHALL support integration with VS Code and Obsidian as the initial two target applications.
2. THE App_Copilot SHALL use a file watcher mechanism to monitor the active workspace directory of each authorized app for context changes.
3. WHEN the user is in VS Code, THE App_Copilot SHALL read the currently selected text or active file content and send the context to the Chat_Service for processing.
4. WHEN the Chat_Service returns a suggestion based on Copilot context, THE App_Copilot SHALL provide an "insert" action that writes the suggestion back to the source file at the cursor position.
5. THE Sand_Box SHALL require explicit user authorization before the App_Copilot can access any app workspace, prompted via Confirmation_Dialog "允许访问 {app_name} workspace?".
6. THE App SHALL display the Copilot connection status (active/inactive) for each integrated app in the settings page.
7. THE App_Copilot SHALL operate in text-only mode; binary file content and image content SHALL be excluded from context reading.
8. THE App SHALL provide a one-click install link for each supported app's companion plugin (opening the respective marketplace URL via Tauri shell).

---

### Requirement 7: Drag-and-Drop File RAG

**User Story:** As a user, I want to drag files into the chat window for instant analysis and combined tool operations, so that I can quickly work with file content without manual upload steps.

#### Acceptance Criteria

1. THE Drag_RAG SHALL accept files dropped onto the chat window and support the following formats: PDF, DOCX, TXT, MD, CSV, XLSX.
2. WHEN a supported file is dropped, THE Drag_RAG SHALL immediately display a toast notification "正在索引..." and begin parsing and indexing the file content into the existing V1.0 knowledge base vector store.
3. WHEN an unsupported file type is dropped, THE Drag_RAG SHALL display the message "不支持该文件类型，请转换为文本格式后重试".
4. THE Drag_RAG SHALL support multi-file drag, accepting up to 5 files per drop operation.
5. IF more than 5 files are dropped at once, THEN THE Drag_RAG SHALL reject the operation and display the message "每次最多拖入 5 个文件".
6. WHEN indexing multiple files, THE Drag_RAG SHALL use a concurrency-limited queue (max 2 concurrent) and display progress in the toast: "正在索引 (2/5) 文件..." with a cancel button.
7. WHEN file indexing completes, THE Execution_Service SHALL combine the indexed content with available tools so the LLM can both reference the file content and perform operations (e.g., "读这个 CSV 后生成新表保存").
8. THE Drag_RAG SHALL complete the indexing toast-to-ready transition within 3 seconds for files under 1 MB.
9. THE Drag_RAG SHALL use the existing V1.0 Knowledge_Service parsing libraries (mammoth for DOCX, pdf-parse for PDF) and add csv-parse and xlsx for CSV/XLSX support.

---

### Requirement 8: Subscription and Tool Access Control

**User Story:** As a user, I want a clear free/pro tier distinction, so that I understand which tools are available to me and can upgrade for advanced capabilities.

#### Acceptance Criteria

1. THE Setting_Service SHALL persist the subscription level under the key `subscription_level` with allowed values "free" and "pro", defaulting to "free".
2. WHILE the subscription_level is "free", THE Execution_Service SHALL enforce a limit of 10 tool executions per calendar day across all tool types. THE daily limit SHALL reset at 00:00 local time (user timezone), tracked via app_settings key `daily_executions_reset_date`.
3. WHILE the subscription_level is "free", THE Execution_Service SHALL restrict available tools to read-only operations: read_file, list_dir, search_web (with daily limit), and extract_text.
4. WHILE the subscription_level is "pro", THE Execution_Service SHALL allow unlimited tool executions and grant access to all registered tools including write_file, move_file, delete_file, batch_rename, browser automation tools, and copilot tools.
5. WHEN a free-tier user attempts to invoke a pro-only tool, THE Execution_Service SHALL return the message "该功能需要 Pro 订阅" and display a toast with a link to the settings upgrade section.
6. WHEN a free-tier user reaches the daily execution limit, THE Execution_Service SHALL return the message "免费版每日执行次数已用完，请升级 Pro".
7. THE App SHALL validate the subscription level using a local license key (signed with expiration timestamp) stored in app_settings under the key `license_key`. Future versions SHALL integrate Stripe or Paddle for server-side validation.
8. WHEN the App is installed for the first time, THE Setting_Service SHALL set `pro_trial_end` to 7 days from the installation date, granting full Pro access during the trial period.
9. WHEN the pro_trial_end date has passed and no valid license_key is present, THE App SHALL revert to free-tier restrictions and display a one-time toast "Pro 试用已结束，部分功能已锁定".

---

### Requirement 9: Execution Console UI

**User Story:** As a user, I want to see a real-time log of what the Agent is doing, so that I can understand and verify each automated action.

#### Acceptance Criteria

1. THE App SHALL display an execution console panel adjacent to the chat window, showing a chronological list of tool invocations for the current Session.
2. WHEN a tool is invoked, THE execution console SHALL display the tool name, a human-readable summary of parameters, and a status indicator (pending/running/success/failed).
3. WHEN a tool invocation completes, THE execution console SHALL update the entry with the result status and duration.
4. THE execution console SHALL support collapse and expand (default collapsed) to avoid occupying excessive chat space.
5. WHEN the user clicks an execution entry, THE App SHALL display the full invocation details including parameters and result payload in an expandable detail view.
6. THE execution console SHALL persist entries for the duration of the Session and clear when the Session is deleted.
7. THE execution console SHALL provide an "导出日志" button that exports all entries for the current Session as a Markdown file.

---

### Requirement 10: Data Model and Migration

**User Story:** As a developer, I want well-defined database schema changes for V2.0, so that new features integrate cleanly with the existing SQLite database.

#### Acceptance Criteria

1. THE App SHALL create a `tools` table in SQLite with columns: id TEXT PRIMARY KEY, name TEXT UNIQUE, description TEXT, schema_json TEXT, is_builtin INTEGER, sensitivity TEXT, created_at INTEGER.
2. THE App SHALL create a `tool_executions` table in SQLite with columns: id TEXT PRIMARY KEY, session_id TEXT, tool_name TEXT, parameters_json TEXT, result_status TEXT, error_message TEXT, duration_ms INTEGER, created_at INTEGER, with a foreign key on session_id referencing sessions(id) with CASCADE DELETE.
3. THE App SHALL add the following keys to app_settings: subscription_level, license_key, pro_trial_end, file_permissions, domain_permissions, app_permissions, search_provider, search_api_key, auto_execute_enabled, daily_executions_reset_date, daily_execution_count.
4. WHEN the App starts, THE migration logic SHALL create new tables and seed builtin tools using an idempotent guard (IF NOT EXISTS), preserving all existing data.
5. WHEN a Session is deleted, THE App SHALL cascade-delete all associated tool_executions records.
