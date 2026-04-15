# Desktop AI Agent

基于 Tauri v2 + React 19 + Node.js Express 的本地优先桌面 AI 客户端。所有数据存储在本机，无需云账号。

## 技术架构

```
┌──────────────────────────────────────────────────────────┐
│  Tauri v2 (Rust)  — 桌面窗口、系统托盘、全局快捷键        │
│  React 19 + TypeScript — 前端 UI                         │
│  Zustand — 前端状态管理                                   │
│  Node.js (Express, DDD) — 后端 sidecar (127.0.0.1:3001)  │
│    ├── SQLite (better-sqlite3) — 本地持久化               │
│    ├── LangChain — LLM 调用 & 工具循环                    │
│    ├── LanceDB — 向量数据库（本地 RAG）                   │
│    ├── @huggingface/transformers — 本地 Embedding         │
│    └── SSE 流式响应                                       │
└──────────────────────────────────────────────────────────┘
```

前端通过 `http://127.0.0.1:3001/api` 与 Node.js sidecar 通信，sidecar 随 Tauri 应用一同启动。详细架构说明见 [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)。

## 快速开始

```bash
# 安装所有依赖（前端 + server）
make install

# 本地开发（同时启动 server + Tauri 窗口）
make dev

# 仅启动 server（API 调试用，无 Tauri 窗口）
make dev-server
```

## 打包

```bash
make build   # 编译 server TS + Tauri 打包为平台安装包
make clean   # 清理构建产物
```

## 测试

```bash
cd server && npm test   # 后端基于属性的测试（fast-check）
```

## 功能

### 对话与模型

- 多会话管理（重命名 / 删除 / 文件夹分组）
- 首条消息自动生成会话标题
- 多模型配置，支持任意 OpenAI 兼容接口（OpenAI、Azure、本地模型等）
- SSE 流式输出，支持中途停止（`Cmd/Ctrl+Shift+Escape` 紧急中止）
- API Key 本地 AES-256-GCM 加密存储
- 图片附件（base64 内联，发送至支持 vision 的模型）
- 系统提示词（每个会话独立设置，文件夹可配置默认值）
- 消息文本选中工具栏（解释 / 翻译 / 总结等快捷操作）
- Markdown 渲染 + 代码高亮
- 深色 / 浅色主题切换

### 知识库 RAG

完全本地运行，无需联网：

- 支持格式：PDF、DOCX、TXT、Markdown（单文件最大 50MB）
- Embedding 模型：`Xenova/paraphrase-multilingual-MiniLM-L12-v2`（首次使用自动下载，存储于 `~/.ai-agent/models/`）
- 向量数据库：LanceDB，存储于 `~/.ai-agent/knowledge.lance`
- 检索策略：余弦相似度，阈值 0.3，Top-5 召回，注入上限 2000 字符
- 对话时开启 RAG 开关后，自动检索相关片段并注入 system prompt，并在消息中显示引用来源

### 工具执行

- 内置工具：文件系统（read/write/list/move/delete/create）、网页搜索、浏览器自动化
- 工具敏感级别：`read`（自动执行）、`write` / `execute`（需用户确认）
- 工具执行历史记录（ExecutionConsole）
- 制品侧边栏：自动追踪 `write_file` 写出的文件

### Skills（技能库）

- 内置技能：文件整理、网页搜索总结、旅行规划
- 用户自定义技能：配置触发命令、persona 提示词、工具集合
- 在输入框输入 `/` 打开命令菜单，按触发命令调用技能
- 支持从文件导入技能

### 多 Agent 工作流

- 内置 Agent：Search Agent、File Agent、Browser Agent、Summary Agent
- 可视化节点图编辑器（基于 @xyflow/react）
- 工作流状态：idle / running / paused / completed / failed / cancelled
- 断点恢复（checkpoint_json）
- 工作流执行日志（每个节点独立记录）

### 触发器（Triggers）

- Cron 触发：按计划自动执行工作流模板
- 文件事件触发：监听文件系统变化自动触发
- 启动时自动恢复所有已启用触发器

### 长期记忆

- 自动从对话中提取偏好、事实、习惯、任务模式
- 分类存储（preference / fact / habit / task_pattern）
- 可在 Memory 面板查看和管理

### MCP 服务器

- 支持 stdio 和 SSE 两种传输方式
- 自动发现并注册 MCP 工具到工具注册表
- 进程级生命周期管理（SIGINT / SIGTERM 时优雅退出）

### 浮动窗口（Float Window）

- 通过全局快捷键唤起轻量对话窗口
- 可一键在主窗口展开浮动对话

### 其他

- 全文检索（FTS5，降级为 LIKE 查询）
- 草稿自动保存（每个会话独立）
- 数据导入 / 导出（JSON 格式）

## 项目结构

```
ho-work/
├── src/                        # React 19 前端（Vite）
│   ├── App.tsx                 # 根组件
│   ├── config.ts               # API_BASE 常量
│   ├── types.ts                # 所有共享 TypeScript 类型
│   ├── stores/                 # Zustand 状态（14 个 store）
│   ├── components/             # UI 组件
│   │   ├── Chat/               # ChatWindow、MessageList、Composer、工具结果等
│   │   ├── Sidebar/            # 会话列表、文件夹树、搜索框
│   │   ├── Layout/             # LeftSidebar、UnifiedHeader
│   │   ├── Settings/           # 设置页（模型、知识库、内存、工作流等）
│   │   ├── Skill/              # 技能库面板
│   │   ├── Workflow/           # 工作流查看器
│   │   ├── Memory/             # 长期记忆面板
│   │   ├── Trigger/            # 触发器管理
│   │   ├── Execution/          # 工具确认弹框、执行控制台
│   │   ├── Artifacts/          # 制品侧边栏
│   │   └── Knowledge/          # 知识库管理
│   ├── float/                  # 浮动窗口入口（独立 Vite entry）
│   ├── hooks/                  # 自定义 Hook
│   └── utils/                  # 工具函数
├── server/                     # Node.js Express 后端（DDD）
│   └── src/
│       ├── index.ts            # Express 入口，路由注册，启动钩子
│       ├── domain/             # 各领域（每个含 entity/repository/service/router）
│       │   ├── session/        ├── message/     ├── chat/
│       │   ├── config/         ├── setting/     ├── knowledge/
│       │   ├── folder/         ├── draft/       ├── search/
│       │   ├── tool/           ├── execution/   ├── sandbox/
│       │   ├── memory/         ├── workflow/    ├── agent/
│       │   ├── trigger/        ├── mcp/         ├── skill/
│       │   ├── subscription/   ├── data/
│       │   ├── web-search/     ├── browser/
│       │   ├── copilot/        ├── file-system/
│       │   └── notification/
│       └── shared/
│           ├── db.ts           # SQLite 初始化 + 所有版本迁移
│           ├── crypto.ts       # AES-256-GCM 加解密
│           ├── embeddings.ts   # HuggingFace ONNX Embedding
│           └── vector-store/   # LanceDB 适配器
├── src-tauri/                  # Rust / Tauri v2
├── docs/
│   └── ARCHITECTURE.md        # 详细架构说明 & 关系图
├── Makefile
└── package.json
```

## 主要 API 路由

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /api/sessions | 获取所有会话 |
| POST | /api/sessions | 创建会话 |
| PATCH | /api/sessions/:id | 更新会话 |
| DELETE | /api/sessions/:id | 删除会话（级联删除消息） |
| GET | /api/messages/:sessionId | 获取会话消息 |
| POST | /api/chat/stream | SSE 流式对话（含 RAG、工具循环） |
| GET | /api/configs | 获取模型配置列表 |
| POST | /api/configs | 创建模型配置 |
| PATCH | /api/configs/:id | 更新模型配置 |
| POST | /api/configs/test | 测试模型连接 |
| GET | /api/knowledge/list | 获取文档列表 |
| POST | /api/knowledge/upload | 上传文档（异步索引） |
| DELETE | /api/knowledge/:id | 删除文档及向量 |
| POST | /api/knowledge/:id/reindex | 重建单文档索引 |
| GET | /api/tools | 获取工具列表 |
| GET | /api/executions | 获取执行记录 |
| GET | /api/memories | 获取长期记忆 |
| GET | /api/workflows | 获取工作流列表 |
| POST | /api/workflows | 创建工作流 |
| POST | /api/workflows/cancel-all | 取消所有运行中工作流 |
| GET | /api/agents | 获取 Agent 列表 |
| GET | /api/triggers | 获取触发器列表 |
| GET | /api/mcp | 获取 MCP 服务器列表 |
| POST | /api/mcp/:id/start | 启动 MCP 服务器 |
| GET | /api/skills | 获取技能列表 |
| GET | /api/search | 全文搜索消息 |
| GET | /api/settings/:key | 读取应用设置 |
| PUT | /api/settings/:key | 写入应用设置 |
| GET | /api/data/export | 导出全部数据 |
| POST | /api/data/import | 导入数据 |

## 环境变量（server）

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `3001` | 监听端口 |
| `DATA_DIR` | `~/.ai-agent` | 数据目录（SQLite、LanceDB、模型缓存） |
| `ENCRYPTION_KEY` | 内置默认值 | API Key 加密密钥，**生产环境务必替换为 32 字节随机字符串** |

## 数据存储

| 路径 | 说明 |
|------|------|
| `~/.ai-agent/agent.db` | SQLite — 会话、消息、配置、工具、记忆、工作流等所有结构化数据 |
| `~/.ai-agent/knowledge.lance` | LanceDB 向量数据库（文档 chunk embedding） |
| `~/.ai-agent/models/` | 本地 Embedding 模型缓存（首次使用自动下载） |

## 安全说明

- API Key 使用 AES-256-GCM 加密后存入 SQLite，明文仅在 `/api/chat/stream` 调用时在本机内存中短暂存在
- 后端绑定 `127.0.0.1`，不对外网暴露
- 工具执行的 `write` / `execute` 级别操作需用户明确确认，`read` 级别自动执行
- 错误码：`401` = API Key 无效，`429` = 触发限流

## 贡献指南

1. Fork 仓库并创建功能分支
2. 新功能请遵循 DDD 领域结构，在 `server/src/domain/<name>/` 下创建 entity / repository / service / router
3. Schema 变更需在 `server/src/shared/db.ts` 添加迁移守卫块
4. 前端新类型添加到 `src/types.ts`
5. 提交 PR 前运行 `cd server && npm test`
