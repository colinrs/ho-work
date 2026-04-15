# AGENTS.md

本文件为 AI 编码助手（Copilot、Kiro、Cursor 等）提供项目上下文，帮助快速理解代码库结构和开发约定。

## 项目概览

Desktop AI Agent 是一个 Tauri v2 桌面应用，前端为 React 19 + TypeScript，后端为随应用启动的 Node.js Express sidecar，数据持久化使用本地 SQLite。

## 仓库结构

```
├── src/                        # React 前端（Vite + TypeScript）
│   ├── components/
│   │   ├── Chat/               # ChatWindow、MessageList、MessageItem、InputArea、StreamingMessage
│   │   ├── Sidebar/            # Sidebar、SessionItem
│   │   └── Config/             # ConfigModal（模型配置 CRUD）
│   ├── stores/                 # Zustand stores
│   │   ├── sessionStore.ts     # 会话 & 消息 & 流式状态
│   │   ├── configStore.ts      # 模型配置
│   │   └── uiStore.ts          # 主题 & Modal 开关
│   ├── utils/
│   │   ├── titleGenerator.ts   # 首条消息自动生成标题
│   │   └── messageValidator.ts # 消息内容校验
│   └── types.ts                # 全局类型：Session / Message / ModelConfig / ExportData
│
├── server/                     # Node.js Express sidecar（DDD 分层）
│   └── src/
│       ├── shared/
│       │   ├── db.ts           # SQLite 初始化（better-sqlite3）
│       │   └── crypto.ts       # AES-256-GCM 加解密（用于 API Key）
│       ├── domain/
│       │   ├── session/        # 会话领域
│       │   │   ├── session.entity.ts
│       │   │   ├── session.repository.ts
│       │   │   ├── session.service.ts
│       │   │   └── session.router.ts
│       │   ├── message/        # 消息领域
│       │   │   ├── message.entity.ts
│       │   │   ├── message.repository.ts
│       │   │   ├── message.service.ts
│       │   │   └── message.router.ts
│       │   ├── config/         # 模型配置领域
│       │   │   ├── config.entity.ts
│       │   │   ├── config.repository.ts
│       │   │   ├── config.service.ts
│       │   │   └── config.router.ts
│       │   ├── chat/           # SSE 流式对话
│       │   │   ├── chat.service.ts
│       │   │   └── chat.router.ts
│       │   ├── setting/        # KV 应用设置
│       │   │   ├── setting.repository.ts
│       │   │   ├── setting.service.ts
│       │   │   └── setting.router.ts
│       │   └── data/           # 数据导入 / 导出
│       │       ├── data.service.ts
│       │       └── data.router.ts
│       └── index.ts            # Express 入口，监听 127.0.0.1:3001
│
└── src-tauri/                  # Tauri v2 Rust 层（窗口管理、打包）
```

## 关键约定

### 前端

- 状态管理统一使用 Zustand，store 文件位于 `src/stores/`
- 所有 API 请求指向 `http://127.0.0.1:3001/api`，常量定义在各 store 顶部 `const API = ...`
- 流式响应通过 SSE 实现：`sessionStore.sendMessage` 读取 `ReadableStream`，解析 `event: chunk / done / error`
- 组件按功能分目录，不使用 barrel index 文件
- 类型定义集中在 `src/types.ts`，前后端共享字段命名（camelCase）

### 后端

- 路由文件一一对应资源，保持单一职责
- 数据库操作直接使用 `better-sqlite3` 同步 API，无 ORM
- API Key 在写入数据库前调用 `crypto.ts` 的 `encrypt()`，读取后调用 `decrypt()`
- SSE 路由在 `res.on('close')` 时 abort LangChain stream，避免资源泄漏
- 错误码映射：401 → API Key 无效，429 → 频率超限

### 数据库 Schema

```sql
sessions    (id, title, config_id, created_at, updated_at)
messages    (id, session_id, role, content, created_at, is_error)  -- FK → sessions CASCADE DELETE
model_configs (id, name, api_key, base_url, model, max_tokens, temperature, is_default, created_at, updated_at)
app_settings  (key, value)  -- KV 表
```

## 开发命令

```bash
make install      # 安装前端 + server 依赖
make dev          # 并发启动 server（tsx watch）+ Tauri dev
make dev-server   # 仅启动 server，用于调试 API
make build        # 编译 server TS → 打包 Tauri 安装包
make clean        # 清理 target / dist / server/dist
```

## 添加新功能的典型流程

1. 在 `src/types.ts` 补充或修改类型
2. 在 `server/src/routes/` 新增或修改路由，并在 `server/src/index.ts` 注册
3. 在对应的 Zustand store 中添加 action，通过 `fetch` 调用新接口
4. 在 `src/components/` 中实现 UI，从 store 取状态和 action

## 注意事项

- `ENCRYPTION_KEY` 环境变量默认为内置字符串，生产打包前务必替换为 32 字节随机值
- SQLite 文件默认路径 `~/.ai-agent/agent.db`，可通过 `DATA_DIR` 环境变量覆盖
- 前端直接将 `ModelConfig`（含明文 API Key）发送给 `/api/chat/stream`，server 侧不做二次加密，传输仅限 localhost
- LangChain 使用 `@langchain/openai` 的 `ChatOpenAI`，兼容任意 OpenAI 格式接口，通过 `configuration.baseURL` 指定自定义端点
