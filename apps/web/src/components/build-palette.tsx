/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */

/** 组装 Build 工具卡片，把当前楼层交给摆放与绘制会话 */
import { checkPolygonPoint } from '@gl/architecture/definitions'
import { EditorSidebar, type PlacementNode } from '@gl/editor-web'
import { boxDefinition, createBoxNode } from '@gl/nodes'
import { BoxIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'

import type { ReactNode } from 'react'

/* Build 提供绘制工具的标识、卡片名称与激活提示 */
export type DrawTool = {
  readonly id: string
  readonly label: string
  readonly icon: ReactNode
  readonly gridStep: number
  readonly hint: string
  readonly endHint: string
} & (
  | { readonly shape: 'rectangle' | 'segment'; readonly invalidHint: string }
  | { readonly shape: 'polygon'; readonly checkPoint: typeof checkPolygonPoint; readonly invalidHint: typeof polygonErrors }
)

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
  hint: '矩形房间 · 待选起点 · Esc 退出',
  endHint: '矩形房间 · 请选择对角 · Esc 取消',
  invalidHint: '长宽不能为零 · 请重新选择对角 · Esc 取消',
}

const wallTool: DrawTool = {
  id: 'wall.segment',
  shape: 'segment',
  label: 'Wall',
  gridStep: 0.25,
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m2 5 17 4v11L2 16Z" />
      <path d="m2 5 3-2 17 4-3 2Z" opacity=".8" />
      <path d="m19 9 3-2v11l-3 2Z" opacity=".6" />
    </svg>
  ),
  hint: '单墙 · 待选起点 · Esc 退出',
  endHint: '单墙 · 请选择终点 · Esc 取消',
  invalidHint: '两端不能重合 · 请重新选择终点 · Esc 取消',
}

const polygonErrors = {
  'too-few-points': '至少需要三个顶点才能闭合',
  duplicate: '不能重复使用已有顶点',
  overlap: '新边不能沿原边折返',
  intersection: '新边不能与非相邻边相交或接触',
}

const polygonTool: DrawTool = {
  id: 'wall.polygon',
  shape: 'polygon',
  label: 'Polygon',
  gridStep: 0.25,
  icon: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d="M2 7 12 2l10 5v7l-6 3v4L2 16Zm4 1 9 3 3.5-2.8L12 5Z" />
      <path d="M2 13 16 18v3L2 16Z" opacity=".6" />
    </svg>
  ),
  hint: '多边形房间 · 待选首点 · Esc 退出',
  endHint: '继续取点 · 点回首点闭合 · Esc 取消',
  invalidHint: polygonErrors,
  checkPoint: checkPolygonPoint,
}

const roomTools = [rectangleTool, polygonTool, wallTool]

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
  onDraw: (tool: DrawTool, levelId: string) => void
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
        <div className="flex flex-wrap gap-2">
          {roomTools.map(
            /* tool 提供卡片和双视口光标共用的图标及绘制方式 */
            (tool) => (
              /* 激活当前楼层的绘制工具 */
              <Button
                key={tool.id}
                type="button"
                variant="secondary"
                aria-pressed={activeToolId === tool.id}
                disabled={disabled || levelId === null}
                className={toolCardClassName}
                onClick={
                  /* 卡片可用时已有活动楼层，起笔与定格使用同一楼层 */
                  () => onDraw(tool, levelId!)
                }
              >
                {tool.icon}
                <span className="text-xs">{tool.label}</span>
              </Button>
            ),
          )}
        </div>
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
