import { StructuredTool } from '@langchain/core/tools'
import { z } from 'zod'
import { sandboxService } from '../sandbox/sandbox.service.js'

const MEMORY_LIMIT = 500 * 1024 * 1024 // 500MB
const MIN_ACTION_INTERVAL = 1000 // 1s between actions
const RETRY_COUNT = 2
const RETRY_DELAY = 2000 // 2s

// Instance pool: Map<sessionId, { browser, context, page, lastActionTime }>
const instances = new Map<string, {
  browser: any
  context: any
  page: any
  lastActionTime: number
}>()

// Random user agents
const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
]

const NOT_INSTALLED_MSG = '浏览器模块未安装，请先安装 playwright'
const MEMORY_EXCEEDED_MSG = '浏览器内存超限，已自动关闭'
const ELEMENT_NOT_FOUND_MSG = '操作失败：未找到目标元素，请提供更多细节'

// ── Helpers ─────────────────────────────────────────────────────

function randomUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function checkMemory(sessionId: string): string | null {
  const heapUsed = process.memoryUsage().heapUsed
  if (heapUsed > MEMORY_LIMIT) {
    // Force close the browser instance
    closeBrowserInternal(sessionId)
    return MEMORY_EXCEEDED_MSG
  }
  return null
}

async function throttle(sessionId: string): Promise<void> {
  const instance = instances.get(sessionId)
  if (!instance) return
  const elapsed = Date.now() - instance.lastActionTime
  if (elapsed < MIN_ACTION_INTERVAL) {
    await sleep(MIN_ACTION_INTERVAL - elapsed)
  }
}

function updateActionTime(sessionId: string): void {
  const instance = instances.get(sessionId)
  if (instance) {
    instance.lastActionTime = Date.now()
  }
}

async function ensureBrowser(sessionId: string): Promise<{ page: any } | string> {
  // Reuse existing instance
  if (instances.has(sessionId)) {
    return { page: instances.get(sessionId)!.page }
  }

  try {
    let browser: any

    // Try playwright-extra + stealth plugin for better bot evasion
    try {
      const { chromium: extraChromium } = await import('playwright-extra')
      const stealthMod = await import('puppeteer-extra-plugin-stealth')
      const stealth = (stealthMod.default ?? stealthMod)()
      extraChromium.use(stealth)
      browser = await extraChromium.launch({ headless: true })
      console.log('[browser] launched with stealth plugin')
    } catch {
      // playwright-extra not installed — fall back to plain playwright
      console.warn('[browser] playwright-extra/stealth unavailable, using plain playwright')
      const { chromium } = await import('playwright')
      browser = await chromium.launch({ headless: true })
    }

    const context = await browser.newContext({
      userAgent: randomUserAgent(),
      // Isolated profile — no persistent cookies
    })
    const page = await context.newPage()

    instances.set(sessionId, {
      browser,
      context,
      page,
      lastActionTime: 0,
    })

    return { page }
  } catch {
    return NOT_INSTALLED_MSG
  }
}

function closeBrowserInternal(sessionId: string): void {
  const instance = instances.get(sessionId)
  if (instance) {
    try {
      instance.browser.close()
    } catch { /* ignore close errors */ }
    instances.delete(sessionId)
  }
}

/**
 * Retry logic for element-based actions.
 * Retries up to RETRY_COUNT times with RETRY_DELAY between attempts.
 */
async function withElementRetry(
  page: any,
  action: (page: any) => Promise<string>,
): Promise<string> {
  for (let attempt = 0; attempt <= RETRY_COUNT; attempt++) {
    try {
      return await action(page)
    } catch (err: any) {
      const isNotFound =
        err?.message?.includes('not found') ||
        err?.message?.includes('No element') ||
        err?.message?.includes('waiting for selector') ||
        err?.message?.includes('Timeout')

      if (isNotFound && attempt < RETRY_COUNT) {
        await sleep(RETRY_DELAY)
        continue
      }

      if (isNotFound) {
        return ELEMENT_NOT_FOUND_MSG
      }

      return `操作失败：${err?.message ?? String(err)}`
    }
  }
  return ELEMENT_NOT_FOUND_MSG
}

// ── Tools ───────────────────────────────────────────────────────

class OpenUrlTool extends StructuredTool {
  name = 'open_url'
  description = '打开浏览器并导航到指定 URL'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
    url: z.string().describe('目标 URL'),
  })

  async _call({ sessionId, url }: z.infer<typeof this.schema>): Promise<string> {
    // Domain check
    const domainCheck = sandboxService.checkDomain(url)
    if (!domainCheck.allowed && !domainCheck.needsConfirmation) {
      return `域名未授权：${domainCheck.domain}`
    }

    const memErr = checkMemory(sessionId)
    if (memErr) return memErr

    const result = await ensureBrowser(sessionId)
    if (typeof result === 'string') return result

    await throttle(sessionId)

    try {
      await result.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
      updateActionTime(sessionId)
      const title = await result.page.title()
      return `已打开页面：${title} (${url})`
    } catch (err: any) {
      updateActionTime(sessionId)
      return `导航失败：${err?.message ?? String(err)}`
    }
  }
}

class NavigateToTool extends StructuredTool {
  name = 'navigate_to'
  description = '在当前浏览器页面导航到新的 URL'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
    url: z.string().describe('目标 URL'),
  })

  async _call({ sessionId, url }: z.infer<typeof this.schema>): Promise<string> {
    const domainCheck = sandboxService.checkDomain(url)
    if (!domainCheck.allowed && !domainCheck.needsConfirmation) {
      return `域名未授权：${domainCheck.domain}`
    }

    const memErr = checkMemory(sessionId)
    if (memErr) return memErr

    const instance = instances.get(sessionId)
    if (!instance) return '浏览器未启动，请先使用 open_url 打开页面'

    await throttle(sessionId)

    try {
      await instance.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
      updateActionTime(sessionId)
      const title = await instance.page.title()
      return `已导航到：${title} (${url})`
    } catch (err: any) {
      updateActionTime(sessionId)
      return `导航失败：${err?.message ?? String(err)}`
    }
  }
}


class ClickSelectorTool extends StructuredTool {
  name = 'click_selector'
  description = '点击页面上匹配 CSS 选择器的元素'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
    selector: z.string().describe('CSS 选择器'),
  })

  async _call({ sessionId, selector }: z.infer<typeof this.schema>): Promise<string> {
    const memErr = checkMemory(sessionId)
    if (memErr) return memErr

    const instance = instances.get(sessionId)
    if (!instance) return '浏览器未启动，请先使用 open_url 打开页面'

    await throttle(sessionId)

    const result = await withElementRetry(instance.page, async (page) => {
      await page.click(selector, { timeout: 5000 })
      return `已点击元素：${selector}`
    })

    updateActionTime(sessionId)
    return result
  }
}

class TypeTextTool extends StructuredTool {
  name = 'type_text'
  description = '在匹配 CSS 选择器的输入框中输入文本'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
    selector: z.string().describe('CSS 选择器'),
    text: z.string().describe('要输入的文本'),
  })

  async _call({ sessionId, selector, text }: z.infer<typeof this.schema>): Promise<string> {
    const memErr = checkMemory(sessionId)
    if (memErr) return memErr

    const instance = instances.get(sessionId)
    if (!instance) return '浏览器未启动，请先使用 open_url 打开页面'

    await throttle(sessionId)

    const result = await withElementRetry(instance.page, async (page) => {
      await page.fill(selector, text, { timeout: 5000 })
      return `已在 ${selector} 中输入文本`
    })

    updateActionTime(sessionId)
    return result
  }
}

class ExtractTextTool extends StructuredTool {
  name = 'extract_text'
  description = '提取页面或指定选择器元素的文本内容'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
    selector: z.string().optional().describe('CSS 选择器（可选，不填则提取整个页面文本）'),
  })

  async _call({ sessionId, selector }: z.infer<typeof this.schema>): Promise<string> {
    const memErr = checkMemory(sessionId)
    if (memErr) return memErr

    const instance = instances.get(sessionId)
    if (!instance) return '浏览器未启动，请先使用 open_url 打开页面'

    await throttle(sessionId)

    try {
      let text: string
      if (selector) {
        text = await instance.page.textContent(selector, { timeout: 5000 })
        if (text === null) {
          text = ''
        }
      } else {
        text = await instance.page.textContent('body', { timeout: 5000 })
        if (text === null) {
          text = ''
        }
      }
      updateActionTime(sessionId)
      // Trim and limit output length to avoid huge payloads
      const trimmed = text.trim().slice(0, 10000)
      return trimmed || '（页面无文本内容）'
    } catch (err: any) {
      updateActionTime(sessionId)
      if (
        err?.message?.includes('not found') ||
        err?.message?.includes('waiting for selector') ||
        err?.message?.includes('Timeout')
      ) {
        return ELEMENT_NOT_FOUND_MSG
      }
      return `提取失败：${err?.message ?? String(err)}`
    }
  }
}

class GetCurrentUrlTool extends StructuredTool {
  name = 'get_current_url'
  description = '获取当前浏览器页面的 URL'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
  })

  async _call({ sessionId }: z.infer<typeof this.schema>): Promise<string> {
    const instance = instances.get(sessionId)
    if (!instance) return '浏览器未启动，请先使用 open_url 打开页面'
    try {
      return instance.page.url()
    } catch (err: any) {
      return `获取 URL 失败：${err?.message ?? String(err)}`
    }
  }
}

class SubmitFormTool extends StructuredTool {
  name = 'submit_form'
  description = '提交匹配 CSS 选择器的表单'
  schema = z.object({
    sessionId: z.string().describe('会话 ID'),
    selector: z.string().describe('表单的 CSS 选择器'),
  })

  async _call({ sessionId, selector }: z.infer<typeof this.schema>): Promise<string> {
    const memErr = checkMemory(sessionId)
    if (memErr) return memErr

    const instance = instances.get(sessionId)
    if (!instance) return '浏览器未启动，请先使用 open_url 打开页面'

    await throttle(sessionId)

    const result = await withElementRetry(instance.page, async (page) => {
      // Try to find a submit button within the form, or press Enter
      const form = await page.$(selector)
      if (!form) throw new Error('not found')

      const submitBtn = await form.$('button[type="submit"], input[type="submit"]')
      if (submitBtn) {
        await submitBtn.click()
      } else {
        // Press Enter on the form as fallback
        await form.press('Enter')
      }
      return `已提交表单：${selector}`
    })

    updateActionTime(sessionId)
    return result
  }
}

// ── Export ───────────────────────────────────────────────────────

export const browserService = {
  getTools(sessionId: string): StructuredTool[] {
    // Bind sessionId into each tool so the LLM doesn't need to provide it
    return [
      new OpenUrlTool(),
      new NavigateToTool(),
      new ClickSelectorTool(),
      new TypeTextTool(),
      new ExtractTextTool(),
      new SubmitFormTool(),
      new GetCurrentUrlTool(),
    ]
  },

  async launchBrowser(sessionId: string): Promise<void> {
    const result = await ensureBrowser(sessionId)
    if (typeof result === 'string') {
      throw new Error(result)
    }
  },

  async closeBrowser(sessionId: string): Promise<void> {
    closeBrowserInternal(sessionId)
  },

  isActive(sessionId: string): boolean {
    return instances.has(sessionId)
  },

  getMemoryUsage(): number {
    return process.memoryUsage().heapUsed
  },
}
