import { settingService } from '../setting/setting.service.js'
import path from 'path'
import fs from 'fs'
import { URL } from 'url'

const FILE_PERMISSIONS_KEY = 'file_permissions'
const DOMAIN_PERMISSIONS_KEY = 'domain_permissions'
const APP_PERMISSIONS_KEY = 'app_permissions'

function getJsonArray(key: string): string[] {
  const raw = settingService.get(key)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function setJsonArray(key: string, arr: string[]): void {
  settingService.set(key, JSON.stringify(arr))
}

// In-memory session workDirs — not persisted, cleared when the request ends
const activeSessionWorkDirs = new Map<string, string>()

export const sandboxService = {
  // ── Session-scoped workDir (in-memory only) ───────────────────

  setActiveWorkDir(sessionId: string, workDir: string): void {
    activeSessionWorkDirs.set(sessionId, path.resolve(workDir))
  },

  clearActiveWorkDir(sessionId: string): void {
    activeSessionWorkDirs.delete(sessionId)
  },

  // ── File permissions ──────────────────────────────────────────

  getFilePermissions(): string[] {
    return getJsonArray(FILE_PERMISSIONS_KEY)
  },

  addFilePermission(folderPath: string): void {
    const perms = getJsonArray(FILE_PERMISSIONS_KEY)
    const resolved = path.resolve(folderPath)
    if (!perms.includes(resolved)) {
      perms.push(resolved)
      setJsonArray(FILE_PERMISSIONS_KEY, perms)
    }
  },

  removeFilePermission(folderPath: string): void {
    const resolved = path.resolve(folderPath)
    const perms = getJsonArray(FILE_PERMISSIONS_KEY).filter(p => p !== resolved)
    setJsonArray(FILE_PERMISSIONS_KEY, perms)
  },

  checkFilePath(targetPath: string): { allowed: boolean; message?: string } {
    const resolved = path.resolve(targetPath)

    // Check in-memory session workDirs first (not persisted)
    for (const activeWorkDir of activeSessionWorkDirs.values()) {
      if (resolved === activeWorkDir || resolved.startsWith(activeWorkDir + path.sep)) {
        return { allowed: true }
      }
    }

    // Fall back to persistent global permissions
    const authorizedPaths = getJsonArray(FILE_PERMISSIONS_KEY)

    console.log(`[sandbox] checkFilePath: target="${resolved}", authorized=${JSON.stringify(authorizedPaths)}`)

    for (const authorized of authorizedPaths) {
      const resolvedAuth = path.resolve(authorized)
      if (resolved === resolvedAuth || resolved.startsWith(resolvedAuth + path.sep)) {
        return { allowed: true }
      }
    }

    return { allowed: false, message: `路径未授权：${resolved}。已授权路径：${authorizedPaths.join(', ') || '(无)'}` }
  },

  // ── Domain permissions ────────────────────────────────────────

  getDomainPermissions(): string[] {
    return getJsonArray(DOMAIN_PERMISSIONS_KEY)
  },

  addDomainPermission(domain: string): void {
    const perms = getJsonArray(DOMAIN_PERMISSIONS_KEY)
    const normalized = domain.toLowerCase()
    if (!perms.includes(normalized)) {
      perms.push(normalized)
      setJsonArray(DOMAIN_PERMISSIONS_KEY, perms)
    }
  },

  removeDomainPermission(domain: string): void {
    const normalized = domain.toLowerCase()
    const perms = getJsonArray(DOMAIN_PERMISSIONS_KEY).filter(d => d !== normalized)
    setJsonArray(DOMAIN_PERMISSIONS_KEY, perms)
  },

  checkDomain(url: string): { allowed: boolean; needsConfirmation?: boolean; domain?: string } {
    let hostname: string
    try {
      const parsed = new URL(url)
      hostname = parsed.hostname.toLowerCase()
    } catch {
      return { allowed: false, needsConfirmation: true, domain: url }
    }

    const authorizedDomains = getJsonArray(DOMAIN_PERMISSIONS_KEY)

    for (const authorized of authorizedDomains) {
      const normalizedAuth = authorized.toLowerCase()
      // Exact match or subdomain match (e.g., "www.taobao.com" matches "taobao.com")
      if (hostname === normalizedAuth || hostname.endsWith('.' + normalizedAuth)) {
        return { allowed: true }
      }
    }

    return { allowed: false, needsConfirmation: true, domain: hostname }
  },

  // ── App permissions ───────────────────────────────────────────

  getAppPermissions(): string[] {
    return getJsonArray(APP_PERMISSIONS_KEY)
  },

  addAppPermission(appName: string): void {
    const perms = getJsonArray(APP_PERMISSIONS_KEY)
    if (!perms.includes(appName)) {
      perms.push(appName)
      setJsonArray(APP_PERMISSIONS_KEY, perms)
    }
  },

  removeAppPermission(appName: string): void {
    const perms = getJsonArray(APP_PERMISSIONS_KEY).filter(a => a !== appName)
    setJsonArray(APP_PERMISSIONS_KEY, perms)
  },

  checkApp(appName: string): boolean {
    const perms = getJsonArray(APP_PERMISSIONS_KEY)
    return perms.includes(appName)
  },

  // ── OS-level path accessibility pre-check ─────────────────────

  checkPathAccessibility(targetPath: string): { accessible: boolean; message?: string } {
    try {
      fs.accessSync(targetPath, fs.constants.R_OK | fs.constants.W_OK)
      return { accessible: true }
    } catch {
      return { accessible: false, message: '系统权限不足，请以管理员身份运行或检查文件夹所有者' }
    }
  },
}
