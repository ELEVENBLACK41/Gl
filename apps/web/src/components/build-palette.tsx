/** 提供 Build 侧栏的绘制工具与构件摆放入口 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import { EditorSidebar, type PlacementNode } from '@gl/editor-web'
import { boxDefinition, createBoxNode } from '@gl/nodes'
import { BoxIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import { type DrawTool, drawingTools } from '@/lib/drawing-tools'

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
        <div className="flex flex-wrap gap-2">
          {drawingTools.map(
            /* 按 tool 的图标和名称生成绘制卡片 */
            (tool) => (
              /* 点击卡片激活对应画法 */
              <Button
                key={tool.id}
                type="button"
                variant="secondary"
                aria-pressed={activeToolId === tool.id}
                disabled={disabled || levelId === null}
                className={toolCardClassName}
                onClick={
                  /* 将工具描述交给编辑会话 */
                  () => onDraw(tool)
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
