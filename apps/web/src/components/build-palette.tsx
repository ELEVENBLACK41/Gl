/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */

import { EditorSidebar, type PlacementNode } from '@gl/editor-web'
import { createBoxNode } from '@gl/nodes/box'
import { BoxRenderer } from '@gl/nodes/box/render'
import { BoxIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import type { ReactNode } from 'react'

/* levelId 提供摆放父级，active 和 disabled 决定卡片状态，onStart 激活摆放工具 */
export function BuildPalette({
  levelId,
  active,
  disabled,
  onStart,
}: {
  levelId: string
  active: boolean
  disabled: boolean
  onStart: (node: PlacementNode, content: ReactNode) => void
}) {
  /* 为当前楼层创建 Box 模板和固定预览，并交给摆放工具 */
  function startBoxPlacement() {
    const node = createBoxNode({ parentId: levelId })
    onStart(
      node,
      <>
        {/* Box 构件的固定预览内容 */}
        <BoxRenderer node={node} preview />
      </>,
    )
  }

  return (
    <>
      {/* 编辑器侧栏提供 Build 面板容器 */}
      <EditorSidebar>
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">Primitives</h3>
        {/* 进入 Box 摆放的卡片按钮 */}
        <Button
          type="button"
          variant="secondary"
          aria-label="放置 Box"
          aria-pressed={active}
          disabled={disabled}
          className="size-20 cursor-pointer flex-col gap-2 rounded-xl p-2 shadow-none hover:bg-primary/10 aria-pressed:ring-1 aria-pressed:ring-ring [&_svg]:size-7"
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
