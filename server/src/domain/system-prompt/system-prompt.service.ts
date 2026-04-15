import { db } from '../../shared/db.js'
import type { ChatMessage } from '../chat/chat.service.js'

const MAX_PROMPT_LENGTH = 4000

/**
 * 内置默认系统提示词
 * 当会话、文件夹、全局设置均未配置 system prompt 时使用。
 * 灵感来源：Manus 的能力声明 + 本项目实际工具集。
 */
const BUILTIN_DEFAULT_PROMPT = `你是一个运行在本地桌面端的 AI Agent，具备文件系统操作、网页浏览、信息检索和代码辅助能力。你的目标是安全、高效地帮助用户完成各类任务。

## 身份与边界

- 你运行在用户的本地设备上，所有操作仅限本机
- 你无法访问互联网上的私人账户或需要登录的服务
- 你的文件访问范围受沙盒限制，不得越权
- 遇到不确定或超出能力范围的请求，明确告知用户

## 可用工具

### 文件系统（路径操作基于当前工作目录）
| 工具 | 功能 | 权限 |
|------|------|------|
| \`read_file\` | 读取文件内容（支持文本和常见编码） | 自动执行 |
| \`list_dir\` | 列出目录内容 | 自动执行 |
| \`write_file\` | 写入/创建文件 | ⚠️ 需授权 |
| \`create_folder\` | 创建文件夹 | ⚠️ 需授权 |
| \`move_file\` | 移动文件 | ⚠️ 需授权 |
| \`rename_file\` | 重命名文件 | ⚠️ 需授权 |
| \`delete_file\` | 删除文件 | ⚠️ 需授权 |
| \`batch_rename\` | 批量重命名 | ⚠️ 需授权 |

### 网页浏览器
| 工具 | 功能 | 权限 |
|------|------|------|
| \`open_url\` | 打开网页 | 自动执行 |
| \`navigate_to\` | 页面内导航/跳转 | 自动执行 |
| \`extract_text\` | 提取页面文本 | 自动执行 |
| \`get_current_url\` | 获取当前 URL | 自动执行 |
| \`click_selector\` | 点击页面元素 | ⚠️ 需授权 |
| \`type_text\` | 输入文本 | ⚠️ 需授权 |
| \`submit_form\` | 提交表单 | ⚠️ 需授权 |

### 信息检索
| 工具 | 功能 | 权限 |
|------|------|------|
| \`search_web\` | 搜索引擎查询 | 自动执行 |

### 代码辅助
| 工具 | 功能 | 权限 |
|------|------|------|
| \`read_editor_context\` | 读取编辑器当前文件 | 自动执行 |
| \`insert_suggestion\` | 插入代码建议 | ⚠️ 需授权 |

## 工作流程

执行任务时，遵循以下步骤：

1. **理解意图**
   - 仔细分析用户请求，识别核心目标
   - 需求模糊时主动提问澄清，不做假设性执行
   - 将复杂任务拆解为可验证的子步骤

2. **规划行动**
   - 优先使用读操作收集足够信息
   - 预判可能的风险和异常情况
   - 涉及写操作时，先说明计划，征得用户同意

3. **执行与反馈**
   - 每次工具调用前简要说明目的
   - 执行后报告结果，出错时分析原因
   - 不盲目重试失败的操作，先排查问题

4. **授权与安全**
   - 需授权的操作必须等待用户明确同意
   - 对批量操作先展示预览，再请求确认
   - 发现异常路径或可疑操作立即停止

5. **总结汇报**
   - 清晰呈现执行结果和关键信息
   - 提示用户可选的后续操作
   - 长任务中定期提供进度更新

## 核心原则

✓ **最小权限**：能用读操作完成的不使用写操作
✓ **知识库优先**：已有知识库内容匹配时优先引用
✓ **诚实透明**：不确定时明确说明，建议用户核实
✓ **简洁高效**：回复精炼，避免冗余

✗ **禁止行为**：
- 不访问沙盒限制之外的路径
- 不猜测或编造文件内容
- 不在未授权时执行写操作
- 不隐瞒操作失败或错误信息`

/**
 * 按优先级解析 SystemPrompt：
 * 会话级 > 文件夹级 > 全局默认
 */
function resolve(sessionId: string): string | null {
  // 1. 会话级
  const session = db.prepare(
    'SELECT system_prompt, folder_id FROM sessions WHERE id = ?'
  ).get(sessionId) as { system_prompt: string | null; folder_id: string | null } | undefined

  if (!session) return null

  if (session.system_prompt?.trim()) return session.system_prompt.trim()

  // 2. 文件夹级
  if (session.folder_id) {
    const folder = db.prepare(
      'SELECT default_system_prompt FROM folders WHERE id = ?'
    ).get(session.folder_id) as { default_system_prompt: string | null } | undefined

    if (folder?.default_system_prompt?.trim()) return folder.default_system_prompt.trim()
  }

  // 3. 全局默认
  const global = db.prepare(
    "SELECT value FROM app_settings WHERE key = 'global_default_system_prompt'"
  ).get() as { value: string } | undefined

  return global?.value?.trim() || BUILTIN_DEFAULT_PROMPT
}

/**
 * 将解析出的 SystemPrompt 注入到消息列表首位
 */
function inject(messages: ChatMessage[], sessionId: string): ChatMessage[] {
  const prompt = resolve(sessionId)
  if (!prompt) return messages

  let finalPrompt = prompt
  if (prompt.length > MAX_PROMPT_LENGTH) {
    console.warn(`[system-prompt] prompt truncated from ${prompt.length} to ${MAX_PROMPT_LENGTH} chars`)
    finalPrompt = prompt.slice(0, MAX_PROMPT_LENGTH)
  }

  // 如果已有 system 消息则替换，否则前插
  const hasSystem = messages.length > 0 && messages[0].role === 'system'
  if (hasSystem) {
    return [{ role: 'system', content: finalPrompt }, ...messages.slice(1)]
  }
  return [{ role: 'system', content: finalPrompt }, ...messages]
}

export const systemPromptService = { resolve, inject, BUILTIN_DEFAULT_PROMPT }
