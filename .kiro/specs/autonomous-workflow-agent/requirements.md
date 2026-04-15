# Requirements Document

## Introduction

V3.0 标志着 Desktop AI Agent 从"桌面集成助理"向"真正的自主 Agent"跃迁。核心目标是通过自然语言输入实现复杂任务的自动规划、多步执行和无人值守自动化。基于现有技术栈（Tauri v2 + React 19 + Node.js Express sidecar + LangChain/LangGraph + SQLite），本版本引入四大能力：

1. **自然语言 → 工作流编排**：用户描述目标，Agent 自动分解成步骤图（DAG），可视化编辑后执行。
2. **多 Agent 团队模式**：主管 Agent 协调专家 Agent 执行子任务，支持并发与纠错。
3. **长期向量记忆**：存储用户习惯、历史任务摘要，提升个性化响应质量。
4. **Cron / 事件触发执行**：支持定时任务和基于事件的主动触发，后台无人值守运行。

目标用户：重度生产力用户（办公白领、开发者、知识工作者）。

示例场景：
- "每周一自动抓雪球 A 股新闻，总结成 bullet points 存 Notion 并邮件我"
- "规划下个月东京旅行：航班+酒店+行程全自动"

## Glossary

- **App**: Desktop AI Agent Tauri v2 桌面应用程序。
- **Task_Planner**: 任务规划器，使用 LangGraph 将自然语言目标分解成可执行步骤的有向无环图（DAG）。
- **Workflow**: 任务工作流，由节点（子任务）和边（依赖关系）组成的 DAG 图结构。
- **Workflow_Node**: 工作流节点，表示一个可执行的子任务单元，类型包括 start、action、decision、end。
- **Workflow_Edge**: 工作流边，表示节点之间的依赖或条件跳转关系。
- **Workflow_Engine**: 工作流执行引擎，按照 DAG 拓扑顺序逐步执行节点并记录状态。
- **Workflow_Editor**: 基于 React Flow 的可视化工作流编辑器 UI 组件。
- **Orchestrator**: 多 Agent 协调器，负责将工作流节点分配给合适的 Agent 执行。
- **Supervisor_Agent**: 主管 Agent，负责任务规划、进度监控、失败纠错和结果聚合。
- **Specialist_Agent**: 专家 Agent，专注于特定工具能力（如搜索、文件操作、API 调用）。
- **Agent_Registry**: Agent 注册表，维护所有可用 Specialist Agent 的定义和工具绑定。
- **Long_Term_Memory**: 长期记忆模块，使用向量数据库存储用户偏好、历史任务摘要和上下文。
- **Memory_Service**: 长期记忆后端服务，负责记忆的嵌入、存储、检索和生命周期管理。
- **Cron_Scheduler**: 定时任务调度器，使用 node-cron 库支持周期性执行工作流。
- **Event_Trigger**: 事件触发器，基于文件系统变化（chokidar）或内部信号启动工作流。
- **Trigger**: 触发器的统称，包括 Cron_Scheduler 和 Event_Trigger。
- **Notification_Service**: 通知服务，通过 Tauri 系统通知 API 向用户推送任务完成/失败消息。
- **Session**: 会话，现有聊天会话实体，扩展为可关联 Workflow。
- **Folder**: 文件夹，现有文件夹实体，扩展为可关联默认工作流模板。
- **Setting_Service**: 现有后端 KV 设置服务。
- **Chat_Service**: 现有后端 SSE 流式对话服务。
- **Sensitive_Operation**: 敏感操作，包括写文件、发邮件、HTTP POST/PUT/DELETE、执行代码等需要用户确认的操作。
- **Safe_Operation**: 安全操作，包括读取、搜索、总结等不产生副作用的操作。
- **Checkpoint**: 检查点，工作流执行过程中持久化的状态快照，用于崩溃恢复。

---

## Requirements

### Requirement 1: 自然语言目标分解为工作流

**User Story:** As a user, I want to describe a goal in natural language, so that the Task_Planner automatically decomposes it into an executable workflow graph.

#### Acceptance Criteria

1. WHEN the user inputs a natural language goal in the chat input, THE Task_Planner SHALL first check if a reasoning model is configured in the current session/folder settings; IF not set, THE App SHALL prompt the user to select a reasoning model (e.g., o1, Claude 3.5 Sonnet, Qwen-Max) before proceeding with decomposition.
2. WHEN a reasoning model is available, THE Task_Planner SHALL use LangGraph to decompose the goal into a Workflow represented as a DAG within 5 seconds.
3. THE Workflow SHALL contain four types of Workflow_Node: start node（接收目标输入）, action node（工具调用）, decision node（条件分支）, and end node（输出结果）.
4. EACH Workflow_Node SHALL include the following metadata: unique id, node type, display label, tool binding (for action nodes), and input/output schema.
5. EACH Workflow_Edge SHALL include source node id, target node id, and an optional condition expression (for decision node outgoing edges).
6. THE Task_Planner SHALL generate Workflows containing between 2 and 20 Workflow_Nodes.
7. WHEN the Task_Planner generates a Workflow, THE App SHALL persist the Workflow as a JSON document in the SQLite `workflows` table.
8. IF the Task_Planner fails to decompose the goal within 10 seconds, THEN THE App SHALL display an error message "任务分解超时，请简化目标描述后重试" and cancel the decomposition.
9. IF the user input is ambiguous or too vague for decomposition, THEN THE Task_Planner SHALL return a clarification request as a numbered list of specific questions displayed in the chat, and wait for user response before re-planning.

---

### Requirement 2: 工作流可视化编辑

**User Story:** As a user, I want to view and edit the generated workflow graph visually, so that I can adjust the plan before execution.

#### Acceptance Criteria

1. WHEN a Workflow is generated, THE Workflow_Editor SHALL render the Workflow as an interactive DAG using React Flow, displaying all Workflow_Nodes and Workflow_Edges.
2. THE Workflow_Editor SHALL allow the user to add new Workflow_Nodes by dragging from a node palette containing start, action, decision, and end node types.
3. THE Workflow_Editor SHALL allow the user to delete existing Workflow_Nodes and their connected Workflow_Edges via a context menu or keyboard shortcut (Delete/Backspace).
4. THE Workflow_Editor SHALL allow the user to create new Workflow_Edges by dragging from one node's output handle to another node's input handle.
5. THE Workflow_Editor SHALL allow the user to edit Workflow_Node properties (label, tool binding, parameters) via a side panel that opens when a node is selected.
6. WHEN the user modifies the Workflow in the editor, THE Workflow_Editor SHALL validate the DAG structure: the graph SHALL contain exactly one start node, at least one end node, and no cycles.
7. IF the Workflow contains a cycle or missing start/end node, THEN THE Workflow_Editor SHALL highlight the invalid nodes in red, display inline error messages next to invalid nodes, and disable the "确认执行" button until the graph is valid.
8. WHEN the user clicks "确认执行" (enabled only when validation passes), THE Workflow_Editor SHALL save the updated Workflow to the `workflows` table and trigger execution.

---

### Requirement 3: 工作流执行与监控

**User Story:** As a user, I want to execute the workflow and monitor progress in real time, so that I can track each step and intervene if needed.

#### Acceptance Criteria

1. WHEN the user confirms workflow execution, THE Workflow_Engine SHALL execute Workflow_Nodes in topological order, respecting Workflow_Edge dependencies.
2. THE Workflow_Engine SHALL enforce a global concurrency limit of 3 simultaneously executing Workflows; IF the limit is reached, new Workflow executions SHALL be queued with status "queued" and THE App SHALL notify the user "工作流已排队，当前有 N 个工作流正在执行".
3. EACH Workflow_Node SHALL have a default execution timeout of 60 seconds; IF a node exceeds the timeout, THE Workflow_Engine SHALL treat it as a failure and proceed to the retry logic.
4. WHILE a Workflow is executing, THE Workflow_Editor SHALL highlight the currently executing node in blue and completed nodes in green.
5. WHEN a Workflow_Node completes execution, THE Workflow_Engine SHALL log the node id, execution duration, input, output, and status (success/failure) to a `workflow_logs` table.
6. THE App SHALL display a real-time execution console feed below the Workflow_Editor showing timestamped log entries for each node execution.
7. IF a Workflow_Node fails, THEN THE Workflow_Engine SHALL retry the node up to 3 times with exponential backoff (1s, 2s, 4s delays).
8. IF a Workflow_Node fails after 3 retries, THEN THE Workflow_Engine SHALL pause the Workflow, highlight the failed node in red, and display a prompt asking the user to "跳过此步骤", "手动修复后重试", or "终止工作流".
9. WHEN the user selects "跳过此步骤", THE Workflow_Engine SHALL mark the node as skipped and continue executing downstream nodes that do not depend on the skipped node's output.
10. WHEN all Workflow_Nodes complete (or are skipped), THE Workflow_Engine SHALL mark the Workflow status as "completed" and THE Notification_Service SHALL send a system notification "工作流执行完成".
11. WHILE a Workflow is executing, THE App SHALL allow the user to manually pause or cancel the Workflow via toolbar buttons.

---

### Requirement 4: 工作流模板管理

**User Story:** As a user, I want to save and reuse workflows as templates, so that I can quickly repeat common task patterns.

#### Acceptance Criteria

1. WHEN a Workflow execution completes successfully, THE App SHALL offer the user an option to "保存为模板".
2. WHEN the user saves a Workflow as a template, THE App SHALL persist the Workflow structure (nodes, edges, parameters) as a JSON document in the `workflow_templates` table with a user-provided name and optional description.
3. THE App SHALL provide a template library page listing all saved templates with name, description, node count, and created_at.
4. WHEN the user selects a template from the library, THE App SHALL create a new Workflow instance pre-populated with the template's nodes and edges, and open the Workflow_Editor for customization.
5. THE App SHALL allow the user to associate a default Workflow template with a Folder, so that new Sessions created in that Folder can trigger the associated template.
6. WHEN the user deletes a template, THE App SHALL remove the template record from the `workflow_templates` table without affecting any previously executed Workflow instances.
7. THE App SHALL support exporting a template as a standalone JSON file and importing a template from a JSON file.

---

### Requirement 5: 多 Agent 团队协作

**User Story:** As a user, I want the system to use specialized Agents working as a team, so that complex tasks are handled by the most capable Agent for each sub-task.

#### Acceptance Criteria

1. THE Orchestrator SHALL maintain an Agent_Registry containing all available Specialist_Agents, each defined with a unique id, name, description, persona prompt, and list of bound tools.
2. THE App SHALL provide 4 built-in Specialist_Agents: Search_Agent（网络搜索）, File_Agent（文件读写）, Code_Agent（代码生成与执行）, and API_Agent（HTTP API 调用）.
3. WHEN a Workflow_Node is ready for execution, THE Orchestrator SHALL select the most appropriate Specialist_Agent based on the node's tool binding and assign the node to that Agent.
4. THE Supervisor_Agent SHALL monitor all assigned Specialist_Agents and track their execution status in real time.
5. IF a Specialist_Agent does not produce a result within 60 seconds, THEN THE Supervisor_Agent SHALL reassign the task to an alternative Specialist_Agent with overlapping tool capabilities; IF no alternative is available, THE Supervisor_Agent SHALL attempt to execute the task directly or escalate to the user.
6. WHEN all sub-tasks assigned to Specialist_Agents complete, THE Supervisor_Agent SHALL aggregate the results and produce a unified output for the Workflow_Node.
7. IF the collaboration between Specialist_Agents exceeds 10 message rounds for a single Workflow_Node, THEN THE Supervisor_Agent SHALL terminate the collaboration, summarize partial results, and log a warning "协作轮次超限，已返回部分结果".
8. THE Orchestrator SHALL enforce a global token budget of 50,000 tokens per Workflow execution; IF the budget is exceeded, THE Orchestrator SHALL terminate the current Workflow, summarize partial results, and notify the user "工作流 token 预算已耗尽，已返回部分结果".
9. THE App SHALL display a real-time team activity log showing each Agent's name, assigned task, status, and message exchanges in a collapsible panel.

---

### Requirement 6: 自定义专家 Agent

**User Story:** As a user, I want to create custom Specialist Agents with specific personas and tools, so that I can tailor the Agent team to my workflow needs.

#### Acceptance Criteria

1. THE App SHALL provide an Agent management page where the user can create, edit, and delete custom Specialist_Agents.
2. WHEN creating a custom Specialist_Agent, THE user SHALL provide: name, description, persona prompt (system prompt), and select one or more tools from the available tool list.
3. THE Agent_Registry SHALL store custom Specialist_Agents in the `agents` table with columns: id, name, description, persona_prompt, tools (JSON array), is_builtin (boolean), created_at, updated_at.
4. THE Orchestrator SHALL treat custom Specialist_Agents identically to built-in Specialist_Agents during task assignment.
5. WHEN the user deletes a custom Specialist_Agent, THE App SHALL check for active Workflows referencing the Agent and display a confirmation warning "该 Agent 正在被 N 个工作流使用，确认删除？" before proceeding.
6. THE App SHALL prevent deletion of built-in Specialist_Agents.

---

### Requirement 7: 长期记忆存储与检索

**User Story:** As a user, I want the Agent to remember my preferences and past task outcomes, so that future interactions are personalized and context-aware.

#### Acceptance Criteria

1. THE Memory_Service SHALL use the existing LanceDB Vector_Store (co-located at `~/.ai-agent/memory.lance`) to store vector embeddings of memory entries.
2. EACH memory entry SHALL contain: id, content text, embedding vector, category (preference/task_summary/fact), source_session_id, created_at, and last_accessed_at.
3. WHEN a Workflow completes, THE Memory_Service SHALL automatically extract key facts and outcomes from the execution log and store them as memory entries with category "task_summary".
4. WHEN the user explicitly states a preference (e.g., "我喜欢简洁的报告格式"), THE Memory_Service SHALL detect the preference statement and store it as a memory entry with category "preference".
5. WHEN the Task_Planner begins decomposing a new goal, THE Memory_Service SHALL retrieve the top-3 most relevant memory entries (cosine similarity > 0.6) and inject them as additional context into the planning prompt.
6. THE Memory_Service SHALL enforce a maximum of 10,000 memory entries per user; WHEN the limit is reached, THE Memory_Service SHALL delete the oldest entries by created_at (FIFO) to make room for new entries.
7. THE Memory_Service SHALL complete a retrieval query within 500 milliseconds for up to 10,000 stored entries.

---

### Requirement 8: 记忆管理界面

**User Story:** As a user, I want to view, search, and manage my stored memories, so that I can control what the Agent remembers about me.

#### Acceptance Criteria

1. THE App SHALL provide a memory management page accessible from the sidebar navigation.
2. THE memory management page SHALL display a paginated list of memory entries showing content preview (first 100 characters), category badge, source session title, and created_at.
3. THE memory management page SHALL provide a search input that queries memory entries by content text using vector similarity search.
4. WHEN the user selects one or more memory entries, THE App SHALL allow batch deletion via a "删除选中" button.
5. THE App SHALL provide a global toggle in settings (key: `memory_enabled`, default: true) to enable or disable automatic memory collection.
6. WHILE `memory_enabled` is set to false, THE Memory_Service SHALL skip all automatic memory extraction and retrieval operations.
7. THE App SHALL provide a "清除所有记忆" button in the memory management page that deletes all memory entries after a confirmation dialog "确认清除所有记忆？此操作不可恢复".
8. THE memory management page SHALL support filtering by category (preference/task_summary/fact) and by time range (最近7天/30天/全部).
9. THE App SHALL provide an "导出所有记忆" button that exports all memory entries as a JSON file, and an "导入记忆" button that imports memory entries from a previously exported JSON file.

---

### Requirement 9: 定时任务调度

**User Story:** As a user, I want to set up recurring tasks using natural language schedules, so that the Agent runs workflows automatically on a regular basis.

#### Acceptance Criteria

1. WHEN the user inputs a natural language schedule description (e.g., "每周一上午9点"), THE Cron_Scheduler SHALL parse the description into a valid node-cron pattern and display the parsed pattern for user confirmation.
2. THE Cron_Scheduler SHALL persist each scheduled task in the `triggers` table with columns: id, name, type ("cron"), cron_pattern, workflow_template_id, enabled (boolean), last_run_at, next_run_at, created_at, updated_at.
3. WHILE a cron trigger is enabled, THE Cron_Scheduler SHALL execute the linked Workflow at the scheduled time in the background, regardless of whether the main window is open.
4. THE Cron_Scheduler SHALL support a maximum of 20 active (enabled) triggers concurrently.
5. IF the App is running in tray mode when a cron trigger fires, THEN THE Workflow_Engine SHALL execute the Workflow in the background and THE Notification_Service SHALL send a system notification "定时任务已开始: {trigger_name}".
6. WHEN a scheduled Workflow execution completes, THE Notification_Service SHALL send a system notification indicating success or failure with the trigger name.
7. IF the App was not running when a scheduled trigger was due, THEN THE Cron_Scheduler SHALL detect the missed execution on next App startup and prompt the user "定时任务 '{trigger_name}' 在离线期间错过了 N 次执行", with options: "仅补最近一次"（default）and "补执行所有错过次数（可能产生重复操作）".

---

### Requirement 10: 事件触发器

**User Story:** As a user, I want to set up event-based triggers that automatically start workflows when specific events occur, so that the Agent reacts to changes proactively.

#### Acceptance Criteria

1. THE Event_Trigger SHALL support two event source types: file system events (file created/modified/deleted in a watched directory) and internal events (workflow completed, memory threshold reached).
2. WHEN creating a file system Event_Trigger, THE user SHALL specify a directory path to watch and the event types to listen for (created, modified, deleted).
3. THE Event_Trigger SHALL use chokidar to monitor file system events and SHALL debounce rapid successive events with a 2-second window to avoid duplicate trigger firings.
4. THE Event_Trigger SHALL persist each trigger in the `triggers` table with columns: id, name, type ("event"), event_config (JSON), workflow_template_id, enabled (boolean), last_run_at, created_at, updated_at.
5. WHEN a monitored event occurs and the trigger is enabled, THE Event_Trigger SHALL start the linked Workflow and log the triggering event details in the `workflow_logs` table.
6. IF the watched directory does not exist or becomes inaccessible, THEN THE Event_Trigger SHALL mark the trigger as "error" status and THE Notification_Service SHALL send a system notification "事件触发器 '{trigger_name}' 监控路径不可访问".
7. THE App SHALL display a trigger management page listing all cron and event triggers with name, type, status (enabled/disabled/error), last_run_at, and next_run_at (for cron triggers).
8. THE trigger management page SHALL provide enable/disable toggle, edit, delete, and "立即测试" (manual trigger) buttons for each trigger.

---

### Requirement 11: 后台执行与系统通知

**User Story:** As a user, I want workflows to continue running in the background even when the main window is closed, so that long-running tasks complete without requiring my attention.

#### Acceptance Criteria

1. WHEN the user closes the main window while a Workflow is executing, THE App SHALL minimize to the system tray instead of quitting, and THE Workflow_Engine SHALL continue execution.
2. THE App SHALL display a tray icon with a context menu showing: "打开主窗口", "正在执行的工作流 (N)", and "退出".
3. WHILE one or more Workflows are executing in the background, THE tray icon SHALL display a spinning indicator or badge with the active workflow count (e.g., "3").
4. WHEN a background Workflow completes or fails, THE Notification_Service SHALL send a system notification with the Workflow name and final status.
5. THE Notification_Service SHALL support optional email notification: WHEN the user configures an email address in settings (key: `notification_email`), THE Notification_Service SHALL send an email summary upon Workflow completion or failure.
6. IF the user clicks "退出" from the tray menu while Workflows are executing, THEN THE App SHALL display a confirmation dialog "有 N 个工作流正在执行，退出将终止所有任务。确认退出？".
7. THE Setting_Service SHALL persist a `minimize_to_tray` setting (default: true) that controls whether closing the window minimizes to tray or quits the App.

---

### Requirement 12: 数据持久化与 Schema 扩展

**User Story:** As a developer, I want well-defined database schemas for workflows, agents, memories, and triggers, so that the new features integrate cleanly with the existing SQLite database.

#### Acceptance Criteria

1. THE App SHALL create a `workflows` table with columns: id, name, session_id (nullable FK → sessions), status (draft/queued/running/paused/completed/failed), graph_json (TEXT, stores DAG structure), checkpoint_json (TEXT, nullable, stores current execution state for crash recovery), last_checkpoint_at (INTEGER, nullable), created_at, updated_at.
2. THE App SHALL create a `workflow_templates` table with columns: id, name, description, graph_json (TEXT), folder_id (nullable FK → folders), created_at, updated_at.
3. THE App SHALL create a `workflow_logs` table with columns: id, workflow_id (FK → workflows), node_id, status (pending/running/success/failed/skipped), input_json, output_json, error_message, started_at, completed_at.
4. THE App SHALL create an `agents` table with columns: id, name, description, persona_prompt, tools (JSON array), is_builtin (boolean), created_at, updated_at.
5. THE App SHALL create a `memories` table with columns: id, content, category (preference/task_summary/fact), source_session_id (nullable FK → sessions), created_at, last_accessed_at.
6. THE App SHALL create a `triggers` table with columns: id, name, type (cron/event), cron_pattern (nullable), event_config (JSON, nullable), workflow_template_id (FK → workflow_templates), enabled (boolean default true), status (active/error), last_run_at, next_run_at (nullable), created_at, updated_at.
7. WHEN the App starts, THE App SHALL run database migrations to create any missing tables without affecting existing data.
8. THE App SHALL add the following keys to `app_settings`: `memory_enabled` (default "true"), `max_memory_items` (default "10000"), `minimize_to_tray` (default "true"), `notification_email` (default ""), `auto_execute_enabled` (default "true"), `sensitive_ops_require_confirm` (default "true").
9. THE `workflows.session_id` foreign key SHALL use SET NULL on session deletion, preserving workflow history when a Session is deleted.
10. THE `workflow_templates.folder_id` foreign key SHALL use SET NULL on folder deletion, preserving templates when a Folder is deleted.

---

### Requirement 13: 执行安全与权限控制

**User Story:** As a user, I want to control which operations the Agent can perform automatically, so that sensitive actions require my explicit approval.

#### Acceptance Criteria

1. THE App SHALL provide a global toggle in settings (key: `auto_execute_enabled`, default: true) to enable or disable automatic workflow execution; WHILE disabled, all trigger-initiated workflows SHALL require manual confirmation before execution.
2. THE Workflow_Engine SHALL classify Workflow_Node actions into two categories: safe operations (read, search, summarize) and sensitive operations (write file, send email, HTTP POST/PUT/DELETE, execute code).
3. WHEN a Workflow_Node involves a sensitive operation, THE Workflow_Engine SHALL pause execution and display a confirmation dialog showing the operation details, target, and parameters, requiring user approval before proceeding.
4. THE App SHALL provide a per-Agent tool permission configuration: EACH Specialist_Agent's tool list SHALL require explicit user authorization on first use, similar to a grant-based permission model.
5. THE Setting_Service SHALL persist a `sensitive_ops_require_confirm` setting (default: true); WHEN set to false, sensitive operations SHALL execute without confirmation (power-user mode).

---

### Requirement 14: 崩溃恢复与状态持久化

**User Story:** As a user, I want the system to recover gracefully from crashes or unexpected restarts, so that in-progress workflows are not lost.

#### Acceptance Criteria

1. WHEN the App starts, THE Workflow_Engine SHALL query the `workflows` table for any Workflows with status "running" or "paused" and display a recovery prompt listing each interrupted Workflow with its name and last completed node.
2. THE recovery prompt SHALL offer three options per interrupted Workflow: "从断点继续执行", "重新开始执行", or "标记为失败".
3. WHEN the user selects "从断点继续执行", THE Workflow_Engine SHALL read the `workflow_logs` table to determine the last successfully completed node and resume execution from the next pending node.
4. THE Workflow_Engine SHALL persist the current execution state (active node id, accumulated outputs) to the `workflows` table after each node completes, ensuring crash recovery has accurate checkpoint data.
5. THE App SHALL add a `last_checkpoint_at` column to the `workflows` table to track the timestamp of the most recent state persistence.
6. THE App SHALL provide an "执行日志导出" button on the workflow detail page that exports the complete `workflow_logs` entries for a Workflow as a Markdown file.
