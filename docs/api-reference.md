# API Reference

Base URL: `http://127.0.0.1:3001/api`

All endpoints accept and return `application/json` unless noted. Timestamps are Unix milliseconds.

---

## Health

### `GET /health`

Returns server liveness status.

**Response**
```json
{ "ok": true }
```

---

## Chat

### `POST /api/chat/stream`

Stream a chat response as Server-Sent Events (SSE).

**Content-Type**: `application/json`
**Response Content-Type**: `text/event-stream`

**Request Body**

| Field | Type | Required | Description |
|---|---|---|---|
| `messages` | `ChatMessage[]` | Yes | Conversation history. Each message: `{ role: 'user'|'assistant'|'system', content: string }` |
| `config` | `ChatConfig` | Yes | LLM configuration. See [ChatConfig](#chatconfig) |
| `sessionId` | `string` | No | Session ID for system prompt injection, memory, and tool execution tracking |
| `useRag` | `boolean` | No | Enable RAG retrieval from indexed knowledge documents |
| `useTools` | `boolean` | No | Enable tool-call loop |
| `skillId` | `string` | No | Pin a specific skill (overrides auto-matching) |
| `workDir` | `string` | No | Absolute working directory path for file operations |
| `attachments` | `Attachment[]` | No | Files to inject. Each: `{ name, type: 'image'|'text', content: string }` |

**SSE Events**

| Event | Payload | Description |
|---|---|---|
| `memory_used` | `{ memories: [{id, content, category}] }` | Memories retrieved and injected into context |
| `chunk` | `{ chunk: string }` | Incremental text token |
| `tool_call` | `{ toolName, params, executionId }` | LLM is calling a tool |
| `tool_result` | `{ executionId, result, status }` | Tool execution completed |
| `confirmation_required` | `{ executionId, toolName, params, previewMarkdown }` | Tool needs user approval; stream pauses |
| `rag_timeout` | `{}` | RAG retrieval exceeded 800 ms |
| `error` | `{ error: string }` | Unrecoverable error |
| `done` | `{ citations: Citation[] }` | Stream complete. Citations reference RAG source chunks |

**Slash Command Shortcuts**

The following slash commands are intercepted before the LLM call:

| Command | Behaviour |
|---|---|
| `/remember <text>` | Stores text as a `fact` memory (requires `memory_enabled=true`) |
| `/forget <query>` | Deletes the closest matching memory |

---

### ChatConfig

```typescript
interface ChatConfig {
  apiKey: string
  baseUrl: string
  model: string
  maxTokens?: number     // default 2048
  temperature?: number   // default 0.7
}
```

---

## Sessions

### `GET /api/sessions`

List all sessions.

**Response**: `Session[]`

---

### `POST /api/sessions`

Create a new session.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `title` | `string` | Yes |
| `configId` | `string` | No |
| `folderId` | `string` | No |

**Response**: `Session`

---

### `PATCH /api/sessions/:id`

Update session metadata.

**Request Body** (all fields optional)

| Field | Type |
|---|---|
| `title` | `string` |
| `configId` | `string \| null` |
| `folderId` | `string \| null` |
| `systemPrompt` | `string \| null` |
| `useRag` | `boolean` |

**Response**: `{ ok: true }`

---

### `POST /api/sessions/:id/move`

Move a session to a different folder.

**Request Body**

| Field | Type |
|---|---|
| `folderId` | `string \| null` |

**Response**: `{ ok: true }`

---

### `DELETE /api/sessions/:id`

Delete a session and all its messages (cascade).

**Response**: `{ ok: true }`

---

## Messages

### `GET /api/messages/:sessionId`

Get all messages for a session, ordered by creation time.

**Response**: `Message[]`

---

### `POST /api/messages`

Persist a message.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `sessionId` | `string` | Yes |
| `role` | `'user' \| 'assistant' \| 'system'` | Yes |
| `content` | `string` | Yes |
| `isError` | `boolean` | No |

**Response**: `Message`

---

### `DELETE /api/messages/:sessionId/from/:messageId`

Delete a message and all subsequent messages in the session (used for regeneration).

**Response**: `{ ok: true }`

---

## Model Configurations

### `GET /api/configs`

List all model configurations. API keys are **not** returned in plain text.

**Response**: `ModelConfig[]`

---

### `POST /api/configs`

Create a model configuration.

**Request Body**

| Field | Type | Required | Default |
|---|---|---|---|
| `name` | `string` | Yes | |
| `apiKey` | `string` | Yes | |
| `baseUrl` | `string` | Yes | |
| `model` | `string` | Yes | |
| `maxTokens` | `number` | No | `2048` |
| `temperature` | `number` | No | `0.7` |
| `isDefault` | `boolean` | No | `false` |

**Response**: `ModelConfig`

---

### `POST /api/configs/test`

Test an API key / endpoint combination.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `apiKey` | `string` | Yes |
| `baseUrl` | `string` | Yes |
| `model` | `string` | Yes |

**Response**: `{ success: boolean, latency?: number, error?: string }`

---

### `PATCH /api/configs/:id`

Update a model configuration (partial update).

**Response**: `{ ok: true }`

---

### `DELETE /api/configs/:id`

Delete a model configuration.

**Response**: `{ ok: true }`

---

## Settings

### `GET /api/settings/batch?keys=<csv>`

Get multiple settings by comma-separated key list.

**Response**: `Record<string, string | null>`

---

### `GET /api/settings/:key`

Get a single setting value.

**Response**: `{ value: string | null }`

---

### `PUT /api/settings/:key`

Set a setting value.

**Request Body**: `{ value: string }`

**Response**: `{ ok: true }`

**Known Setting Keys**

| Key | Type | Description |
|---|---|---|
| `memory_enabled` | `'true'|'false'` | Enable automatic memory extraction |
| `max_memory_items` | `string(number)` | Maximum stored memories |
| `rag_enabled` | `'true'|'false'` | Enable RAG for chat |
| `memory_extract_every_n` | `string(number)` | Extract memories every N messages (default 8) |
| `search_provider` | `'tavily'` | Web search provider |
| `search_api_key` | `string` | API key for web search |
| `auto_execute_enabled` | `'true'|'false'` | Auto-execute safe tool calls |
| `minimize_to_tray` | `'true'|'false'` | Minimize to system tray on close |
| `notification_email` | `string` | Email for workflow notifications |
| `smtp_host` / `smtp_port` / `smtp_user` / `smtp_pass` | `string` | SMTP config |

---

## Folders

### `GET /api/folders`

List all folders.

**Response**: `Folder[]`

---

### `POST /api/folders`

Create a folder.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `name` | `string` | Yes |
| `parentId` | `string \| null` | No |
| `defaultConfigId` | `string \| null` | No |

**Response**: `Folder`

---

### `PUT /api/folders/reorder`

Batch update sort order.

**Request Body**: `{ updates: Array<{ id: string; sortOrder: number }> }`

**Response**: `{ ok: true }`

---

### `PATCH /api/folders/:id`

Rename or set default system prompt on a folder.

**Request Body** (all optional)

| Field | Type |
|---|---|
| `name` | `string` |
| `defaultSystemPrompt` | `string \| null` |

**Response**: `{ ok: true }`

---

### `PATCH /api/folders/:id/config`

Set the default model configuration for a folder.

**Request Body**: `{ configId: string | null }`

**Response**: `{ ok: true }`

---

### `POST /api/folders/:id/apply-config`

Apply a config to all sessions in a folder.

**Request Body**: `{ configId: string }`

**Response**: `{ ok: true }`

---

### `DELETE /api/folders/:id?deleteMode=ungroup|cascade`

Delete a folder.

| Query Param | Values | Description |
|---|---|---|
| `deleteMode` | `ungroup` (default) | Move contained sessions to root |
| `deleteMode` | `cascade` | Delete folder and all contained sessions |

**Response**: `{ ok: true }`

---

## Knowledge (RAG)

### `POST /api/knowledge/upload`

Upload a document for indexing. Responds immediately with `202 Accepted`; indexing runs in background.

**Content-Type**: `multipart/form-data`
**Field**: `file` (max 50 MB)
**Supported extensions**: `.pdf`, `.docx`, `.txt`, `.md`, `.csv`, `.xlsx`

**Response** `202`: `KnowledgeDoc`

**Error Codes**

| Code | Meaning |
|---|---|
| `400` | No file provided |
| `413` | File exceeds 50 MB |
| `415` | Unsupported file type |

---

### `POST /api/knowledge/drag-drop`

Batch-index files by absolute path (no multipart). Responds with `202`; indexing runs in background.

**Request Body**

```json
{
  "files": [
    { "filePath": "/abs/path/doc.pdf", "filename": "doc.pdf", "fileSize": 12345 }
  ]
}
```

**Response** `202`: `{ accepted: KnowledgeDoc[], rejected: string[] }`

---

### `GET /api/knowledge/list`

List all indexed documents.

**Response**: `KnowledgeDoc[]`

---

### `GET /api/knowledge/search?q=<string>`

Search document metadata (filename / title).

**Response**: `KnowledgeDoc[]`

---

### `DELETE /api/knowledge/:id`

Delete a document and its vector chunks.

**Response**: `{ success: true }`

---

### `POST /api/knowledge/:id/reindex`

Re-index a document (e.g. after file changes). Responds `202`.

**Response**: `{ success: true }`

---

### `POST /api/knowledge/reindex-all`

Re-index all documents. Responds `202` (fire-and-forget).

**Response**: `{ success: true }`

---

## Search

### `GET /api/search?q=<string>&folder_id=<string>`

Full-text search across session titles and message content (FTS5, falls back to LIKE).

**Query Params**

| Param | Required | Description |
|---|---|---|
| `q` | Yes (min 2 chars) | Search query |
| `folder_id` | No | Scope search to a specific folder |

**Response**: `SearchResult[]`

```typescript
interface SearchResult {
  sessionId: string
  sessionTitle: string
  messageId: string | null
  messagePreview: string | null
  messageCreatedAt: number | null
  folderName: string | null
  matchType: 'title' | 'message'
}
```

---

## Drafts

### `GET /api/drafts/:sessionId`

Load the composer draft for a session.

**Response**: `{ content: string }`

---

### `PUT /api/drafts/:sessionId`

Save a draft.

**Request Body**: `{ content: string }`

**Response**: `{ ok: true }`

---

### `DELETE /api/drafts/:sessionId`

Delete a draft.

**Response**: `{ ok: true }`

---

## Tools

### `GET /api/tools`

List all registered tools (builtin + user-defined).

**Response**: `Tool[]`

---

### `GET /api/tools/available`

Alias for `GET /api/tools`.

**Response**: `Tool[]`

---

## Executions

### `GET /api/executions/:sessionId`

Get the tool execution log for a session.

**Response**: `ToolExecution[]`

---

### `POST /api/executions/:id/confirm`

Confirm a pending sensitive tool execution. Executes the tool and returns the result. Blocks until the tool finishes.

**Response**: `{ ok: true, result: string }`

---

### `POST /api/executions/abort/:sessionId`

Abort all running/pending executions for a session.

**Response**: `{ success: true, message: string }`

---

### `GET /api/executions/:sessionId/export`

Export the execution log as a Markdown file download.

**Response**: `text/markdown` attachment

---

## Sandbox

### `GET /api/sandbox/permissions`

Get current sandbox permission lists.

**Response**

```json
{
  "filePermissions": ["/path/to/allowed/dir"],
  "domainPermissions": ["example.com"],
  "appPermissions": ["com.example.app"]
}
```

---

### `PUT /api/sandbox/file-permissions`

Replace file permission list.

**Request Body**: `{ paths: string[] }`

**Response**: `{ filePermissions: string[] }`

---

### `PUT /api/sandbox/domain-permissions`

Replace domain permission list.

**Request Body**: `{ domains: string[] }`

**Response**: `{ domainPermissions: string[] }`

---

### `PUT /api/sandbox/app-permissions`

Replace application permission list.

**Request Body**: `{ apps: string[] }`

**Response**: `{ appPermissions: string[] }`

---

### `POST /api/sandbox/check-path`

Check whether a file path is accessible (sandbox + OS-level check).

**Request Body**: `{ path: string }`

**Response**: `{ allowed: boolean, reason?: string }`

---

## Memories

### `POST /api/memories`

Manually create a memory.

**Request Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `content` | `string` | Yes | Max 500 chars |
| `category` | `MemoryCategory` | No | Defaults to `fact` |

**Response** `201`: `Memory` — or `200 { skipped: true }` if duplicate content detected.

---

### `GET /api/memories`

List memories with optional filtering.

**Query Params**

| Param | Type | Description |
|---|---|---|
| `category` | `preference\|fact\|habit\|task_pattern` | Filter by category |
| `search` | `string` | Keyword filter on content |
| `limit` | `number` | Max results |
| `offset` | `number` | Pagination offset |

**Response**: `{ items: Memory[], total: number }`

---

### `GET /api/memories/stats`

Get memory statistics.

**Response**: `{ total: number, byCategory: Record<MemoryCategory, number>, maxItems: number }`

---

### `DELETE /api/memories/:id`

Delete a single memory.

**Response**: `{ success: true }`

---

### `POST /api/memories/purge`

Bulk-delete memories by age or category.

**Request Body** (all optional)

| Field | Type | Description |
|---|---|---|
| `before` | `number` | Delete memories with `created_at < before` (Unix ms) |
| `category` | `MemoryCategory` | Restrict purge to a category |

**Response**: `{ deleted: number }`

---

## Workflows

### `POST /api/workflows/plan`

Plan a workflow DAG from a natural-language goal. Streams SSE events.

**Request Body**: `{ goal: string, autoSave?: boolean }`

**SSE Events**

| Event | Payload |
|---|---|
| `planner_thinking` | `{ step: string, detail: string }` |
| `clarification_required` | `{ questions: string[] }` |
| `workflow_plan_done` | `{ dag: WorkflowGraph, name: string, savedId?: string }` |
| `error` | `{ message: string }` |

---

### `GET /api/workflows?limit=50&offset=0`

List workflows.

**Response**: `{ items: Workflow[] }`

---

### `POST /api/workflows`

Create (and optionally auto-run) a workflow.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `name` | `string` | Yes |
| `graphJson` | `string` | Yes (serialized `WorkflowGraph`) |
| `autoRun` | `boolean` | No |

**Response** `201`: `Workflow`

---

### `GET /api/workflows/:id`

Get a workflow with its execution logs.

**Response**: `Workflow & { logs: WorkflowLog[] }`

---

### `DELETE /api/workflows/:id`

Delete a workflow (cancels if running).

**Response**: `{ success: true }`

---

### `PATCH /api/workflows/:id/control`

Control workflow execution.

**Request Body**

| Field | Values | Notes |
|---|---|---|
| `action` | `run\|pause\|resume\|cancel\|skip\|retry` | |
| `nodeId` | `string` | Required for `skip` and `retry` |

**Response**: `{ success: true, action, workflowId }`

---

### `POST /api/workflows/cancel-all`

Cancel all running/paused workflows.

**Response**: `{ cancelled: number, ids: string[] }`

---

### `GET /api/workflows/:id/events`

SSE stream of real-time workflow state changes.

**SSE Events**

| Event | Payload |
|---|---|
| `workflow_state` | `{ workflowId, status }` |
| `node_started` | `{ workflowId, nodeId }` |
| `node_completed` | `{ workflowId, nodeId, output }` |
| `node_failed` | `{ workflowId, nodeId, error }` |

---

### `GET /api/workflows/notifications`

SSE stream for desktop push notifications (workflow completions, failures).

---

### `GET /api/workflows/templates/list`

List workflow templates.

**Response**: `{ items: WorkflowTemplate[] }`

---

### `POST /api/workflows/templates`

Create a workflow template.

**Request Body**: `{ name, description?, graphJson, folderId? }`

**Response** `201`: `WorkflowTemplate`

---

### `DELETE /api/workflows/templates/:id`

Delete a workflow template.

**Response**: `{ success: true }`

---

## Agents

### `GET /api/agents`

List all agents.

**Response**: `{ items: Agent[] }`

---

### `GET /api/agents/:id`

Get an agent by ID.

**Response**: `Agent`

---

### `POST /api/agents`

Create an agent.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `name` | `string` | Yes |
| `personaPrompt` | `string` | Yes |
| `tools` | `string[]` | No |

**Response** `201`: `Agent`

---

### `PATCH /api/agents/:id`

Update an agent (not allowed for builtin agents).

**Response**: `Agent`

---

### `DELETE /api/agents/:id`

Delete an agent (not allowed for builtin agents).

**Response**: `{ success: true }`

**Builtin Agents** (read-only): `Search Agent`, `File Agent`, `Browser Agent`, `Summary Agent`

---

## Triggers

### `GET /api/triggers`

List all triggers with live `isActive` status.

**Response**: `{ items: Trigger[] }`

---

### `GET /api/triggers/missed`

Get triggers that fired while the app was offline.

**Response**: `{ items: Trigger[] }`

---

### `GET /api/triggers/:id`

Get a single trigger.

**Response**: `Trigger & { isActive: boolean }`

---

### `POST /api/triggers`

Create a trigger.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `name` | `string` | Yes |
| `type` | `'cron' \| 'file_event'` | Yes |
| `config` | `object` | Yes |
| `workflowTemplateId` | `string` | No |
| `enabled` | `boolean` | No (default `true`) |

**Cron config**: `{ cron: "0 9 * * 1-5" }`
**File event config**: `{ watchPath: "/abs/path", events: ["add","change","unlink"] }`

**Response** `201`: `Trigger`

---

### `PATCH /api/triggers/:id`

Update a trigger. Restarts or stops it according to `enabled`.

**Response**: `Trigger`

---

### `DELETE /api/triggers/:id`

Stop and delete a trigger.

**Response**: `{ success: true }`

---

### `POST /api/triggers/:id/test`

Fire a trigger immediately (test run).

**Response**: `{ success: true, message: string }`

---

### `POST /api/triggers/parse-cron`

Convert natural-language schedule to a cron expression using the LLM.

**Request Body**: `{ input: string }`

**Response**: `{ cron: string, description: string }`

---

## MCP Servers

### `GET /api/mcp`

List all MCP server configurations.

**Response**: `{ items: McpServerItem[] }`

---

### `POST /api/mcp`

Create an MCP server configuration (disabled by default).

**Request Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | |
| `type` | `'stdio' \| 'http'` | No (default `'stdio'`) | |
| `command` | `string` | Required for `stdio` | |
| `args` | `string[]` | No | |
| `env` | `Record<string, string>` | No | |
| `url` | `string` | Required for `http` | |
| `headers` | `Record<string, string>` | No | |

**Response** `201`: `{ server: McpServerItem, scan: DangerousScanResult }`

---

### `POST /api/mcp/import`

Import an MCP server definition from a `.mcp` JSON file.

**Request Body**: `{ filePath: string }`

**Response** `201`: `{ server: McpServerItem, scan: DangerousScanResult }`

---

### `PATCH /api/mcp/:id`

Update an MCP server. Setting `enabled: true` starts it; `enabled: false` stops it.

**Response**: `McpServerItem` (with optional `scan` if command/url changed)

---

### `DELETE /api/mcp/:id`

Stop and delete an MCP server.

**Response**: `{ success: true }`

---

### `POST /api/mcp/:id/start`

Start an MCP server.

**Response**: `McpServerItem`

---

### `POST /api/mcp/:id/stop`

Stop an MCP server.

**Response**: `McpServerItem`

---

## Skills

### `GET /api/skills?q=<search>`

List all skills with optional keyword filter.

**Response**: `{ items: SkillItem[] }`

---

### `GET /api/skills/:id`

Get a skill by ID.

**Response**: `SkillItem`

---

### `POST /api/skills`

Create a skill.

**Request Body**

| Field | Type | Required |
|---|---|---|
| `name` | `string` | Yes |
| `description` | `string` | No |
| `triggerCommand` | `string` | No |
| `personaPrompt` | `string` | No |
| `tools` | `string[]` | No |
| `defaultParams` | `object` | No |
| `category` | `string` | No |
| `tags` | `string[]` | No |
| `exampleInputs` | `string[]` | No |

**Response** `201`: `SkillItem`

---

### `PATCH /api/skills/:id`

Update a skill.

**Response**: `SkillItem`

---

### `DELETE /api/skills/:id`

Delete a user skill (builtin skills cannot be deleted).

**Response**: `{ success: true }`

---

### `POST /api/skills/import`

Import a skill from a `.skill` JSON source string.

**Request Body**: `{ source: string }`

**Response** `201`: `SkillItem`

---

### `POST /api/skills/save-from-session`

Save a skill definition derived from a session.

**Request Body**: `{ sessionId: string, name: string, ... }`

**Response** `201`: `SkillItem`

---

### `POST /api/skills/:id/invoke`

Invoke a skill as an SSE stream (same events as `/api/chat/stream`).

**Request Body**: `{ params: string, sessionId: string, config: ChatConfig, messages?: ChatMessage[] }`

**SSE Events**: `chunk`, `tool_call`, `tool_result`, `confirmation_required`, `error`, `done`

---

### `POST /api/skills/:id/export`

Export a skill to a `.skill` file.

**Response**: `{ filePath: string }`

---

## Subscription

### `GET /api/subscription`

Get current subscription status.

**Response**: `{ level: 'free'|'pro', trialEnd: null, dailyCount: number, dailyLimit: number }`

---

### `POST /api/subscription/activate`

Activate a license key.

**Request Body**: `{ key: string }`

**Response**: `{ success: true }`

---

## Data Import / Export

### `GET /api/data/export`

Export all sessions and messages as JSON.

**Response**: `{ version: string, exportedAt: number, sessions: Session[], messages: Message[] }`

---

### `POST /api/data/import`

Import sessions and messages from a previously exported JSON payload.

**Request Body**: `{ sessions: Session[], messages: Message[] }`

**Response**: `{ ok: true }`

---

### `POST /api/data/export-markdown`

Write a Markdown export to a local file path.

**Request Body**: `{ filePath: string, content: string }`

**Response**: `{ ok: true }`

---

## System Prompt

### `GET /api/system-prompt/builtin`

Returns the built-in default system prompt string used as the fallback when no session/folder/global system prompt is configured.

**Response**: `{ prompt: string }`

---

## Error Codes

| HTTP Status | Meaning |
|---|---|
| `400` | Bad request — missing or invalid parameters |
| `401` | Invalid API key |
| `404` | Resource not found |
| `413` | Payload too large (file upload > 50 MB) |
| `415` | Unsupported media type (file extension) |
| `429` | Rate limit exceeded by upstream LLM provider |
| `500` | Internal server error |
