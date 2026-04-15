import { settingService } from '../domain/setting/setting.service.js'

function isEnabled(): boolean {
  return settingService.get('debug_logging') === 'true'
}

function timestamp(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 23)
}

function fmt(prefix: string): string {
  return `\x1b[36m[DEBUG ${timestamp()}] [${prefix}]\x1b[0m`
}

/** Print debug log only when debug_logging setting is enabled */
export function debugLog(prefix: string, message: string, data?: unknown): void {
  if (!isEnabled()) return
  if (data !== undefined) {
    console.log(fmt(prefix), message, JSON.stringify(data, null, 2))
  } else {
    console.log(fmt(prefix), message)
  }
}
