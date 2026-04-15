import { createCipheriv, createDecipheriv, randomBytes } from 'crypto'

const KEY = Buffer.from(
  process.env.ENCRYPTION_KEY ?? 'ai-agent-default-key-32bytes!!!!!',
  'utf8'
).subarray(0, 32)

const ALGO = 'aes-256-gcm'

export function encrypt(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGO, KEY, iv)
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, encrypted]).toString('base64')
}

export function decrypt(ciphertext: string): string {
  try {
    const buf = Buffer.from(ciphertext, 'base64')
    const iv = buf.subarray(0, 12)
    const tag = buf.subarray(12, 28)
    const encrypted = buf.subarray(28)
    const decipher = createDecipheriv(ALGO, KEY, iv)
    decipher.setAuthTag(tag)
    return decipher.update(encrypted) + decipher.final('utf8')
  } catch {
    return ciphertext
  }
}
