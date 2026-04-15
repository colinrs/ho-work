import type { SlashCommand } from '../types'

/**
 * 判断 query 是否是 target 的子序列（大小写不敏感）
 * 例：fuzzyMatch("mdl", "model") → true
 */
export function fuzzyMatch(query: string, target: string): boolean {
  if (!query) return true
  const q = query.toLowerCase()
  const t = target.toLowerCase()
  let qi = 0
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++
  }
  return qi === q.length
}

/**
 * 过滤命令列表：去掉前导 /，对 name、keywords、description 做模糊匹配
 */
export function filterCommands(input: string, commands: SlashCommand[]): SlashCommand[] {
  const query = input.startsWith('/') ? input.slice(1) : input
  if (!query) return commands
  return commands.filter((cmd) =>
    fuzzyMatch(query, cmd.name) ||
    cmd.keywords.some((kw) => fuzzyMatch(query, kw)) ||
    fuzzyMatch(query, cmd.description)
  )
}
