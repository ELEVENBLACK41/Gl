/** 提供 Build 侧栏的绘制工具与构件摆放入口 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import { EditorSidebar, type PlacementNode } from '@gl/editor-web'
import { boxDefinition, createBoxNode } from '@gl/nodes'
import { BoxIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'

import type { ReactNode } from 'react'

/* Build 提供绘制工具的标识、画法、卡片外观与初始格距 */
export interface DrawTool {
  readonly id: string
  readonly shape: 'rectangle'
  readonly label: string
  readonly icon: ReactNode
  readonly gridStep: number
}

const rectangleTool: DrawTool = {
  id: 'wall.rectangle',
  shape: 'rectangle',
  label: 'Rectangle',
  gridStep: 0.25,
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="m2 8 7-5 13 3-6 6Zm4-1 10 2.5 2.4-2.3L9.6 5Z" />
      <path d="m2 9 14 4v7L2 16Z" opacity=".8" />
      <path d="m17 13 5-5v7l-5 5Z" opacity=".6" />
    </svg>
  ),
}

const toolCardClassName =
  'size-20 cursor-pointer flex-col gap-2 rounded-xl p-2 shadow-none hover:bg-primary/10 aria-pressed:ring-1 aria-pressed:ring-ring [&_svg]:size-7'

/* levelId 提供摆放父级，缺省时停用卡片，activeToolId 和 disabled 决定卡片状态，onDraw 选择绘制工具，onStart 摆放构件 */
export function BuildPalette({
  levelId,
  activeToolId,
  disabled,
  onStart,
  onDraw,
}: {
  levelId: string | null
  onDraw: (tool: DrawTool) => void
  activeToolId: string | null
  disabled: boolean
  onStart: (node: PlacementNode) => void
}) {
  /* 为当前楼层创建 Box 模板，并交给共用摆放工具 */
  function startBoxPlacement() {
    if (!levelId) return
    onStart(createBoxNode({ parentId: levelId }))
  }

  return (
    <>
      {/* 编辑器侧栏提供 Build 面板容器 */}
      <EditorSidebar>
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">Rooms</h3>
        {/* 进入矩形房间工具的卡片按钮 */}
        <Button
          type="button"
          variant="secondary"
          aria-pressed={activeToolId === rectangleTool.id}
          disabled={disabled || levelId === null}
          className={toolCardClassName}
          onClick={
            /* 将矩形工具描述交给编辑会话 */
            () => onDraw(rectangleTool)
          }
        >
          {rectangleTool.icon}
          <span className="text-xs">{rectangleTool.label}</span>
        </Button>
        <h3 className="mt-4 mb-2 text-xs font-medium text-muted-foreground">Primitives</h3>
        {/* 进入 Box 摆放的卡片按钮 */}
        <Button
          type="button"
          variant="secondary"
          aria-label="放置 Box"
          aria-pressed={activeToolId === boxDefinition.type}
          disabled={disabled || levelId === null}
          className={toolCardClassName}
          onClick={startBoxPlacement}
        >
          {/* Box 卡片图标 */}
          <BoxIcon aria-hidden="true" />
          <span className="text-xs">Box</span>
        </Button>
      </EditorSidebar>
    </>
  )
}
