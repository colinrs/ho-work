# Developer Guide

## Project Layout

```
ho-work/
  src/                       React 19 frontend (Vite)
    components/              UI components
    stores/                  Zustand state stores
    hooks/                   Custom React hooks
    utils/                   Utility functions
    types.ts                 All shared TypeScript types
    config.ts                API base URL constant
  server/
    src/
      domain/                DDD domain modules
      shared/                DB connection, crypto, LLM, embeddings
      index.ts               Express app entry point
      __tests__/             Property-based tests (fast-check)
  src-tauri/                 Tauri v2 Rust shell
  docs/                      This documentation
  Makefile                   Developer commands
```

---

## Development Setup

```bash
# 1. Install all dependencies
make install       # runs npm install at root and server/

# 2. Run in development mode
make dev           # Tauri + Vite + Express (concurrently)
make dev-server    # Express only (no Tauri window)

# 3. Run backend tests
cd server && npm test

# 4. Build installer
make build

# 5. Clean
make clean
```

---

## Adding a New Feature (Typical Flow)

1. **Types** — add/update interfaces in `src/types.ts`
2. **Domain** — create `server/src/domain/<name>/`:
   - `<name>.entity.ts` — TypeScript types
   - `<name>.repository.ts` — SQLite queries
   - `<name>.service.ts` — business logic
   - `<name>.router.ts` — Express routes
3. **Register router** — import and mount in `server/src/index.ts`
4. **Store** — add a Zustand store in `src/stores/<name>Store.ts`
5. **UI** — build components in `src/components/`

---

## Database Conventions

- Driver: `better-sqlite3` (synchronous API — no async/await in repository layer)
- ORM: none; use prepared statements directly
- Schema changes: add a new migration to the `MIGRATIONS` array in `server/src/shared/db.ts`
- Migration tracking: `schema_migrations` table (version + applied_at)
- Foreign keys are enforced (`PRAGMA foreign_keys = ON`)
- WAL mode is enabled for better concurrent read performance

### Writing a Migration

```typescript
{
  version: 23,   // next sequential version number
  run: (db) => db.exec(`
    ALTER TABLE sessions ADD COLUMN new_column TEXT;
  `),
},
```

Rules:
- `CREATE TABLE` / `CREATE INDEX` → use `IF NOT EXISTS`
- `ALTER TABLE ADD COLUMN` → do **not** use `IF NOT EXISTS` (SQLite unsupported); idempotency is guaranteed by the migration tracking table
- Wrap multi-statement migrations in a transaction if they must be atomic

---

## Encryption

API keys are encrypted before being written to `model_configs.api_key`:

```typescript
import { encrypt, decrypt } from '../shared/crypto.js'

// Store
const encrypted = encrypt(plainApiKey)

// Retrieve
const plain = decrypt(encryptedApiKey)
```

Algorithm: AES-256-GCM. The key is read from `process.env.ENCRYPTION_KEY` (must be 32 bytes hex). A hardcoded fallback is used for development — **always set `ENCRYPTION_KEY` before distribution**.

---

## LLM Integration

All LLM calls go through `server/src/shared/llm.ts` which returns a `ChatOpenAI` instance configured with `configuration.baseURL`. This makes the backend compatible with any OpenAI-compatible provider (OpenAI, Anthropic via proxy, local Ollama, etc.).

```typescript
// In a service
import { createLLM } from '../../shared/llm.js'

const llm = createLLM({ apiKey, baseUrl, model, maxTokens, temperature })
```

---

## SSE Patterns

All streaming routes follow the same pattern:

```typescript
router.post('/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = (event: string, data: unknown) =>
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)

  const controller = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) controller.abort()
  })

  // ... call service with controller.signal ...

  res.end()
})
```

The `res.on('close')` handler **must** abort the LangChain stream to prevent resource leaks when the client disconnects.

---

## Tool Sensitivity Levels

| Level | Auto-execute | Requires Confirmation |
|---|---|---|
| `read` | Yes | No |
| `write` | No | Yes |
| `execute` | No | Yes |

The execution confirmation flow:

1. LLM emits a `tool_call` with `write` or `execute` sensitivity
2. Backend emits `confirmation_required` SSE event with `executionId` + preview markdown; stream pauses
3. Frontend shows confirmation dialog
4. User approves → `POST /api/executions/:id/confirm`
5. Backend runs the tool and returns the result
6. Frontend calls `resumeAfterToolResult()` to continue the agent loop

---

## RAG Pipeline

```
1. Document upload (POST /api/knowledge/upload or drag-drop)
       │
       ▼
2. Text extraction (pdf-parse / mammoth / xlsx / plain text)
       │
       ▼
3. Chunking (fixed-size with overlap)
       │
       ▼
4. Embedding (HuggingFace Xenova/paraphrase-multilingual-MiniLM-L12-v2, ONNX)
       │    Model downloaded to DATA_DIR/models/ on first use
       ▼
5. Vector insert into LanceDB (knowledge.lance/)
       │
       ▼
6. At chat time: retrieve top-k chunks → inject as system context
                 return chunk metadata as citations
```

Documents are processed via a `p-queue` with concurrency 1 to avoid OOM on large files.

---

## Memory Pipeline

After every chat turn (triggered via `setImmediate` to avoid blocking the response):

```
memoryPipeline.maybeExtract(sessionId, everyN)
    │
    ├── Count messages in session
    ├── If count % everyN == 0:
    │       └── Call LLM to extract key facts/preferences from recent messages
    │               └── Store each as a Memory record (category auto-detected)
    └── Apply LRU eviction if memories > max_memory_items
```

On the next chat turn, up to 5 relevant memories are retrieved by semantic similarity and injected into the system prompt.

---

## MCP Server Integration

MCP (Model Context Protocol) servers expose additional tools to the agent:

```
1. Register server (POST /api/mcp or import from .mcp file)
2. Enable server (PATCH /api/mcp/:id { enabled: true })
       │
       ├── stdio: spawn subprocess, read tool list via MCP protocol
       └── http:  connect to SSE endpoint, read tool list
3. Discovered tools become available in all chat/skill invocations
4. On SIGINT/SIGTERM: mcpService.stopAll() gracefully terminates subprocesses
```

---

## Frontend State Patterns

### No Barrel Files

Components are imported by direct path:

```typescript
// Correct
import { ChatWindow } from '../Chat/ChatWindow'

// Wrong — no index re-exports
import { ChatWindow } from '../Chat'
```

### Zustand Store Shape

```typescript
interface MyStore {
  // state
  items: Item[]
  isLoading: boolean

  // actions
  loadItems: () => Promise<void>
  createItem: (name: string) => Promise<void>
}

export const useMyStore = create<MyStore>((set, get) => ({
  items: [],
  isLoading: false,

  loadItems: async () => {
    const items = await fetch(`${API_BASE}/items`).then(r => r.json())
    set({ items })
  },

  createItem: async (name) => {
    const item = await fetch(`${API_BASE}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }).then(r => r.json())
    set(s => ({ items: [...s.items, item] }))
  },
}))
```

### SSE Parsing

The `parseSSEStream` utility in `src/utils/streamParser.ts` handles the SSE protocol. Use it for any new streaming endpoint:

```typescript
import { parseSSEStream } from '../utils/streamParser'

await parseSSEStream(response, {
  onChunk: (chunk) => { /* ... */ },
  onDone: (citations) => { /* ... */ },
  onError: (error) => { /* ... */ },
})
```

---

## Testing

Backend tests use `fast-check` (property-based testing):

```bash
cd server && npm test
```

Test files live in `server/src/__tests__/`. Each file covers a domain:

| File | Domain |
|---|---|
| `session.property.test.ts` | Session CRUD properties |
| `draft.property.test.ts` | Draft persistence |
| `folder.property.test.ts` | Folder hierarchy |
| `skill.property.test.ts` | Skill marketplace |
| `memory-pipeline.property.test.ts` | Memory extraction |
| `workflow.property.test.ts` | Workflow engine |
| `execution.property.test.ts` | Tool execution lifecycle |

---

## Common Pitfalls

| Pitfall | Fix |
|---|---|
| `ALTER TABLE ADD COLUMN IF NOT EXISTS` fails on SQLite | Use migration tracking instead — don't add `IF NOT EXISTS` |
| Multiple system messages rejected by some providers | Always merge all system prompt parts into a single system message |
| Non-absolute workDir accepted | `path.isAbsolute()` check is enforced in `buildEnrichedMessages`; invalid paths are silently ignored |
| SSE stream not closed after client disconnect | Always wire `res.on('close', () => controller.abort())` |
| API key stored in plain text | Always use `encrypt()`/`decrypt()` from `shared/crypto.ts` |
| MCP subprocess not cleaned up | Register shutdown in `mcpService.stopAll()` and hook into `SIGINT`/`SIGTERM` |
