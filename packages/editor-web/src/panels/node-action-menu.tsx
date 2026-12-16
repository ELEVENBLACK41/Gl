/** 在视口锚点展示插件动作，菜单切换时保留键盘入口 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { Button } from '@gl/ui-web/components/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@gl/ui-web/components/tooltip'
import { Fragment, useLayoutEffect, useRef } from 'react'
import type { ActionView, NodeAction } from '../selection/node-actions'

export interface NodeMenu {
  label: string
  feedback?: string | null
  invalid?: boolean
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
    /* 三维浮层具有独立 React 根，两个视口各自提供提示上下文 */
    <TooltipProvider delayDuration={240} disableHoverableContent>
      {/* 操作栏保持原有定位和焦点管理 */}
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
              {/* 同一动作的图标和提示共用一个触发器 */}
              <Tooltip>
                {/* 直接使用现有按钮，避免嵌套交互元素 */}
                <TooltipTrigger asChild>
                  {/* 保留中文无障碍名称，禁用时仍可查看原因 */}
                  <Button
                    type="button"
                    data-action={action.id}
                    aria-label={action.label}
                    aria-pressed={action.pressed}
                    aria-disabled={!!action.disabledReason || undefined}
                    variant={action.pressed ? 'default' : 'ghost'}
                    size="icon"
                    className="size-8 cursor-pointer aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                    onClick={
                      /* 仅显式要求切换视口的动作才改变布局 */ () => {
                        if (action.disabledReason) return
                        if (action.openView && action.openView !== view) openView(action.openView)
                        action.run()
                      }
                    }
                  >
                    {action.icon}
                  </Button>
                </TooltipTrigger>
                {/* 缺少专用提示的第三方动作沿用自身名称 */}
                {/* 快速切回同一按钮时立即卸载旧提示，避免退场中的监听关闭新提示 */}
                <TooltipContent
                  side="top"
                  sideOffset={6}
                  className="pointer-events-none data-[state=closed]:animate-none!"
                >
                  {action.disabledReason ?? action.tooltip ?? action.label}
                </TooltipContent>
              </Tooltip>
            </Fragment>
          ),
        )}
        {/* 跟随操作栏的提示不参与菜单测量，鼠标可穿透到下方的网格 */}
        {menu.feedback && (
          <p
            role="status"
            className={`pointer-events-none absolute top-full left-1/2 mt-1 w-max -translate-x-1/2 whitespace-nowrap rounded-full border border-border/50 bg-background/90 px-3 py-1 text-center text-[10px] font-medium tabular-nums shadow-sm backdrop-blur-md ${
              menu.invalid ? 'text-destructive' : 'text-muted-foreground'
            }`}
          >
            {menu.feedback}
          </p>
        )}
      </div>
    </TooltipProvider>
  )
}
