import { useEffect } from 'react'
import { useConfigStore } from '../stores/configStore'
import { useFloatStore } from '../stores/floatStore'
import { FloatModelSelect } from './FloatModelSelect'
import { FloatChatArea } from './FloatChatArea'
import { FloatActionBar } from './FloatActionBar'

export default function FloatApp() {
  const { loadConfigs } = useConfigStore()
  const { loadLastConfig } = useFloatStore()

  useEffect(() => {
    loadConfigs().then(() => {
      loadLastConfig(useConfigStore.getState().configs)
    })
  }, [])

  return (
    // 毛玻璃背景 + 圆角 + 无标题栏拖拽区域
    <div
      className="relative flex flex-col h-screen p-3 gap-2 bg-white/80 dark:bg-slate-900/85 backdrop-blur-xl rounded-2xl overflow-hidden select-none"
      style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
    >
      {/* 可交互区域取消拖拽 */}
      <div
        className="flex flex-col gap-2 flex-1 min-h-0"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
        {/* 顶部：标题 + 模型选择 */}
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex-shrink-0">
            快速问答
          </span>
          <div className="flex-1">
            <FloatModelSelect />
          </div>
        </div>

        {/* 中部：输入 + 回复 */}
        <FloatChatArea />

        {/* 底部：操作栏 */}
        <FloatActionBar />
      </div>
    </div>
  )
}
