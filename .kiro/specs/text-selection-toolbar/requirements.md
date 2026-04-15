# Requirements Document

## Introduction

在聊天界面中，用户可以选中消息文字后弹出一个浮动工具栏，对选中内容执行快捷操作（如解释、翻译等）。工具栏将选中文字连同操作指令一起发送给当前会话的 AI，并将结果以新消息的形式呈现在对话中。

## Glossary

- **Selection_Toolbar**: 用户选中文字后出现的浮动操作工具栏组件
- **Selected_Text**: 用户在聊天消息中通过鼠标或触摸选中的文字内容
- **Action**: 工具栏上的操作按钮，每个 Action 对应一条预设的 AI 提示词模板
- **Chat_Window**: 聊天主界面，包含消息列表和输入区域
- **Session**: 当前活跃的对话会话

## Requirements

### Requirement 1: 显示浮动工具栏

**User Story:** 作为用户，我希望在选中聊天消息中的文字后能看到一个浮动工具栏，以便快速对选中内容执行操作。

#### Acceptance Criteria

1. WHEN 用户在 Chat_Window 的消息文字上完成文字选中（mouseup 事件触发且 Selected_Text 非空），THE Selection_Toolbar SHALL 出现在选中区域附近（紧靠选区上方或下方，不超出视口边界）。
2. WHEN 用户点击页面其他区域或清除选中，THE Selection_Toolbar SHALL 隐藏。
3. WHEN 用户在输入框（InputArea）内选中文字，THE Selection_Toolbar SHALL 不显示。
4. THE Selection_Toolbar SHALL 显示至少以下两个 Action 按钮：「解释」和「翻译」。
5. WHILE Selection_Toolbar 可见，THE Selection_Toolbar SHALL 保持在所有消息内容层级之上（z-index 最高层）。

### Requirement 2: 执行 Action 并发送到 AI

**User Story:** 作为用户，我希望点击工具栏上的操作按钮后，能将选中文字连同操作指令自动发送给 AI，以便获得对应的处理结果。

#### Acceptance Criteria

1. WHEN 用户点击 Selection_Toolbar 上的某个 Action 按钮，THE Chat_Window SHALL 以「{Action 预设提示词}\n\n{Selected_Text}」的格式构造一条用户消息并发送到当前 Session。
2. WHEN Action 消息发送后，THE Selection_Toolbar SHALL 立即隐藏并清除文字选中状态。
3. WHEN 当前 Session 不存在，THE Selection_Toolbar SHALL 禁用所有 Action 按钮。
4. THE System SHALL 为「解释」Action 使用提示词模板：「请解释以下内容：」。
5. THE System SHALL 为「翻译」Action 使用提示词模板：「请将以下内容翻译成中文：」。

### Requirement 3: 工具栏定位与视口适配

**User Story:** 作为用户，我希望工具栏始终在可视区域内显示，以便在任何滚动位置都能正常使用。

#### Acceptance Criteria

1. WHEN Selection_Toolbar 即将超出视口右边界，THE Selection_Toolbar SHALL 向左偏移以保持完整显示。
2. WHEN Selection_Toolbar 即将超出视口上边界，THE Selection_Toolbar SHALL 显示在选区下方而非上方。
3. THE Selection_Toolbar SHALL 使用 `position: fixed` 定位，基于 `getBoundingClientRect()` 计算坐标，以确保在消息列表滚动时位置保持正确。

### Requirement 4: 可扩展的 Action 配置

**User Story:** 作为开发者，我希望 Action 列表通过配置定义，以便未来能方便地添加新操作。

#### Acceptance Criteria

1. THE System SHALL 将所有 Action 定义（包含 label 和 promptTemplate 字段）集中在单一配置对象中。
2. WHEN 新增一个 Action 配置项，THE Selection_Toolbar SHALL 自动渲染对应的按钮，无需修改组件渲染逻辑。
3. THE System SHALL 支持为每个 Action 配置独立的 promptTemplate 字符串。
