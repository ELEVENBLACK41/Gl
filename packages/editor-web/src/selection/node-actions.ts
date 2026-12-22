/** 每个编辑器独立注册操作插件，按构件类型组合通用动作和专属动作 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import type { ReactNode } from 'react'

export type ActionView = '2d' | '3d'
export interface NodeAction {
  id: string
  label: string
  /* 允许显示提示与无障碍名称使用不同的语言 */
  tooltip?: string
  /* 声明后归入 Operations 菜单，快捷键与菜单项共用同一个动作 */
  operation?: { shortcut: string }
  icon: ReactNode
  pressed?: boolean
  disabledReason?: string
  separator?: boolean
  views?: readonly ActionView[]
  openView?: ActionView
  run: () => void
}

export interface NodeActionPolicy {
  /** 分屏优先指定侧，active 或未指定时跟随当前侧，专属动作通过 views 限制 */
  splitView?: ActionView | 'active'
  inheritActions?: boolean
}

export interface NodeActionPlugin<Context, Policy extends NodeActionPolicy = NodeActionPolicy> {
  id: string
  type?: string
  order?: number
  /* 默认只为对象操作栏贡献动作，特定编辑模式须显式声明 */
  modes?: readonly string[]
  policy?: Policy
  actions: (context: Context) => readonly NodeAction[]
}

/** menu 声明可用视口，active 跟随鼠标或键盘焦点，single 限定单视口 */
export function resolveActionView(
  menu: {
    splitView?: NodeActionPolicy['splitView']
    views: readonly ActionView[]
    actions: readonly NodeAction[]
  },
  active: ActionView | undefined,
  single?: ActionView,
) {
  const preferred =
    single ?? (menu.splitView === 'active' ? undefined : menu.splitView) ?? active ?? menu.views[0]
  if (!preferred) return
  const choices = single
    ? [single]
    : [preferred, ...menu.views.filter(/* 不重复检查偏好视口 */ (view) => view !== preferred)]
  for (const view of choices) {
    if (!menu.views.includes(view)) continue
    const actions = menu.actions.filter(
      /* 未指定入口视口的动作可以在任一可用侧展示 */
      (action) =>
        (!action.views || action.views.includes(view)) &&
        (!action.openView || menu.views.includes(action.openView)),
    )
    if (actions.length) return { view, actions }
  }
}

/* 按宿主提供的上下文和策略创建注册表，允许同类型追加动作，只有一个插件能声明选择策略 */
export function createNodeActionRegistry<
  Context extends { node: { type: string } },
  Policy extends NodeActionPolicy = NodeActionPolicy,
>() {
  type Plugin = NodeActionPlugin<Context, Policy>
  const plugins = new Map<string, Plugin>()
  const listeners = new Set<() => void>()
  let version = 0

  /* 仅在插件安装或卸载时通知宿主重新解析当前选择 */
  function publish() {
    version++
    for (const notify of listeners) notify()
  }

  /* plugin 不指定类型时贡献通用动作，返回的卸载函数只释放本次注册 */
  function register(plugin: Plugin) {
    if (plugins.has(plugin.id)) throw new Error(`重复的操作插件：${plugin.id}`)
    if (plugin.policy) {
      if (!plugin.type) throw new Error('选择策略必须指定节点类型')
      for (const item of plugins.values()) {
        if (item.type === plugin.type && item.policy)
          throw new Error(`重复的选择策略：${plugin.type}`)
      }
    }
    const entry = { ...plugin }
    plugins.set(entry.id, entry)
    publish()
    /* 多次卸载不能删除后续同名插件 */
    return () => {
      if (plugins.get(entry.id) !== entry) return
      plugins.delete(entry.id)
      publish()
    }
  }

  /* mode 指定当前操作模式，context 包含当前选中的正式节点与宿主命令，每次解析均使用本轮回调 */
  function resolve(context: Context, mode = 'object') {
    const type = context.node.type
    const entries = Array.from(plugins.values())
      .filter(
        /* plugin 仅在通用或匹配当前类型时参与 */
        (plugin) => plugin.type === undefined || plugin.type === type,
      )
      .sort(/* 同顺序的插件保留安装次序 */ (a, b) => (a.order ?? 0) - (b.order ?? 0))
    const policy = entries.find(/* 只有类型插件提供选择策略 */ (entry) => entry.policy)?.policy
    const actions: NodeAction[] = []
    const ids = new Set<string>()
    for (const entry of entries) {
      if (entry.type === undefined && policy?.inheritActions === false) continue
      if (entry.modes ? !entry.modes.includes(mode) : mode !== 'object') continue
      for (const action of entry.actions(context)) {
        if (ids.has(action.id)) throw new Error(`重复的节点动作：${action.id}`)
        ids.add(action.id)
        actions.push(action)
      }
    }
    return { policy, actions }
  }

  return {
    register,
    resolve,
    /* 返回稳定的变更序号，供 React 外部订阅 */
    getSnapshot: () => version,
    /* notify 由编辑器会话提供，卸载时移除订阅 */
    subscribe(notify: () => void) {
      listeners.add(notify)
      /* 只移除本次监听 */
      return () => {
        listeners.delete(notify)
      }
    },
  }
}
