import { settingRepository } from './setting.repository.js'

export const settingService = {
  get(key: string): string | null {
    return settingRepository.get(key)
  },

  set(key: string, value: string): void {
    settingRepository.set(key, value)
  },

  getMany(keys: string[]): Record<string, string | null> {
    return settingRepository.getMany(keys)
  },
}
