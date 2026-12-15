/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */
/** 在选中构件上方呈现对象或网格操作，保持两种菜单的布局与焦点连续 */

import { Button } from '@gl/ui-web/components/button'
import { type ReactNode, useLayoutEffect, useRef } from 'react'
import type { useToolSession } from '../tools/use-tool-session'

interface NodeAction {
  id: string
  label: string
  icon: ReactNode
  run: () => void
}

/* 显示宿主提供的 actions，editing 接管网格工具，inline 表示由外层视口计算整个菜单的位置 */
export function NodeActionMenu({
  actions,
  inline = false,
  editing,
}: {
  actions: readonly NodeAction[]
  inline?: boolean
  editing?: Pick<ReturnType<typeof useToolSession>, 'mesh' | 'changeMeshMode' | 'finishMeshEdit'>
}) {
  const menu = useRef<HTMLDivElement>(null)
  const mesh = editing?.mesh
  const previous = useRef(!!mesh)
  useLayoutEffect(
    /* 只在切换菜单时转移焦点，不因悬停或组件选择抢焦点 */
    () => {
      if (previous.current === !!mesh) return
      previous.current = !!mesh
      menu.current
        ?.querySelector<HTMLButtonElement>(
          mesh ? '[aria-pressed="true"]' : '[data-action="edit-mesh"]',
        )
        ?.focus({ preventScroll: true })
    },
    [!!mesh],
  )
  return (
    <div
      ref={menu}
      role="group"
      aria-label={mesh ? '网格操作' : '构件操作'}
      data-mesh-target={mesh?.nodeId}
      data-mesh-selected={mesh?.selected}
      data-mesh-hovered={mesh?.hover?.id}
      className={`relative flex items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 text-popover-foreground shadow-md ${
        inline ? '' : '-top-2 -translate-y-1/2'
      }`}
    >
      {mesh && editing ? (
        <>
          {(['vertex', 'edge', 'face'] as const).map(
            /* mode 对应共享会话中的组件选择方式 */
            (mode) => (
              /* 选择组件种类，不自动选中任何组件 */
              <Button
                type="button"
                key={mode}
                aria-pressed={mesh.mode === mode}
                variant={mesh.mode === mode ? 'default' : 'ghost'}
                size="icon"
                className="size-8 cursor-pointer"
                onClick={/* 切换当前选择方式 */ () => editing.changeMeshMode(mode)}
              >
                {{ vertex: '点', edge: '边', face: '面' }[mode]}
              </Button>
            ),
          )}
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
          {/* 结束网格编辑，回到整件操作 */}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 cursor-pointer"
            title="完成网格编辑"
            aria-label="完成网格编辑"
            onClick={editing.finishMeshEdit}
          >
            {/* 确认退出图标 */}
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m4 12 5 5L20 6" />
            </svg>
          </Button>
        </>
      ) : (
        actions.map(
          /* 根据动作 id 保持对应按钮的身份和可读名称 */
          ({ id, label, icon, run }) => (
            /* 视口内选中构件的操作按钮 */
            <Button
              key={id}
              data-action={id}
              type="button"
              variant="ghost"
              size="icon"
              aria-label={label}
              title={label}
              className="size-8 cursor-pointer"
              onClick={run}
            >
              {icon}
            </Button>
          ),
        )
      )}
    </div>
  )
}
