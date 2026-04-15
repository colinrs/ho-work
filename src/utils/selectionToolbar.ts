export interface ActionConfig {
  id: string
  label: string
  promptTemplate: string
}

export const TOOLBAR_ACTIONS: ActionConfig[] = [
  { id: 'explain', label: '解释', promptTemplate: '请用简洁清晰的语言解释以下内容。如果是技术概念，请提供通俗解释和一个简单例子：' },
  { id: 'translate', label: '翻译', promptTemplate: '请将以下内容翻译成中文。保留原文的语气和风格，专业术语可保留英文并在括号中注明中文：' },
  { id: 'summarize', label: '总结', promptTemplate: '请用 2-3 句话总结以下内容的核心要点：' },
  { id: 'improve', label: '润色', promptTemplate: '请改进以下文字的表达，使其更加清晰流畅。保留原意，只优化表达方式：' },
]

/**
 * 构造发送给 AI 的消息内容。
 * 格式：{promptTemplate}\n\n{selectedText}
 */
export function buildActionMessage(promptTemplate: string, selectedText: string): string {
  return `${promptTemplate}\n\n${selectedText}`
}

/**
 * 计算工具栏的显示坐标，含右边界钳制与上边界翻转逻辑。
 *
 * 默认位置：选区上方居中
 *   x = rect.left + rect.width / 2 - toolbarWidth / 2
 *   y = rect.top - toolbarHeight - 8
 *
 * 右边界溢出：x = viewport.width - toolbarWidth - 8
 * 左边界溢出：x = 8
 * 上边界溢出（y < 0）：y = rect.bottom + 8（改为显示在选区下方）
 */
export function calculateToolbarPosition(
  selectionRect: DOMRect,
  toolbarSize: { width: number; height: number },
  viewport: { width: number; height: number }
): { x: number; y: number } {
  let x = selectionRect.left + selectionRect.width / 2 - toolbarSize.width / 2
  let y = selectionRect.top - toolbarSize.height - 8

  // 右边界溢出
  if (x + toolbarSize.width > viewport.width - 8) {
    x = viewport.width - toolbarSize.width - 8
  }

  // 左边界溢出
  if (x < 8) {
    x = 8
  }

  // 上边界溢出 → 翻转到选区下方
  if (y < 0) {
    y = selectionRect.bottom + 8
  }

  return { x, y }
}
