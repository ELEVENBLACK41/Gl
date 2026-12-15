/** 在视口锚点展示插件动作，菜单切换时保留键盘入口 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { Button } from '@gl/ui-web/components/button'
import { Fragment, useLayoutEffect, useRef } from 'react'
import type { ActionView, NodeAction } from '../selection/node-actions'

export interface NodeMenu {
  label: string
  actions: readonly NodeAction[]
  attributes?: Record<`data-${string}`, string | null | undefined>
  focusAction?: string
  focusOnMount?: boolean
}

/* menu 是本次选择的操作集，view 决定平面或三维布局，openView 在动作执行前切换工作视口 */
export function NodeActionMenu({
  menu,
  view,
  openView,
}: {
  menu: NodeMenu
  view: ActionView
  openView: (view: ActionView) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const previous = useRef(menu.focusOnMount ? null : menu.label)
  useLayoutEffect(
    /* 仅在菜单切换时恢复焦点，避免悬停和按下状态变化抢焦点 */
    () => {
      if (previous.current === menu.label || !menu.focusAction) return
      const button = root.current?.querySelector<HTMLButtonElement>(
        `[data-action="${CSS.escape(menu.focusAction)}"]`,
      )
      if (!button) return
      /* 三维浮层初次挂载时尚未投影，等待可见后再接收键盘焦点 */
      function focus() {
        if (!button?.getClientRects().length) return
        previous.current = menu.label
        button.focus({ preventScroll: true })
        observer.disconnect()
      }
      const observer = new ResizeObserver(focus)
      observer.observe(button)
      focus()
      /* 菜单卸载时不能再向旧按钮转移焦点 */
      return () => observer.disconnect()
    },
    [menu.label, menu.focusAction],
  )
  return (
    <div
      ref={root}
      role="group"
      aria-label={menu.label}
      {...menu.attributes}
      className="relative flex w-max items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 text-popover-foreground shadow-md"
    >
      {menu.actions.map(
        /* action 的 ID 在本菜单内唯一 */
        (action) => (
          /* 分隔线与按钮跟随同一动作 */
          <Fragment key={action.id}>
            {action.separator && <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />}
            {/* 复用基础按钮的键盘和禁用语义 */}
            <Button
              type="button"
              data-action={action.id}
              aria-label={action.label}
              aria-pressed={action.pressed}
              title={action.disabledReason ?? action.label}
              disabled={!!action.disabledReason}
              variant={action.pressed ? 'default' : 'ghost'}
              size="icon"
              className="size-8 cursor-pointer"
              onClick={
                /* 仅显式要求切换视口的动作才改变布局 */ () => {
                  if (action.openView && action.openView !== view) openView(action.openView)
                  action.run()
                }
              }
            >
              {action.icon}
            </Button>
          </Fragment>
        ),
      )}
    </div>
  )
}
