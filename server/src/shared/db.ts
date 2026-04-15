import Database from 'better-sqlite3'
import path from 'path'
import os from 'os'
import fs from 'fs'

const DATA_DIR = process.env.DATA_DIR ?? path.join(os.homedir(), '.ai-agent')
fs.mkdirSync(DATA_DIR, { recursive: true })

const DB_PATH = path.join(DATA_DIR, 'agent.db')
export const db = new Database(DB_PATH)

db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

// ── Migration framework ──────────────────────────────────────────────────────
//
// Each migration runs exactly once, tracked in schema_migrations.
// CREATE TABLE / CREATE INDEX statements use IF NOT EXISTS for idempotency.
// ALTER TABLE ADD COLUMN does NOT use IF NOT EXISTS (unsupported by SQLite);
// idempotency is guaranteed by the migration tracking table instead.

type MigrationFn = (db: Database.Database) => void

const MIGRATIONS: Array<{ version: number; run: MigrationFn }> = [
  {
    // Initial schema
    version: 1,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        config_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        is_error INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS model_configs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        api_key TEXT NOT NULL,
        base_url TEXT NOT NULL,
        model TEXT NOT NULL,
        max_tokens INTEGER NOT NULL DEFAULT 2048,
        temperature REAL NOT NULL DEFAULT 0.7,
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS knowledge_docs (
        id              TEXT PRIMARY KEY,
        filename        TEXT NOT NULL,
        file_path       TEXT NOT NULL,
        file_size       INTEGER NOT NULL,
        chunk_count     INTEGER NOT NULL DEFAULT 0,
        status          TEXT NOT NULL DEFAULT 'pending',
        embedding_model TEXT NOT NULL,
        error_message   TEXT,
        last_used_at    INTEGER,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL
      );
    `),
  },
  {
    version: 2,
    run: (db) => db.exec(`ALTER TABLE sessions ADD COLUMN use_rag INTEGER NOT NULL DEFAULT 1`),
  },
  {
    version: 3,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS folders (
        id                TEXT PRIMARY KEY,
        name              TEXT NOT NULL,
        parent_id         TEXT REFERENCES folders(id) ON DELETE CASCADE,
        icon              TEXT,
        default_config_id TEXT REFERENCES model_configs(id) ON DELETE SET NULL,
        sort_order        INTEGER,
        created_at        INTEGER NOT NULL,
        updated_at        INTEGER NOT NULL
      )
    `),
  },
  {
    version: 4,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS drafts (
        session_id  TEXT PRIMARY KEY,
        content     TEXT NOT NULL,
        updated_at  INTEGER NOT NULL
      )
    `),
  },
  {
    version: 5,
    run: (db) => db.exec(`ALTER TABLE sessions ADD COLUMN folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL`),
  },
  {
    version: 6,
    run: (db) => db.exec(`ALTER TABLE sessions ADD COLUMN system_prompt TEXT`),
  },
  {
    version: 7,
    run: (db) => db.exec(`ALTER TABLE folders ADD COLUMN default_system_prompt TEXT`),
  },
  {
    version: 8,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS tools (
        id          TEXT PRIMARY KEY,
        name        TEXT UNIQUE NOT NULL,
        description TEXT NOT NULL,
        schema_json TEXT NOT NULL,
        is_builtin  INTEGER NOT NULL DEFAULT 1,
        sensitivity TEXT NOT NULL CHECK(sensitivity IN ('read', 'write', 'execute')),
        created_at  INTEGER NOT NULL
      )
    `),
  },
  {
    version: 9,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS tool_executions (
        id              TEXT PRIMARY KEY,
        session_id      TEXT NOT NULL,
        tool_name       TEXT NOT NULL,
        parameters_json TEXT,
        result_status   TEXT NOT NULL DEFAULT 'pending',
        error_message   TEXT,
        duration_ms     INTEGER,
        created_at      INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_tool_executions_session ON tool_executions(session_id);
    `),
  },
  {
    // V2.0 default app_settings
    version: 10,
    run: (db) => {
      const insert = db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)')
      for (const [key, value] of [
        ['subscription_level', 'free'],
        ['file_permissions', '[]'],
        ['domain_permissions', '[]'],
        ['app_permissions', '[]'],
        ['search_provider', 'tavily'],
        ['search_api_key', ''],
        ['auto_execute_enabled', 'false'],
        ['daily_executions_reset_date', ''],
        ['daily_execution_count', '0'],
      ] as Array<[string, string]>) {
        insert.run(key, value)
      }
    },
  },
  {
    version: 11,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS workflows (
        id              TEXT PRIMARY KEY,
        name            TEXT NOT NULL,
        graph_json      TEXT NOT NULL,
        status          TEXT NOT NULL DEFAULT 'idle'
          CHECK(status IN ('idle','running','paused','completed','failed','cancelled')),
        checkpoint_json TEXT,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_workflows_status ON workflows(status);
    `),
  },
  {
    version: 12,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS workflow_templates (
        id          TEXT PRIMARY KEY,
        name        TEXT NOT NULL,
        description TEXT,
        graph_json  TEXT NOT NULL,
        folder_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      )
    `),
  },
  {
    version: 13,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS workflow_logs (
        id            TEXT PRIMARY KEY,
        workflow_id   TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
        node_id       TEXT NOT NULL,
        status        TEXT NOT NULL CHECK(status IN ('running','completed','failed','skipped')),
        input_json    TEXT,
        output_json   TEXT,
        error_message TEXT,
        started_at    INTEGER NOT NULL,
        completed_at  INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_workflow_logs_workflow ON workflow_logs(workflow_id);
    `),
  },
  {
    version: 14,
    run: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS agents (
          id             TEXT PRIMARY KEY,
          name           TEXT NOT NULL,
          persona_prompt TEXT NOT NULL,
          tools          TEXT NOT NULL DEFAULT '[]',
          is_builtin     INTEGER NOT NULL DEFAULT 0,
          created_at     INTEGER NOT NULL,
          updated_at     INTEGER NOT NULL
        )
      `)
      const now = Date.now()
      const insert = db.prepare(`
        INSERT OR IGNORE INTO agents (id, name, persona_prompt, tools, is_builtin, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)
      `)
      insert.run('builtin_search', 'Search Agent',
        '你是一个专业的网络搜索专家。你的职责是根据任务要求执行精准的网络搜索，提取关键信息并返回结构化结果。',
        JSON.stringify(['search_web']), now, now)
      insert.run('builtin_file', 'File Agent',
        '你是一个专业的文件处理专家。你的职责是读取、写入、整理文件系统中的文件，并返回操作结果。',
        JSON.stringify(['read_file', 'write_file', 'list_dir', 'move_file', 'delete_file', 'create_dir', 'copy_file']), now, now)
      insert.run('builtin_browser', 'Browser Agent',
        '你是一个专业的网页操作专家。你的职责是使用浏览器自动化工具打开网页、提取内容、填写表单，完成网页交互任务。',
        JSON.stringify(['open_url', 'navigate_to', 'click_selector', 'type_text', 'extract_text', 'submit_form', 'get_current_url']), now, now)
      insert.run('builtin_summary', 'Summary Agent',
        '你是一个专业的内容总结专家。你的职责是对给定的文本、数据或任务结果进行提炼，生成清晰简洁的摘要和洞察。',
        JSON.stringify([]), now, now)
    },
  },
  {
    version: 15,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS memories (
        id                TEXT PRIMARY KEY,
        content           TEXT NOT NULL,
        category          TEXT NOT NULL DEFAULT 'fact'
          CHECK(category IN ('preference','fact','habit','task_pattern')),
        source_session_id TEXT,
        created_at        INTEGER NOT NULL,
        last_accessed_at  INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
      CREATE INDEX IF NOT EXISTS idx_memories_last_accessed ON memories(last_accessed_at);
    `),
  },
  {
    version: 16,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS triggers (
        id                   TEXT PRIMARY KEY,
        name                 TEXT NOT NULL,
        type                 TEXT NOT NULL CHECK(type IN ('cron','file_event')),
        config               TEXT NOT NULL DEFAULT '{}',
        workflow_template_id TEXT REFERENCES workflow_templates(id) ON DELETE SET NULL,
        enabled              INTEGER NOT NULL DEFAULT 1,
        last_run_at          INTEGER,
        next_run_at          INTEGER,
        created_at           INTEGER NOT NULL,
        updated_at           INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_triggers_enabled ON triggers(enabled);
    `),
  },
  {
    // V3.0 default app_settings
    version: 17,
    run: (db) => {
      const insert = db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)')
      for (const [key, value] of [
        ['memory_enabled', 'true'],
        ['max_memory_items', '10000'],
        ['minimize_to_tray', 'true'],
        ['notification_email', ''],
        ['smtp_host', ''],
        ['smtp_port', '587'],
        ['smtp_user', ''],
        ['smtp_pass', ''],
      ] as Array<[string, string]>) {
        insert.run(key, value)
      }
    },
  },
  {
    version: 18,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_servers (
        id               TEXT PRIMARY KEY,
        name             TEXT NOT NULL,
        command          TEXT NOT NULL,
        args             TEXT NOT NULL DEFAULT '[]',
        env              TEXT NOT NULL DEFAULT '{}',
        enabled          INTEGER NOT NULL DEFAULT 0,
        status           TEXT NOT NULL DEFAULT 'stopped'
                         CHECK(status IN ('stopped','starting','running','error')),
        error_msg        TEXT,
        discovered_tools TEXT NOT NULL DEFAULT '[]',
        created_at       INTEGER NOT NULL,
        updated_at       INTEGER NOT NULL
      )
    `),
  },
  {
    version: 19,
    run: (db) => db.exec(`
      CREATE TABLE IF NOT EXISTS skills (
        id              TEXT PRIMARY KEY,
        name            TEXT NOT NULL,
        description     TEXT,
        trigger_command TEXT,
        persona_prompt  TEXT,
        tools           TEXT NOT NULL DEFAULT '[]',
        default_params  TEXT NOT NULL DEFAULT '{}',
        source          TEXT NOT NULL DEFAULT 'user'
                        CHECK(source IN ('user','imported','builtin')),
        file_path       TEXT,
        created_at      INTEGER NOT NULL,
        updated_at      INTEGER NOT NULL
      )
    `),
  },
  {
    // FTS5 full-text search index for messages (best-effort: skipped if FTS5 unavailable)
    version: 20,
    run: (db) => {
      try {
        db.exec(`
          CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts
            USING fts5(content, content='messages', content_rowid='id');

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
        `)
        db.exec("INSERT INTO messages_fts(rowid, content) SELECT rowid, content FROM messages")
      } catch (e) {
        console.warn('[db] FTS5 not available, search will use LIKE fallback:', e)
      }
    },
  },
  {
    // V4.1: skill marketplace metadata columns
    version: 21,
    run: (db) => {
      db.exec(`
        ALTER TABLE skills ADD COLUMN category TEXT;
        ALTER TABLE skills ADD COLUMN tags TEXT;
        ALTER TABLE skills ADD COLUMN example_inputs TEXT;
      `)
      for (const seed of [
        { triggerCommand: '整理文件', category: 'file',   tags: ['整理','文件','自动化','目录'],   exampleInputs: ['整理 ~/Downloads 目录','把桌面文件按类型分类'] },
        { triggerCommand: '搜索总结', category: 'web',    tags: ['搜索','总结','信息','网页'],      exampleInputs: ['搜索最新 AI 进展并总结'] },
        { triggerCommand: '旅行规划', category: 'travel', tags: ['旅行','规划','景点','行程'],      exampleInputs: ['规划三天北京旅行'] },
      ]) {
        db.prepare(
          `UPDATE skills SET category = ?, tags = ?, example_inputs = ?
           WHERE trigger_command = ? AND source = 'builtin' AND (category IS NULL OR category = '')`,
        ).run(seed.category, JSON.stringify(seed.tags), JSON.stringify(seed.exampleInputs), seed.triggerCommand)
      }
    },
  },
  {
    // V4.2: MCP server SSE/HTTP transport columns
    version: 22,
    run: (db) => db.exec(`
      ALTER TABLE mcp_servers ADD COLUMN type TEXT NOT NULL DEFAULT 'stdio';
      ALTER TABLE mcp_servers ADD COLUMN url TEXT NOT NULL DEFAULT '';
      ALTER TABLE mcp_servers ADD COLUMN headers TEXT NOT NULL DEFAULT '{}';
    `),
  },
  {
    // User feedback: rating column on messages (NULL = no feedback, 1 = thumbs up, -1 = thumbs down)
    version: 23,
    run: (db) => db.exec(`ALTER TABLE messages ADD COLUMN rating INTEGER`),
  },
  {
    // C3: track whether a memory has been successfully indexed in the vector store.
    // 'pending' means the SQLite record exists but the vector was never written (transient failure).
    // Startup re-sync re-indexes all pending records.
    version: 24,
    run: (db) => db.exec(`ALTER TABLE memories ADD COLUMN vector_status TEXT NOT NULL DEFAULT 'ok'`),
  },
]

// ── Boot-time migration runner ───────────────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
  )
`)

const appliedVersions = new Set<number>(
  (db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>).map(r => r.version)
)

// On first framework boot against a pre-framework database: schema_migrations is empty
// but sessions table already exists (the old guard-based migrations already ran).
// Fast-forward all migrations as applied so we don't redundantly re-run them.
const isPreFrameworkDb =
  appliedVersions.size === 0 &&
  !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sessions'").get()

if (isPreFrameworkDb) {
  const insert = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
  const now = Date.now()
  db.transaction(() => { for (const m of MIGRATIONS) insert.run(m.version, now) })()
  console.log(`[db] existing database detected — fast-forwarded ${MIGRATIONS.length} migrations`)
} else {
  const pending = MIGRATIONS.filter(m => !appliedVersions.has(m.version))
  if (pending.length > 0) {
    const insertRecord = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)')
    for (const m of pending) {
      db.transaction(() => {
        m.run(db)
        insertRecord.run(m.version, Date.now())
      })()
      console.log(`[db] applied migration v${m.version}`)
    }
  }
}
