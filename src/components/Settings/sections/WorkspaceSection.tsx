import { SandboxSettings } from '../../Sandbox/SandboxSettings'

export function WorkspaceSection() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="px-8 pt-8 pb-4">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-1">工作区</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">配置文件、网络和搜索权限</p>
      </div>
      <SandboxSettings />
    </div>
  )
}
