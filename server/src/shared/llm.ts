import { ChatOpenAI } from '@langchain/openai'
import { configRepository } from '../domain/config/config.repository.js'

export interface LlmOverrides {
  maxTokens?: number
  temperature?: number
}

/**
 * Creates a ChatOpenAI instance using the default model config.
 * Returns null if no config is available — safe for background tasks that must not crash.
 */
export function createDefaultLlm(overrides?: LlmOverrides): ChatOpenAI | null {
  try {
    const configs = configRepository.findAll()
    const cfg = configs.find(c => c.isDefault) ?? configs[0]
    if (!cfg) return null
    return new ChatOpenAI({
      apiKey: cfg.apiKey,
      model: cfg.model,
      maxTokens: overrides?.maxTokens ?? (cfg.maxTokens > 0 ? cfg.maxTokens : undefined),
      temperature: overrides?.temperature ?? cfg.temperature,
      configuration: { baseURL: cfg.baseUrl },
    })
  } catch {
    return null
  }
}

/**
 * Creates a ChatOpenAI instance and throws if no config is available.
 * Use this in user-facing flows where a missing config should surface as an error.
 */
export function requireDefaultLlm(overrides?: LlmOverrides): ChatOpenAI {
  const configs = configRepository.findAll()
  const cfg = configs.find(c => c.isDefault) ?? configs[0]
  if (!cfg) throw new Error('没有可用的模型配置')
  return new ChatOpenAI({
    apiKey: cfg.apiKey,
    model: cfg.model,
    maxTokens: overrides?.maxTokens ?? (cfg.maxTokens > 0 ? cfg.maxTokens : undefined),
    temperature: overrides?.temperature ?? cfg.temperature,
    configuration: { baseURL: cfg.baseUrl },
  })
}
