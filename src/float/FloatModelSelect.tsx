import { useEffect } from 'react'
import { useConfigStore } from '../stores/configStore'
import { useFloatStore } from '../stores/floatStore'

export function FloatModelSelect() {
  const { configs, loadConfigs } = useConfigStore()
  const { selectedConfigId, setSelectedConfig, loadLastConfig } = useFloatStore()

  useEffect(() => {
    loadConfigs().then(() => {
      loadLastConfig(useConfigStore.getState().configs)
    })
  }, [])

  if (configs.length === 0) return null

  return (
    <select
      value={selectedConfigId ?? ''}
      onChange={(e) => setSelectedConfig(e.target.value)}
      className="w-full text-xs px-2 py-1.5 bg-white/60 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-lg text-slate-600 dark:text-slate-300 outline-none cursor-pointer focus:border-blue-400 dark:focus:border-blue-500 transition-colors"
    >
      {configs.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({c.model})
        </option>
      ))}
    </select>
  )
}
