import { Embeddings } from '@langchain/core/embeddings'
import path from 'path'
import os from 'os'
import fs from 'fs'

const DATA_DIR = process.env.DATA_DIR ?? path.join(os.homedir(), '.ai-agent')

export class LocalEmbeddings extends Embeddings {
  private modelName: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private _pipe: any | null = null

  constructor(modelName = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2') {
    super({})
    this.modelName = modelName
  }

  private async getPipeline() {
    if (this._pipe) return this._pipe

    const modelsDir = path.join(DATA_DIR, 'models')
    const cacheDir = path.join(DATA_DIR, 'models', '.cache')
    const localModelPath = path.join(modelsDir, this.modelName)
    const { pipeline, env } = await import('@huggingface/transformers')

    // Configure transformers.js v3 env (v3 ignores cache_dir/HF_ENDPOINT params)
    env.localModelPath = modelsDir
    env.cacheDir = cacheDir

    // If the model directory already exists, load from local cache without any network request
    if (fs.existsSync(localModelPath)) {
      try {
        env.allowRemoteModels = false
        this._pipe = await pipeline('feature-extraction', this.modelName, {
          dtype: 'q8',
        })
        console.log(`[embeddings] model loaded from local cache: ${localModelPath}`)
        return this._pipe
      } catch (err) {
        console.warn(`[embeddings] local cache load failed, will try downloading:`, (err as Error).message)
        this._pipe = null
      }
    }

    // Try downloading from mirrors
    env.allowRemoteModels = true
    const mirrors = process.env.HF_ENDPOINT
      ? [process.env.HF_ENDPOINT]
      : ['https://hf-mirror.com/', 'https://huggingface.co/']

    console.log(`[embeddings] local model not found, starting download from mirrors: ${mirrors.join(', ')}`)

    let lastErr: unknown
    for (const mirror of mirrors) {
      env.remoteHost = mirror
      console.log(`[embeddings] trying mirror: ${mirror}`)
      try {
        this._pipe = await pipeline('feature-extraction', this.modelName, {
          dtype: 'q8',
        })
        console.log(`[embeddings] model downloaded and loaded successfully via ${mirror}`)
        return this._pipe
      } catch (err) {
        console.warn(`[embeddings] mirror ${mirror} failed:`, (err as Error).message)
        lastErr = err
        this._pipe = null
      }
    }

    throw new Error(
      `嵌入模型下载失败（已尝试 ${mirrors.length} 个源：${mirrors.join(', ')}）。` +
      `请检查网络连接，或在启动前设置环境变量 HF_ENDPOINT 指向可访问的镜像地址。` +
      `\n原因：${(lastErr as Error)?.message}`
    )
  }

  async embedDocuments(texts: string[], batchSize = 16): Promise<number[][]> {
    if (texts.length === 0) return []
    
    const pipe = await this.getPipeline()
    const results: number[][] = []
    const startTime = Date.now()
    
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize)
      
      const batchResults = await Promise.allSettled(
        batch.map(async (text) => {
          const output = await pipe(text, { pooling: 'mean', normalize: true })
          return Array.from(output.data as Float32Array)
        })
      )
      
      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value)
        } else {
          console.warn(`[embeddings] failed to embed text:`, result.reason)
          throw new Error(`Embedding failed: ${result.reason}`)
        }
      }
      
      if (texts.length > batchSize) {
        const progress = Math.min(i + batchSize, texts.length)
        console.log(`[embeddings] batch progress: ${progress}/${texts.length}`)
      }
    }
    
    const elapsed = Date.now() - startTime
    console.log(`[embeddings] embedded ${texts.length} texts in ${elapsed}ms (${(elapsed / texts.length).toFixed(1)}ms/text)`)
    
    return results
  }

  async embedQuery(text: string): Promise<number[]> {
    const pipe = await this.getPipeline()
    const output = await pipe(text, { pooling: 'mean', normalize: true })
    return Array.from(output.data as Float32Array)
  }
}

// Singleton per model name
const _embedders = new Map<string, LocalEmbeddings>()

export function getEmbedder(modelName = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2'): LocalEmbeddings {
  if (!_embedders.has(modelName)) {
    _embedders.set(modelName, new LocalEmbeddings(modelName))
  }
  return _embedders.get(modelName)!
}

export function resetEmbedder(modelName?: string): void {
  if (modelName) {
    _embedders.delete(modelName)
  } else {
    _embedders.clear()
  }
}
