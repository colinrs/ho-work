import { StructuredTool } from '@langchain/core/tools'
import { z } from 'zod'
import { settingService } from '../setting/setting.service.js'
import { decrypt } from '../../shared/crypto.js'

const MAX_RESULTS = 10
const CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

interface CacheEntry {
  results: SearchResult[]
  expiresAt: number
}

const searchCache = new Map<string, CacheEntry>()

function getCached(key: string): SearchResult[] | null {
  const entry = searchCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    searchCache.delete(key)
    return null
  }
  return entry.results
}

function setCache(key: string, results: SearchResult[]): void {
  searchCache.set(key, { results, expiresAt: Date.now() + CACHE_TTL_MS })
}

const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
]

function randomUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]
}

interface SearchResult {
  title: string
  snippet: string
  url: string
}

async function fetchDuckDuckGo(query: string): Promise<SearchResult[]> {
  const fetchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`
  const resp = await fetch(fetchUrl, {
    headers: {
      'User-Agent': randomUserAgent(),
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
    },
    signal: AbortSignal.timeout(15000),
  })
  if (!resp.ok) throw new Error(`DuckDuckGo HTTP ${resp.status}`)

  const html = await resp.text()
  // Dynamic import — avoids startup cost; node-html-parser is an optional dep
  const { parse } = await import('node-html-parser')
  const root = parse(html)

  const results: SearchResult[] = []
  for (const el of root.querySelectorAll('.result__body')) {
    const titleEl = el.querySelector('.result__a')
    const snippetEl = el.querySelector('.result__snippet')
    const title = titleEl?.text.trim() ?? ''
    const snippet = snippetEl?.text.trim() ?? ''
    // Prefer the actual href for the URL (full URL), fall back to display URL text
    const url = titleEl?.getAttribute('href') ?? el.querySelector('.result__url')?.text.trim() ?? ''
    if (title || url) results.push({ title, snippet, url })
    if (results.length >= MAX_RESULTS) break
  }
  return results
}

async function fetchSearXNG(query: string): Promise<SearchResult[]> {
  const fetchUrl = `https://searx.be/search?q=${encodeURIComponent(query)}&format=json`
  const resp = await fetch(fetchUrl, {
    headers: { 'User-Agent': randomUserAgent() },
    signal: AbortSignal.timeout(10000),
  })
  if (!resp.ok) throw new Error(`SearXNG HTTP ${resp.status}`)
  const data = await resp.json() as { results?: unknown[] }
  return ((data.results ?? []) as Record<string, unknown>[]).slice(0, MAX_RESULTS).map((r) => ({
    title: String(r['title'] ?? ''),
    snippet: String(r['content'] ?? r['snippet'] ?? ''),
    url: String(r['url'] ?? ''),
  }))
}

class SearchWebTool extends StructuredTool {
  name = 'search_web'
  description = '使用搜索引擎搜索网页信息，返回标题、摘要和链接'
  schema = z.object({
    query: z.string().describe('搜索关键词，支持搜索操作符如 site:reddit.com'),
  })

  async _call({ query }: z.infer<typeof this.schema>): Promise<string> {
    const provider = settingService.get('search_provider') ?? 'duckduckgo'
    const cacheKey = `${provider}:${query}`

    const cached = getCached(cacheKey)
    if (cached) {
      console.log(`[search] cache hit for "${query}"`)
      return JSON.stringify(cached, null, 2)
    }

    try {
      let results: SearchResult[] = []

      switch (provider) {
        case 'duckduckgo': {
          // No API key required — try DuckDuckGo first, fall back to SearXNG
          try {
            results = await fetchDuckDuckGo(query)
          } catch (err) {
            console.warn('[search] DuckDuckGo failed, trying SearXNG fallback:', err)
            try {
              results = await fetchSearXNG(query)
            } catch {
              return '搜索暂时受限，请稍后重试'
            }
          }
          // Also try SearXNG if DuckDuckGo returned no results
          if (results.length === 0) {
            try {
              results = await fetchSearXNG(query)
            } catch { /* keep empty */ }
          }
          break
        }

        case 'tavily': {
          const encryptedKey = settingService.get('search_api_key') ?? ''
          if (!encryptedKey) return '未配置 Tavily API Key，请在设置中添加，或切换为 DuckDuckGo 免费搜索'
          let apiKey = ''
          try { apiKey = decrypt(encryptedKey) } catch { return '搜索 API Key 解密失败，请在设置中重新配置' }
          const resp = await fetch('https://api.tavily.com/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ api_key: apiKey, query, max_results: MAX_RESULTS, include_answer: false }),
          })
          const data = await resp.json() as { results?: Record<string, unknown>[] }
          results = (data.results ?? []).slice(0, MAX_RESULTS).map((r) => ({
            title: String(r['title'] ?? ''),
            snippet: String(r['content'] ?? r['snippet'] ?? ''),
            url: String(r['url'] ?? ''),
          }))
          break
        }

        case 'serper': {
          const encryptedKey = settingService.get('search_api_key') ?? ''
          if (!encryptedKey) return '未配置 Serper API Key，请在设置中添加，或切换为 DuckDuckGo 免费搜索'
          let apiKey = ''
          try { apiKey = decrypt(encryptedKey) } catch { return '搜索 API Key 解密失败，请在设置中重新配置' }
          const resp = await fetch('https://google.serper.dev/search', {
            method: 'POST',
            headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ q: query, num: MAX_RESULTS }),
          })
          const data = await resp.json() as { organic?: Record<string, unknown>[] }
          results = (data.organic ?? []).slice(0, MAX_RESULTS).map((r) => ({
            title: String(r['title'] ?? ''),
            snippet: String(r['snippet'] ?? ''),
            url: String(r['link'] ?? ''),
          }))
          break
        }

        default:
          return `不支持的搜索引擎：${provider}`
      }

      if (results.length === 0) return '未找到相关搜索结果'
      setCache(cacheKey, results)
      return JSON.stringify(results, null, 2)
    } catch (err: unknown) {
      return `搜索失败：${err instanceof Error ? err.message : String(err)}`
    }
  }
}

export const webSearchService = {
  getTools(): StructuredTool[] {
    return [new SearchWebTool()]
  },

  purgeExpiredCache(): void {
    const now = Date.now()
    for (const [key, entry] of searchCache) {
      if (now > entry.expiresAt) searchCache.delete(key)
    }
    console.log(`[search] cache purge complete, ${searchCache.size} entries remaining`)
  },
}
