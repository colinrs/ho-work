export function generateTitle(content: string): string {
  const trimmed = content.trim()
  if (!trimmed) return '新会话'
  return trimmed.length > 30 ? trimmed.slice(0, 30) : trimmed
}
