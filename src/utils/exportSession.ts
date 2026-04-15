import { API_BASE } from '../config'

/**
 * Builds a Markdown string for a single session by fetching its messages.
 */
export async function buildSessionMarkdown(sessionId: string, sessionTitle: string): Promise<string> {
  const msgs: Array<{ role: string; content: string }> = await fetch(
    `${API_BASE}/messages/${sessionId}`
  ).then((r) => r.json()).catch(() => [])

  const lines: string[] = []
  lines.push(`# ${sessionTitle}\n\n`)
  for (const msg of msgs) {
    lines.push(`**${msg.role === 'user' ? '用户' : 'AI'}**: ${msg.content}\n\n`)
  }
  lines.push('---\n\n')
  return lines.join('')
}

/**
 * Saves Markdown content to a file.
 * Uses Tauri save dialog when available, falls back to browser download.
 */
export async function saveMarkdownFile(content: string, defaultFilename: string): Promise<void> {
  let tauriAvailable = false
  let savePath: string | null | undefined = undefined

  try {
    const { save } = await import('@tauri-apps/plugin-dialog')
    tauriAvailable = true
    savePath = await save({
      defaultPath: defaultFilename,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    if (savePath === null) return // user cancelled
  } catch {
    tauriAvailable = false
  }

  if (tauriAvailable && savePath) {
    await fetch(`${API_BASE}/data/export-markdown`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath: savePath, content }),
    })
  } else {
    const blob = new Blob([content], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = defaultFilename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }
}
