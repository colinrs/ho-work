# API Reference

All endpoints are served by the Node.js Express sidecar on `http://127.0.0.1:3001`.

**Base URL:** `http://127.0.0.1:3001/api`

---

## Table of Contents

- [Health](#health)
- [Sessions](#sessions)
- [Messages](#messages)
- [Chat (SSE)](#chat-sse)
- [Model Configs](#model-configs)
- [Settings](#settings)
- [Folders](#folders)
- [Drafts](#drafts)
- [Search](#search)
- [Knowledge / RAG](#knowledge--rag)
- [Tools](#tools)
- [Executions](#executions)
- [Sandbox](#sandbox)
- [Memories](#memories)
- [Workflows](#workflows)
- [Agents](#agents)
- [Triggers](#triggers)
- [MCP Servers](#mcp-servers)
- [Skills](#skills)
- [Subscription](#subscription)
- [Data](#data)
- [SSE Event Reference](#sse-event-reference)
- [Error Codes](#error-codes)

---

## Health

### `GET /health`

Returns server liveness.

**Response**
```json
{ "ok": true }
```

---

## Sessions

### `GET /api/sessions`

Returns all sessions ordered by `updated_at` descending.

**Response** — array of `Session`
```json
[
  {
    "id": "uuid",
    "title": "My Session",
    "configId": "uuid | null",
    "folderId": "uuid | null",
    "useRag": true,
    "systemPrompt": "string | null",
    "createdAt": 1700000000000,
    "updatedAt": 1700000000000
  }
]
```

---

### `POST /api/sessions`

Creates a new session.

**Request Body**
```json
{
  "title": "string",
  "configId": "uuid | null",
  "folderId": "uuid | null"
}
```

**Response** — `Session`

---

### `PATCH /api/sessions/:id`

Updates a session's metadata.

**Request Body** (all fields optional)
```json
{
  "title": "string",
  "configId": "uuid | null",
  "folderId": "uuid | null",
  "systemPrompt": "string | null",
  "useRag": true
}
```

**Response**
```json
{ "ok": true }
```

**Errors:** `404` session not found.

---

### `POST /api/sessions/:id/move`

Moves a session to a different folder.

**Request Body**
```json
{ "folderId": "uuid | null" }
```

**Response**
```json
{ "ok": true }
```

---

### `DELETE /api/sessions/:id`

Deletes a session and all its messages (CASCADE).

**Response**
```json
{ "ok": true }
```

---

## Messages

### `GET /api/messages/:sessionId`

Returns all messages for a session ordered by `created_at`.

**Response** — array of `Message`
```json
[
  {
    "id": "uuid",
    "sessionId": "uuid",
    "role": "user | assistant | system",
    "content": "string",
    "createdAt": 1700000000000,
    "isError": false,
    "attachments": [{ "name": "file.png", "type": "image" }]
  }
]
```

---

### `POST /api/messages`

Persists a message directly (used internally by the frontend after streaming completes).

**Request Body**
```json
{
  "sessionId": "uuid",
  "role": "user | assistant | system",
  "content": "string",
  "isError": false
}
```

**Response** — `Message`

---

## Chat (SSE)

### `POST /api/chat/stream`

Starts a streaming chat completion. Returns an SSE stream.

**Request Body**
```json
{
  "messages": [
    { "role": "user | assistant | system", "content": "string" }
  ],
  "config": {
    "apiKey": "string",
    "baseUrl": "string",
    "model": "string",
    "maxTokens": 2048,
    "temperature": 0.7
  },
  "sessionId": "uuid",
  "useRag": false,
  "useTools": true,
  "skillId": "uuid | null",
  "workDir": "/path/to/dir | null",
  "attachments": [
    { "name": "img.png", "type": "image", "content": "data:image/png;base64,..." }
  ]
}
```

**Notes:**
- `attachments[].type` is `"image"` or `"text"`. Image content is a base64 data URL. Text content is raw string.
- When `useTools = true` the backend runs the full tool-call loop (file system, web search, browser, MCP tools, matching Skills).
- When `skillId` is set, that Skill's `personaPrompt` takes the highest priority in the merged system prompt.
- `/remember <text>` and `/forget <text>` in the last user message are intercepted as memory slash commands and do not reach the LLM.

**SSE Response** — see [SSE Event Reference](#sse-event-reference).

---

## Model Configs

### `GET /api/configs`

Returns all model configurations. `apiKey` is masked (`***`).

**Response** — array of `ModelConfig`
```json
[
  {
    "id": "uuid",
    "name": "GPT-4o",
    "apiKey": "***",
    "baseUrl": "https://api.openai.com/v1",
    "model": "gpt-4o",
    "maxTokens": 4096,
    "temperature": 0.7,
    "isDefault": true,
    "createdAt": 1700000000000,
    "updatedAt": 1700000000000
  }
]
```

---

### `POST /api/configs`

Creates a model configuration. The API key is encrypted with AES-256-GCM before storage.

**Request Body**
```json
{
  "name": "string",
  "apiKey": "string",
  "baseUrl": "string",
  "model": "string",
  "maxTokens": 2048,
  "temperature": 0.7,
  "isDefault": false
}
```

**Response** — `ModelConfig`

---

### `POST /api/configs/test`

Tests connectivity to an LLM endpoint.

**Request Body**
```json
{
  "apiKey": "string",
  "baseUrl": "string",
  "model": "string"
}
```

**Response**
```json
{
  "success": true,
  "latency": 312,
  "error": null
}
```

---

### `PATCH /api/configs/:id`

Updates a model configuration (partial update supported).

**Request Body** — same fields as `POST /api/configs` (all optional)

**Response**
```json
{ "ok": true }
```

---

### `DELETE /api/configs/:id`

Deletes a model configuration.

**Response**
```json
{ "ok": true }
```

---

## Settings

### `GET /api/settings/batch?keys=<csv>`

Returns multiple settings by comma-separated key list.

**Example:** `GET /api/settings/batch?keys=memory_enabled,rag_enabled,minimize_to_tray`

**Response**
```json
{
  "memory_enabled": "true",
  "rag_enabled": "true",
  "minimize_to_tray": "false"
}
```

### `GET /api/settings/:key`

Returns a single setting value.

**Response**
```json
{ "key": "memory_enabled", "value": "true" }
```

### `PUT /api/settings/:key`

Sets a single setting.

**Request Body**
```json
{ "value": "false" }
```

**Response**
```json
{ "ok": true }
```

**Well-known Keys**

| Key | Type | Description |
|-----|------|-------------|
| `memory_enabled` | `"true" \| "false"` | Enable long-term memory extraction |
| `max_memory_items` | number string | Cap on stored memories |
| `memory_extract_every_n` | number string | Extract memories every N chat turns |
| `rag_enabled` | `"true" \| "false"` | Enable RAG on `/api/chat/stream` |
| `auto_execute_enabled` | `"true" \| "false"` | Auto-execute write/execute tools without confirmation |
| `search_provider` | `"tavily" \| "serpapi"` | Web search backend |
| `search_api_key` | string | API key for search provider |
| `minimize_to_tray` | `"true" \| "false"` | Hide to tray instead of closing |
| `subscription_level` | `"free" \| "pro"` | License tier |
| `file_permissions` | JSON array string | Allowed file paths for tool execution |
| `domain_permissions` | JSON array string | Allowed domains for web search |
| `notification_email` | string | Email for workflow notifications |
| `smtp_host` / `smtp_port` / `smtp_user` / `smtp_pass` | string | SMTP config |

---

## Folders

### `GET /api/folders`

Returns the full folder tree.

**Response** — array of `Folder`
```json
[
  {
    "id": "uuid",
    "name": "Work",
    "parentId": null,
    "icon": null,
    "defaultConfigId": "uuid | null",
    "defaultSystemPrompt": "string | null",
    "sortOrder": 0,
    "createdAt": 1700000000000,
    "updatedAt": 1700000000000
  }
]
```

---

### `POST /api/folders`

Creates a folder.

**Request Body**
```json
{
  "name": "string",
  "parentId": "uuid | null",
  "defaultConfigId": "uuid | null"
}
```

**Response** — `Folder`

---

### `PUT /api/folders/reorder`

Batch-updates sort order for multiple folders.

**Request Body**
```json
{
  "updates": [{ "id": "uuid", "sortOrder": 0 }]
}
```

**Response**
```json
{ "ok": true }
```

---

### `PATCH /api/folders/:id`

Renames a folder or sets its default system prompt.

**Request Body** (fields optional)
```json
{
  "name": "string",
  "defaultSystemPrompt": "string | null"
}
```

**Response**
```json
{ "ok": true }
```

---

### `PATCH /api/folders/:id/config`

Sets the default model config for a folder.

**Request Body**
```json
{ "configId": "uuid | null" }
```

**Response**
```json
{ "ok": true }
```

---

### `POST /api/folders/:id/apply-config`

Propagates a model config to all sessions inside a folder.

**Request Body**
```json
{ "configId": "uuid" }
```

**Response**
```json
{ "ok": true }
```

---

### `DELETE /api/folders/:id`

Deletes a folder.

**Query Params**

| Param | Values | Default | Description |
|-------|--------|---------|-------------|
| `deleteMode` | `cascade \| ungroup` | `ungroup` | `cascade` deletes child sessions; `ungroup` moves them to root |

**Response**
```json
{ "ok": true }
```

---

## Drafts

### `GET /api/drafts/:sessionId`

Returns the saved draft for a session.

**Response**
```json
{ "sessionId": "uuid", "content": "string", "updatedAt": 1700000000000 }
```

Returns `null` if no draft exists.

### `PUT /api/drafts/:sessionId`

Saves or updates a draft.

**Request Body**
```json
{ "content": "string" }
```

**Response** — `Draft`

### `DELETE /api/drafts/:sessionId`

Deletes a draft.

**Response**
```json
{ "ok": true }
```

---

## Search

### `GET /api/search?q=<query>`

Full-text search over messages and session titles. Uses FTS5 when available, falls back to `LIKE`.

**Query Params**

| Param | Description |
|-------|-------------|
| `q` | Search query string |

**Response** — array of `SearchResult`
```json
[
  {
    "sessionId": "uuid",
    "sessionTitle": "My Session",
    "messageId": "uuid | null",
    "messagePreview": "...matched text...",
    "messageCreatedAt": 1700000000000,
    "folderName": "string | null",
    "matchType": "title | message"
  }
]
```

---

## Knowledge / RAG

### `GET /api/knowledge/list`

Lists all indexed documents.

**Response** — array of `KnowledgeDoc`
```json
[
  {
    "id": "uuid",
    "filename": "doc.pdf",
    "filePath": "/absolute/path/doc.pdf",
    "fileSize": 102400,
    "mimeType": "application/pdf",
    "chunkCount": 24,
    "status": "indexed",
    "errorMessage": null,
    "embeddingModel": "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
    "createdAt": 1700000000000,
    "updatedAt": 1700000000000,
    "lastUsedAt": 1700000000000
  }
]
```

**Status values:** `pending | indexing | indexed | failed | deleted`

---

### `GET /api/knowledge/search?q=<query>`

Searches document metadata (filename).

**Response** — array of `KnowledgeDoc`

---

### `POST /api/knowledge/upload`

Uploads a file for indexing (multipart/form-data). Indexing runs in a background queue; responds `202` immediately.

**Supported formats:** `.pdf`, `.docx`, `.txt`, `.md`, `.csv`, `.xlsx`
**Max file size:** 50 MB

**Form field:** `file`

**Response `202`** — `KnowledgeDoc` with `status: "pending"`

**Errors:**
- `400` — no file
- `413` — file exceeds 50 MB
- `415` — unsupported file type

---

### `POST /api/knowledge/drag-drop`

Batch-indexes files by file path (no multipart, paths must be accessible to the server process).

**Request Body**
```json
{
  "files": [
    { "filePath": "/abs/path/doc.pdf", "filename": "doc.pdf", "fileSize": 102400 }
  ]
}
```

**Response `202`**
```json
{
  "accepted": [...],
  "rejected": [...]
}
```

---

### `DELETE /api/knowledge/:id`

Deletes a document and removes its vectors from LanceDB.

**Response**
```json
{ "success": true }
```

---

### `POST /api/knowledge/:id/reindex`

Triggers re-indexing for a single document.

**Response `202`**
```json
{ "success": true }
```

**Errors:** `404` if document file no longer exists.

---

### `POST /api/knowledge/reindex-all`

Re-indexes all documents (fire-and-forget).

**Response `202`**
```json
{ "success": true }
```

---

## Tools

### `GET /api/tools`

Lists all registered tools (builtin + custom).

**Response** — array of `Tool`
```json
[
  {
    "id": "uuid",
    "name": "read_file",
    "description": "Read a file from the filesystem",
    "schemaJson": "{ ... }",
    "isBuiltin": true,
    "sensitivity": "read",
    "createdAt": 1700000000000
  }
]
```

**Sensitivity levels:** `read` (auto-execute) | `write` (requires confirmation) | `execute` (requires confirmation)

### `GET /api/tools/available`

Alias for `GET /api/tools`.

---

## Executions

### `GET /api/executions/:sessionId`

Returns tool execution records for a session.

**Response** — array of `ToolExecution`
```json
[
  {
    "id": "uuid",
    "sessionId": "uuid",
    "toolName": "write_file",
    "parametersJson": "{ \"path\": \"...\", \"content\": \"...\" }",
    "resultStatus": "success",
    "errorMessage": null,
    "durationMs": 42,
    "createdAt": 1700000000000
  }
]
```

**Status values:** `pending | confirmed | running | success | failed | aborted`

---

## Sandbox

### `GET /api/sandbox/permissions`

Returns all sandbox permission lists.

**Response**
```json
{
  "filePermissions": ["/Users/alice/projects"],
  "domainPermissions": ["api.github.com"],
  "appPermissions": []
}
```

### `PUT /api/sandbox/file-permissions`

Replaces the file permission list (full replacement, not merge).

**Request Body**
```json
{ "paths": ["/Users/alice/projects", "/tmp"] }
```

**Response**
```json
{ "filePermissions": ["/Users/alice/projects", "/tmp"] }
```

### `PUT /api/sandbox/domain-permissions`

Replaces the domain permission list.

**Request Body**
```json
{ "domains": ["api.github.com"] }
```

**Response**
```json
{ "domainPermissions": ["api.github.com"] }
```

### `PUT /api/sandbox/app-permissions`

Replaces the application permission list.

**Request Body**
```json
{ "apps": ["com.example.app"] }
```

**Response**
```json
{ "appPermissions": ["com.example.app"] }
```

### `POST /api/sandbox/check-path`

Checks whether a file path is accessible (sandbox authorization + OS-level check).

**Request Body**
```json
{ "path": "/Users/alice/projects/report.md" }
```

**Response**
```json
{ "allowed": true }
```
or
```json
{ "allowed": false, "reason": "path not in allowed list" }
```

---

## Memories

### `GET /api/memories`

Lists long-term memories.

**Query Params**

| Param | Description |
|-------|-------------|
| `category` | Filter by `preference \| fact \| habit \| task_pattern` |
| `limit` | Max items (default 100) |
| `offset` | Pagination offset |
| `search` | Substring search in `content` |

**Response**
```json
{
  "items": [
    {
      "id": "uuid",
      "content": "User prefers dark mode",
      "category": "preference",
      "sourceSessionId": "uuid | null",
      "createdAt": 1700000000000,
      "lastAccessedAt": 1700000000000
    }
  ],
  "total": 42
}
```

---

### `GET /api/memories/stats`

Returns memory counts by category.

**Response**
```json
{
  "total": 42,
  "byCategory": {
    "preference": 10,
    "fact": 20,
    "habit": 8,
    "task_pattern": 4
  },
  "maxItems": 10000
}
```

---

### `DELETE /api/memories/:id`

Deletes a single memory.

**Response**
```json
{ "success": true }
```

---

### `POST /api/memories/purge`

Bulk-deletes memories by age or category.

**Request Body** (all optional)
```json
{
  "before": 1700000000000,
  "category": "fact"
}
```

**Response**
```json
{ "deleted": 12 }
```

---

## Workflows

### `GET /api/workflows`

Lists workflows.

**Query Params:** `limit` (default 50), `offset` (default 0)

**Response**
```json
{
  "items": [
    {
      "id": "uuid",
      "name": "Daily Report",
      "graphJson": "{ nodes: [...], edges: [...] }",
      "status": "idle",
      "checkpointJson": null,
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000
    }
  ]
}
```

**Status values:** `idle | running | paused | completed | failed | cancelled`

---

### `POST /api/workflows`

Creates (and optionally auto-runs) a workflow.

**Request Body**
```json
{
  "name": "string",
  "graphJson": "{ \"nodes\": [...], \"edges\": [...] }",
  "autoRun": false
}
```

`graphJson` must be a valid JSON string containing `nodes` (array) and `edges` (array).

**Response `201`** — `Workflow`

---

### `GET /api/workflows/:id`

Returns a workflow with its execution logs.

**Response** — `Workflow` with `logs: WorkflowLog[]`

---

### `DELETE /api/workflows/:id`

Deletes a workflow (cancels it first if running).

**Response**
```json
{ "success": true }
```

---

### `PATCH /api/workflows/:id/control`

Controls workflow execution.

**Request Body**
```json
{
  "action": "run | pause | resume | cancel | skip | retry",
  "nodeId": "uuid"
}
```

`nodeId` is required for `skip` and `retry` actions.

**Response**
```json
{ "success": true, "action": "pause", "workflowId": "uuid" }
```

---

### `POST /api/workflows/cancel-all`

Cancels all running/paused workflows (global emergency stop).

**Response**
```json
{ "cancelled": 2, "ids": ["uuid1", "uuid2"] }
```

---

### `GET /api/workflows/:id/events` (SSE)

Real-time event stream for a single workflow.

**SSE Events**

| Event | Payload |
|-------|---------|
| `workflow_state` | `{ workflowId, status }` |
| `node_started` | `{ workflowId, nodeId }` |
| `node_completed` | `{ workflowId, nodeId, output }` |
| `node_failed` | `{ workflowId, nodeId, error }` |
| `workflow_completed` | `{ workflowId }` |
| `workflow_failed` | `{ workflowId, error }` |

---

### `GET /api/workflows/notifications` (SSE)

Desktop push notification stream (workflow completion alerts).

---

### `GET /api/workflows/templates/list`

Lists all workflow templates.

**Response**
```json
{ "items": [...] }
```

### `POST /api/workflows/templates`

Creates a workflow template.

**Request Body**
```json
{
  "name": "string",
  "description": "string",
  "graphJson": "string",
  "folderId": "uuid | null"
}
```

**Response `201`** — template object

### `DELETE /api/workflows/templates/:id`

Deletes a template.

**Response**
```json
{ "success": true }
```

---

### `POST /api/workflows/plan` (SSE)

AI-powered workflow planning from a natural language goal.

**Request Body**
```json
{
  "goal": "Every morning, search for AI news and save a summary to ~/reports",
  "autoSave": true
}
```

**SSE Events**

| Event | Payload |
|-------|---------|
| `planner_thinking` | `{ step, detail }` |
| `clarification_required` | `{ questions: string[] }` |
| `workflow_plan_done` | `{ dag, name, savedId? }` |
| `error` | `{ message }` |
| `done` | `{}` |

---

## Agents

### `GET /api/agents`

Lists all agents (builtin + user-defined).

**Response** — array of `Agent`
```json
[
  {
    "id": "builtin_search",
    "name": "Search Agent",
    "personaPrompt": "string",
    "tools": ["search_web"],
    "isBuiltin": true,
    "createdAt": 1700000000000,
    "updatedAt": 1700000000000
  }
]
```

**Builtin agents:** `builtin_search`, `builtin_file`, `builtin_browser`, `builtin_summary`

### `POST /api/agents`

Creates a user-defined agent.

**Request Body**
```json
{
  "name": "string",
  "personaPrompt": "string",
  "tools": ["tool_name"]
}
```

**Response `201`** — `Agent`

### `PATCH /api/agents/:id`

Updates an agent (user-defined only).

### `DELETE /api/agents/:id`

Deletes an agent (user-defined only).

---

## Triggers

### `GET /api/triggers`

Lists all triggers with their active status.

**Response**
```json
{
  "items": [
    {
      "id": "uuid",
      "name": "Daily Report",
      "type": "cron",
      "config": { "expression": "0 8 * * *" },
      "workflowTemplateId": "uuid | null",
      "enabled": true,
      "isActive": true,
      "lastRunAt": 1700000000000,
      "nextRunAt": 1700086400000,
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000
    }
  ]
}
```

---

### `GET /api/triggers/missed`

Returns triggers that fired while the app was offline.

**Response**
```json
{ "items": [...] }
```

---

### `GET /api/triggers/:id`

Returns a single trigger.

---

### `POST /api/triggers`

Creates a trigger.

**Request Body**
```json
{
  "name": "string",
  "type": "cron | file_event",
  "config": {
    "expression": "0 8 * * *"
  },
  "workflowTemplateId": "uuid | null",
  "enabled": true
}
```

**Cron config:** `{ "expression": "<cron string>" }`
**File event config:** `{ "path": "/watch/path", "event": "add | change | unlink" }`

**Response `201`** — `Trigger`

---

### `PATCH /api/triggers/:id`

Updates a trigger. If `enabled` changes, the scheduler is restarted or stopped.

**Response** — updated `Trigger`

---

### `DELETE /api/triggers/:id`

Stops and deletes a trigger.

**Response**
```json
{ "success": true }
```

---

### `POST /api/triggers/:id/test`

Fires a trigger immediately (ignores schedule).

**Response**
```json
{ "success": true, "message": "触发器已立即执行" }
```

---

### `POST /api/triggers/parse-cron`

Converts natural language to a cron expression using the LLM.

**Request Body**
```json
{ "input": "every weekday at 9am" }
```

**Response**
```json
{ "expression": "0 9 * * 1-5", "description": "Every weekday at 09:00" }
```

---

## MCP Servers

### `GET /api/mcp`

Lists all MCP server configurations.

**Response**
```json
{
  "items": [
    {
      "id": "uuid",
      "name": "Filesystem MCP",
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem"],
      "env": {},
      "url": "",
      "headers": {},
      "enabled": true,
      "status": "running",
      "errorMsg": null,
      "discoveredTools": [
        { "name": "read_file", "description": "...", "inputSchema": {} }
      ],
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000
    }
  ]
}
```

**Status values:** `stopped | starting | running | error`
**Types:** `stdio` (child process) | `http` (SSE transport)

---

### `POST /api/mcp`

Registers a new MCP server. Created in `stopped`/`disabled` state.

**Request Body**
```json
{
  "name": "string",
  "type": "stdio | http",
  "command": "npx",
  "args": ["-y", "@modelcontextprotocol/server-filesystem"],
  "env": {},
  "url": "",
  "headers": {}
}
```

For `stdio` type, `command` is required. For `http` type, `url` is required.

**Response `201`**
```json
{
  "server": { ... },
  "scan": { "dangerous": false, "warnings": [] }
}
```

---

### `POST /api/mcp/import`

Imports an MCP server from a `.mcp` JSON file on disk.

**Request Body**
```json
{ "filePath": "/abs/path/server.mcp" }
```

**Response `201`** — same as `POST /api/mcp`

---

### `PATCH /api/mcp/:id`

Updates an MCP server configuration. If `enabled` changes, the server process is started or stopped automatically.

**Request Body** (all optional)
```json
{
  "name": "string",
  "type": "stdio | http",
  "command": "string",
  "args": [],
  "env": {},
  "url": "string",
  "headers": {},
  "enabled": true
}
```

**Response** — updated server object (with `scan` if `command` or `url` changed)

---

### `DELETE /api/mcp/:id`

Stops and deletes an MCP server.

**Response**
```json
{ "success": true }
```

---

### `POST /api/mcp/:id/start`

Starts an MCP server process.

**Response** — updated server object

### `POST /api/mcp/:id/stop`

Stops an MCP server process.

**Response** — updated server object

---

## Skills

### `GET /api/skills?q=<query>`

Lists all skills. Optional `q` param filters by name/description/tags.

**Response**
```json
{
  "items": [
    {
      "id": "uuid",
      "name": "File Organizer",
      "description": "Organizes files by type",
      "triggerCommand": "整理文件",
      "personaPrompt": "You are a file organization expert...",
      "tools": ["read_file", "move_file", "list_dir"],
      "defaultParams": {},
      "source": "builtin",
      "filePath": null,
      "category": "file",
      "tags": ["file", "organize"],
      "exampleInputs": ["Organize ~/Downloads"],
      "createdAt": 1700000000000,
      "updatedAt": 1700000000000
    }
  ]
}
```

**Source values:** `user | imported | builtin`

---

### `GET /api/skills/:id`

Returns a single skill.

---

### `POST /api/skills`

Creates a user-defined skill.

**Request Body**
```json
{
  "name": "string",
  "description": "string | null",
  "triggerCommand": "string | null",
  "personaPrompt": "string | null",
  "tools": ["tool_name"],
  "defaultParams": {},
  "category": "string | null",
  "tags": ["string"],
  "exampleInputs": ["string"]
}
```

**Response `201`** — `SkillItem`

---

### `PATCH /api/skills/:id`

Updates a skill (user-defined only).

**Request Body** — same fields as POST (all optional)

**Response** — updated `SkillItem`

---

### `DELETE /api/skills/:id`

Deletes a user-defined skill. Returns `404` if builtin.

**Response**
```json
{ "success": true }
```

---

### `POST /api/skills/:id/invoke` (SSE)

Invokes a skill and streams the response.

**Request Body**
```json
{
  "params": "string",
  "sessionId": "uuid",
  "config": { "apiKey": "...", "baseUrl": "...", "model": "...", "maxTokens": 2048, "temperature": 0.7 },
  "messages": []
}
```

**SSE Response** — same event types as `/api/chat/stream` (`chunk`, `tool_call`, `tool_result`, `confirmation_required`, `done`, `error`).

---

### `POST /api/skills/import`

Imports a skill from a skill definition source (URL or file path).

**Request Body**
```json
{ "source": "string" }
```

**Response `201`** — `SkillItem`

---

### `POST /api/skills/save-from-session`

Creates a skill from the current session context.

**Request Body**
```json
{
  "sessionId": "uuid",
  "name": "string",
  "description": "string",
  "triggerCommand": "string",
  "personaPrompt": "string",
  "tools": []
}
```

**Response `201`** — `SkillItem`

---

### `POST /api/skills/:id/export`

Exports a skill to a `.skill` file on disk.

**Response**
```json
{ "filePath": "/abs/path/skill-name.skill" }
```

---

## Subscription

### `GET /api/subscription`

Returns the current subscription tier and usage.

**Response**
```json
{
  "level": "free | pro",
  "trialEnd": null,
  "dailyCount": 12,
  "dailyLimit": 50
}
```

---

## Data

### `GET /api/data/export`

Exports all sessions and messages as a JSON archive.

**Response**
```json
{
  "version": "1.0",
  "exportedAt": 1700000000000,
  "sessions": [...],
  "messages": [...]
}
```

### `POST /api/data/import`

Imports sessions and messages from an export archive.

**Request Body** — same shape as export response

**Response**
```json
{ "imported": { "sessions": 5, "messages": 120 } }
```

---

## SSE Event Reference

All SSE endpoints write events in the format:

```
event: <type>\ndata: <json>\n\n
```

### `/api/chat/stream` Events

| Event | Payload | Description |
|-------|---------|-------------|
| `memory_used` | `{ memories: [{ id, content, category }] }` | Emitted before streaming if relevant memories were injected |
| `chunk` | `{ chunk: "string" }` | Text delta from the LLM |
| `tool_call` | `{ toolName, params, executionId }` | LLM requested a tool call |
| `tool_result` | `{ executionId, toolName, result, status }` | Tool finished executing |
| `confirmation_required` | `{ executionId, toolName, params, previewMarkdown }` | `write`/`execute` tool awaiting user confirmation |
| `rag_timeout` | `{}` | RAG retrieval exceeded 1.5 s timeout |
| `done` | `{ citations: Citation[] }` | Stream completed; includes RAG source citations |
| `error` | `{ error: "string" }` | Non-abort error from the LLM or tool loop |

### `Citation` shape

```json
{
  "filename": "doc.pdf",
  "chunkText": "...relevant excerpt...",
  "page": 3,
  "chunkIndex": 12
}
```

---

## Error Codes

| HTTP Status | Meaning |
|-------------|---------|
| `400` | Bad request — missing or invalid parameters |
| `401` | Invalid API key (`e.status === 401` from the LLM provider) |
| `404` | Resource not found |
| `413` | File too large (knowledge upload > 50 MB) |
| `415` | Unsupported file type |
| `429` | Rate limit exceeded by the LLM provider |
| `500` | Internal server error |

Error responses always include a JSON body:
```json
{ "error": "human-readable message" }
```
