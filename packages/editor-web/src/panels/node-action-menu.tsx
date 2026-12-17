/** 在视口锚点展示插件动作，菜单切换时保留键盘入口 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */

import { ChevronDownIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@gl/ui-web/components/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@gl/ui-web/components/tooltip'
import {
  Fragment,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { ActionView, NodeAction } from '../selection/node-actions'

export interface NodeMenu {
  label: string
  feedback?: string | null
  invalid?: boolean
  feedbackSource?: {
    subscribe: (notify: () => void) => () => void
    getSnapshot: () => { feedback: string; invalid: boolean }
  }
  actions: readonly NodeAction[]
  attributes?: Record<`data-${string}`, string | null | undefined>
  focusAction?: string
  focusOnMount?: boolean
}

/** source 提供本次手势的提示和错误状态，数值变化不重建菜单按钮与快捷键 */
function MeshFeedback({ source }: { source: NonNullable<NodeMenu['feedbackSource']> }) {
  const { feedback, invalid } = useSyncExternalStore(
    source.subscribe,
    source.getSnapshot,
    source.getSnapshot,
  )
  return <span className={invalid ? 'text-destructive' : undefined}>{feedback}</span>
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
  const [operationsOpen, setOperationsOpen] = useState(false)
  const previous = useRef(menu.focusOnMount ? null : menu.label)
  const operations = menu.actions.filter(
    /* action 由当前视口的插件提供 */ (action) => action.operation,
  )

  /* action 来自按钮、菜单或快捷键，切换视口和执行条件共用一处 */
  function run(action: NodeAction) {
    if (action.disabledReason) return
    if (action.openView && action.openView !== view) openView(action.openView)
    action.run()
  }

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
          (action) => {
            if (action.operation) {
              if (action !== operations[0]) return null
              return (
                /* 整组命令共用第一个命令的位置 */
                <OperationMenu
                  key={action.id}
                  operations={operations}
                  run={run}
                  open={operationsOpen}
                  onOpenChange={setOperationsOpen}
                />
              )
            }
            return (
              /* 分隔线与按钮跟随同一动作 */
              <Fragment key={action.id}>
                {action.separator && (
                  <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
                )}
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
                      onClick={/* 仅显式要求切换视口的动作才改变布局 */ () => run(action)}
                    >
                      {action.icon}
                    </Button>
                  </TooltipTrigger>
                  {/* 缺少专用提示的第三方动作沿用自身名称 */}
                  {/* 快速切回同一按钮时立即卸载旧提示，避免退场中的监听关闭新提示 */}
                  {!operationsOpen && (
                    <TooltipContent
                      side="top"
                      sideOffset={6}
                      className="pointer-events-none data-[state=closed]:animate-none!"
                    >
                      {action.disabledReason ?? action.tooltip ?? action.label}
                    </TooltipContent>
                  )}
                </Tooltip>
              </Fragment>
            )
          },
        )}
        {/* 跟随操作栏的提示不参与菜单测量，鼠标可穿透到下方的网格 */}
        {(menu.feedbackSource || menu.feedback) && (
          <p
            role="status"
            className={`pointer-events-none absolute top-full left-1/2 mt-1 w-max -translate-x-1/2 whitespace-nowrap rounded-full border border-border/50 bg-background/90 px-3 py-1 text-center text-[10px] font-medium tabular-nums shadow-sm backdrop-blur-md ${
              menu.invalid ? 'text-destructive' : 'text-muted-foreground'
            }`}
          >
            {menu.feedbackSource ? (
              /** 仅提示内容订阅当前构件的实时预览 */
              <MeshFeedback source={menu.feedbackSource} />
            ) : (
              menu.feedback
            )}
          </p>
        )}
      </div>
    </TooltipProvider>
  )
}

/* operations 为可见命令，run 执行动作，open 和 onOpenChange 协调菜单与按钮提示的显示 */
function OperationMenu({
  operations,
  run,
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  operations: readonly NodeAction[]
  run: (action: NodeAction) => void
}) {
  /* event 只接受没有组合键的首次字母按下 */
  const shortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      open ||
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    )
      return
    const target = event.target
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        target.closest('input, textarea, select, [role="menu"], [role="dialog"], [role="listbox"]'))
    )
      return
    const action = operations.find(
      /* item 的快捷键同时显示在菜单右侧 */
      (item) => item.operation?.shortcut === event.key.toUpperCase(),
    )
    if (!action || action.disabledReason) return
    event.preventDefault()
    run(action)
  })
  useLayoutEffect(
    /* 操作组只注册一次，快捷键始终读取当前选择的命令 */
    () => {
      window.addEventListener('keydown', shortcut)
      /* 操作组卸载后释放键盘入口 */
      return () => window.removeEventListener('keydown', shortcut)
    },
    [],
  )
  return (
    <>
      {operations[0]?.separator && <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />}
      {/* 关闭菜单后继续接收场景输入 */}
      <DropdownMenu modal={false} open={open} onOpenChange={onOpenChange}>
        {/* 使用现有操作栏按钮作为触发器 */}
        <DropdownMenuTrigger asChild>
          {/* 点线面共用一个命令入口 */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="gap-1 px-2 text-muted-foreground"
          >
            Operations
            {/* 下拉指示 */}
            <ChevronDownIcon aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        {/* Esc 只关闭当前菜单，不清除网格选择 */}
        <DropdownMenuContent
          onEscapeKeyDown={/* event 由 Radix 捕获 */ (event) => event.stopPropagation()}
        >
          {operations.map(
            /* item 复用插件提供的图标、禁用原因和命令 */
            (item) => (
              <DropdownMenuItem
                key={item.id}
                disabled={!!item.disabledReason}
                title={item.disabledReason}
                aria-keyshortcuts={item.operation?.shortcut}
                onSelect={/* 键盘和鼠标执行同一项 */ () => run(item)}
              >
                {item.icon}
                {item.label}
                <kbd aria-hidden="true" className="ml-auto text-xs text-muted-foreground">
                  {item.operation?.shortcut}
                </kbd>
              </DropdownMenuItem>
            ),
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
