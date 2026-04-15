# Requirements Document

## Introduction

V1.1 增强体验迭代包为 Desktop AI Agent（Tauri v2 桌面应用）带来四项核心体验升级：
1. **小浮窗快速问答模式** — 全局热键唤起极简悬浮窗，无需打开主窗口即可完成快速对话
2. **会话搜索 / 历史消息全局搜索** — 侧边栏搜索框，跨会话标题与消息内容的实时检索
3. **自定义系统提示 / Persona** — 会话级、文件夹级、全局三层系统提示，支持预设 Persona 快速切换
4. **快捷指令 / 斜杠命令** — 输入框 `/` 触发命令菜单，内置常用操作指令

数据模型变更：`sessions` 表新增 `system_prompt TEXT NULL`，`folders` 表新增 `default_system_prompt TEXT NULL`。

---

## Glossary

- **FloatWindow**: 小浮窗，全局热键唤起的极简 always-on-top 悬浮窗口（约 500×400px）
- **MainWindow**: 主窗口，应用的主界面
- **Session**: 会话，一组连续的对话消息集合，存储于 `sessions` 表
- **Message**: 消息，单条对话内容，存储于 `messages` 表
- **Folder**: 文件夹，用于组织会话的分组容器，存储于 `folders` 表
- **SystemPrompt**: 系统提示，插入到每次请求首位的 SystemMessage 文本
- **Persona**: 预设角色，预定义的 SystemPrompt 模板（如翻译助手、法律顾问等）
- **SlashCommand**: 斜杠命令，以 `/` 开头在输入框触发的快捷操作指令
- **CommandMenu**: 斜杠命令弹出菜单，显示可用命令列表的 Popover 组件
- **FTS5**: SQLite Full-Text Search 5，全文检索扩展
- **SSE**: Server-Sent Events，服务端推送流式响应协议
- **HotkeyManager**: 全局热键管理模块（Tauri globalShortcut）
- **SearchService**: 会话与消息搜索服务
- **SystemPromptService**: 系统提示解析与注入服务
- **app_settings**: KV 键值表，用于持久化应用级配置

---

## Requirements

### Requirement 1: 小浮窗快速问答模式

**User Story:** As a 用户, I want to 通过全局热键快速唤起一个极简悬浮窗进行问答, so that 我无需切换到主窗口即可完成快速查询。

#### Acceptance Criteria

1. WHEN 用户按下 `CmdOrCtrl+Shift+Q`, THE HotkeyManager SHALL 在所有前台应用之上创建或显示 FloatWindow。
2. THE FloatWindow SHALL 保持 always-on-top 状态，初始尺寸为 520×420px（可拖拽调整大小），采用毛玻璃背景、12px 圆角、无标题栏。
3. WHEN FloatWindow 已可见且用户再次按下 `CmdOrCtrl+Shift+Q`, THE HotkeyManager SHALL 隐藏 FloatWindow。
4. WHEN 用户在 FloatWindow 中提交消息, THE FloatWindow SHALL 通过 SSE 流式展示模型回复，与主窗口共用同一 `/api/chat/stream` 端点。
5. THE FloatWindow SHALL 提供模型选择下拉框，列出所有已配置的 ModelConfig，默认选中 `is_default=true` 的配置。
6. WHEN 用户在模型选择下拉框中切换模型, THE app_settings SHALL 以键 `float_window_last_config_id` 持久化所选 ModelConfig 的 id。
7. WHEN FloatWindow 初始化时, THE FloatWindow SHALL 从 app_settings 读取 `float_window_last_config_id` 并预选对应模型；IF 该键不存在或对应配置已删除, THEN THE FloatWindow SHALL 回退选中默认模型。
8. THE FloatWindow SHALL 在回复区域提供"复制回答"按钮，WHEN 用户点击, THE FloatWindow SHALL 将当前回复全文写入系统剪贴板。
9. THE FloatWindow SHALL 提供"在主窗口中打开"按钮，WHEN 用户点击, THE App SHALL 将当前 FloatWindow 的对话内容（问题 + 完整回答）作为新 Session 保存到主窗口，并自动导航至该 Session，同时关闭 FloatWindow。
10. WHEN FloatWindow 中存在未提交的草稿文本且用户触发关闭或隐藏操作, THE FloatWindow SHALL 显示确认对话框提示用户草稿将被丢弃。
11. IF 用户确认丢弃草稿, THEN THE FloatWindow SHALL 清空输入框并执行关闭或隐藏操作。
12. WHEN FloatWindow 失去焦点（用户点击其他应用）, THE FloatWindow SHALL 保持可见，不自动隐藏。
13. WHEN 全局热键注册失败（与系统或其他应用冲突）, THE App SHALL 显示 toast 通知："快捷键 CmdOrCtrl+Shift+Q 已冲突，请在设置中更换"。

---

### Requirement 2: 会话搜索 / 历史消息全局搜索

**User Story:** As a 用户, I want to 在侧边栏通过关键词搜索会话标题和历史消息内容, so that 我能快速定位到目标会话或特定消息。

#### Acceptance Criteria

1. THE Sidebar SHALL 在会话列表顶部提供一个搜索输入框，占位文本为"搜索会话或消息…"。
2. WHEN 用户在搜索框中输入的字符数达到 2 个及以上, THE SearchService SHALL 执行搜索，匹配 `sessions.title` 和 `messages.content` 中的关键词（大小写不敏感，部分匹配）。
3. THE SearchService SHALL 优先使用 SQLite FTS5 执行全文检索；IF FTS5 不可用, THEN THE SearchService SHALL 回退使用 `LIKE '%keyword%'` 查询。
4. WHEN 搜索执行完毕, THE Sidebar SHALL 将会话列表替换为搜索结果列表，每条结果展示：会话标题（加粗）、匹配消息的内容预览（匹配关键词使用黄色背景高亮）、消息时间戳、所属文件夹名称（灰色小字）。
5. WHEN 搜索结果来自嵌套文件夹层级, THE Sidebar SHALL 在结果列表中展平文件夹层级，不显示树形结构。
6. WHEN 用户点击某条搜索结果, THE Sidebar SHALL 导航至对应 Session，IF 结果来自消息匹配, THEN THE Sidebar SHALL 同时将视图滚动至该消息并高亮显示。
7. WHEN 用户清空搜索框, THE Sidebar SHALL 恢复显示原始会话列表及文件夹层级结构。
8. WHEN 搜索框中字符数少于 2 个, THE SearchService SHALL 不执行搜索请求。
9. IF 搜索结果为空, THEN THE Sidebar SHALL 显示"未找到相关会话或消息"提示文本。
10. THE Sidebar 搜索框 SHALL 提供"仅当前文件夹"过滤开关，WHEN 开启时, THE SearchService SHALL 仅在当前选中文件夹内的会话和消息中执行搜索。

---

### Requirement 3: 自定义系统提示 / Persona

**User Story:** As a 用户, I want to 为会话、文件夹或全局设置自定义系统提示或选择预设 Persona, so that 模型能以特定角色或风格响应我的请求。

#### Acceptance Criteria

1. THE Session 设置面板 SHALL 提供一个 SystemPrompt 文本域，最大输入长度为 2000 个字符。
2. WHEN 用户在 Session 设置面板保存 SystemPrompt, THE SystemPromptService SHALL 将文本存储至 `sessions.system_prompt` 字段。
3. WHEN 用户发起对话请求, THE SystemPromptService SHALL 将 SystemPrompt 作为第一条 SystemMessage 插入到发送给模型的消息列表中。
4. THE SystemPromptService SHALL 按以下优先级解析 SystemPrompt：会话级 `sessions.system_prompt`（最高）→ 文件夹级 `folders.default_system_prompt` → 全局默认（最低）；WHEN 高优先级值非空, THE SystemPromptService SHALL 使用该值并忽略低优先级值。
5. THE Folder 设置面板 SHALL 提供一个默认 SystemPrompt 文本域，WHEN 用户保存, THE SystemPromptService SHALL 将文本存储至 `folders.default_system_prompt` 字段。
6. WHEN 在某文件夹下创建新 Session 且该文件夹的 `default_system_prompt` 非空, THE SystemPromptService SHALL 将文件夹的 `default_system_prompt` 复制至新 Session 的 `system_prompt` 字段。
7. THE Session 设置面板 SHALL 提供预设 Persona 下拉框，包含：翻译助手、香港法律顾问、粤语口语伙伴、代码审查专家、创意写作伙伴、清空。
8. WHEN 用户从 Persona 下拉框选择一个预设, THE Session 设置面板 SHALL 将对应预设文本填充至 SystemPrompt 文本域，用户可进一步编辑。
9. WHEN 用户从 Persona 下拉框选择"清空", THE Session 设置面板 SHALL 将 SystemPrompt 文本域清空。
10. THE Session 设置面板 SHALL 提供应用范围选项：仅当前会话、当前文件夹下所有会话、全局默认；WHEN 用户选择并保存, THE SystemPromptService SHALL 按所选范围更新对应记录。
11. THE Session 设置面板 SHALL 在 SystemPrompt 文本域旁提供"预览"按钮，WHEN 用户点击, THE 面板 SHALL 显示模拟对话预览，展示当前 SystemPrompt 对 AI 回复风格的影响示例。

---

### Requirement 4: 快捷指令 / 斜杠命令

**User Story:** As a 用户, I want to 在输入框中输入 `/` 触发命令菜单并执行快捷操作, so that 我无需通过多级菜单即可快速完成常用操作。

#### Acceptance Criteria

1. WHEN 用户在 InputArea 中输入 `/` 作为行首字符, THE CommandMenu SHALL 在输入框上方显示可用命令列表的 Popover。
2. THE CommandMenu SHALL 在 `/` 后有追加字符时执行模糊匹配过滤，仅显示名称或描述与输入字符匹配的命令。
3. THE CommandMenu 的响应时间 SHALL 不超过 100ms（从输入 `/` 到 Popover 显示）。
4. THE CommandMenu SHALL 支持以下内置命令：
   - `/new` — 创建新会话
   - `/model` — 打开模型选择面板
   - `/rag on` / `/rag off` — 切换 RAG 检索增强开关
   - `/clear` — 清空当前会话消息
   - `/persona` — 打开 Persona 选择面板
   - `/export` — 导出当前会话
   - `/save-draft` — 立即保存当前输入框为草稿（手动触发）
   - `/help` — 显示所有可用命令列表
5. WHEN 用户按下 `↑` 或 `↓` 键, THE CommandMenu SHALL 在命令列表中移动高亮焦点。
6. WHEN 用户按下 `Enter` 键且 CommandMenu 中有高亮命令, THE CommandMenu SHALL 执行该命令并关闭 Popover，不将命令文本作为消息发送。
7. WHEN 用户按下 `Esc` 键, THE CommandMenu SHALL 关闭 Popover 并保留输入框中的当前文本。
8. WHEN 用户输入 `//`（双斜杠）作为行首, THE CommandMenu SHALL 不显示，且 InputArea SHALL 将 `//` 及后续内容作为普通消息文本处理（双斜杠用于转义发送以 / 开头的消息）。
9. IF 模糊匹配后无命令符合输入, THEN THE CommandMenu SHALL 显示"无匹配命令"提示并保持 Popover 可见。
10. WHEN CommandMenu 可见且用户点击 Popover 外部区域, THE CommandMenu SHALL 关闭 Popover。
11. WHEN 用户执行 `/help` 命令, THE App SHALL 显示包含所有可用命令及其说明的 Modal 或侧边栏面板。

---

## 风险与注意事项

1. **FloatWindow 多显示器兼容性**：macOS / Windows / Linux 下 always-on-top 行为存在差异。HotkeyManager 需实现 toggle 逻辑（已显示则隐藏，已隐藏则显示），并在窗口创建后强制调用 `focus()` 确保窗口获得输入焦点。

2. **搜索性能**：消息量超过 50 万条时，`LIKE '%keyword%'` 回退查询性能将显著下降。建议在数据量增长前迁移至 SQLite FTS5 虚拟表，并为 `messages.content` 建立全文索引。

3. **SystemPrompt 后端注入校验**：SystemPromptService 在将 SystemPrompt 注入请求前，应校验文本长度；长度超过 4000 字符时，应向用户显示警告或执行截断，避免超出模型上下文窗口限制。

4. **斜杠命令与中文输入法冲突**：在中文输入法（IME）激活状态下，`/` 字符可能触发输入法候选词而非 CommandMenu。建议 CommandMenu 延迟 200ms 后再显示，并在文档中提醒用户："中文输入法下建议先按空格确认输入，再输入 `/` 触发命令菜单"。

5. **搜索结果滚动定位**：用户点击搜索结果后，消息高亮前应先使用 `scrollIntoView({ behavior: 'smooth', block: 'center' })` 将目标消息滚动至视口中央，再应用高亮样式，避免高亮元素不在可视区域内。
