/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */
// NodeActionMenu：在选中构件上方呈现的工具按钮

import { Button } from '@gl/ui-web/components/button'
import type { ReactNode } from 'react'

interface NodeAction {
  id: string
  label: string
  icon: ReactNode
  run: () => void
}

/* 在选中构件上方呈现宿主提供的 actions，每个动作负责启动自己的工具 */
export function NodeActionMenu({ actions }: { actions: readonly NodeAction[] }) {
  return (
    <div
      role="group"
      aria-label="构件操作"
      className="relative -top-2 flex -translate-y-1/2 items-center gap-0.5 rounded-lg border border-border bg-popover p-0.5 text-popover-foreground shadow-md"
    >
      {actions.map(
        /* 根据动作 id 保持对应按钮的身份和可读名称 */
        ({ id, label, icon, run }) => (
          /* 视口内选中构件的操作按钮 */
          <Button
            key={id}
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
      )}
    </div>
  )
}
