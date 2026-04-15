import { configRepository } from './config.repository.js'
import type { ModelConfig } from './config.entity.js'

export interface TestResult {
  success: boolean
  latency?: number
  error?: string
}

export const configService = {
  getAll(): ModelConfig[] {
    return configRepository.findAll()
  },

  create(data: Omit<ModelConfig, 'id' | 'createdAt' | 'updatedAt'>): ModelConfig {
    return configRepository.create(data)
  },

  update(id: string, fields: Partial<Omit<ModelConfig, 'id' | 'createdAt' | 'updatedAt'>>): void {
    configRepository.update(id, fields)
  },

  delete(id: string): void {
    configRepository.delete(id)
  },

  async testConnection(apiKey: string, baseUrl: string, model: string): Promise<TestResult> {
    const start = Date.now()
    try {
      const resp = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 1, stream: false }),
        signal: AbortSignal.timeout(10000),
      })
      const latency = Date.now() - start
      if (resp.ok || resp.status === 400) return { success: true, latency }
      if (resp.status === 401) return { success: false, error: 'API Key 无效' }
      return { success: false, error: `HTTP ${resp.status}` }
    } catch (e: any) {
      return { success: false, error: e.message ?? '连接失败' }
    }
  },
}
