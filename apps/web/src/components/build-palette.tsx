/** 提供 Build 侧栏的绘制工具与构件摆放入口 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

/** 让用户选择要执行的编辑操作的UI，本身并不真正的执行场景编辑
 * 当前只有绘制工具 如room下的三种  以及构件摆放工具 如box摆放
 * 目前二者工具属于两种不同的操作
 * 绘制工具一般通常需要用户在画布上连续点击取点，通过鼠标的移动寻找合适的放置位置
 * 构件摆放通常需要先有一个构件的实例，通过鼠标移动寻找合适的放置位置
 * 虽然他们最后都在画布上完成操作 ，但是底层的处理流程并不相同
 *
 * 导入编辑器的侧边栏，以及导入一个TS类型，PlacementNode 用在onStart中表示onStart接收一个PlacementNode，也就是准备摆放的场景节点
 *
 * createBlockNode 创建一个长方体 Block 场景数据对象也就是业务数据，
 * blockDefinition 为 Block 的节点定义
 *
 * DrawTool导入绘制工具的TS类型，drawingTools所有可供用户选择的绘制工具的集合
 * 目前有三个 也就是rectangleTool，polygonTool，wallTool，三个工具描述对象
 */

import { EditorSidebar, type PlacementNode } from '@gl/editor-web'
import { blockDefinition, createBlockNode } from '@gl/nodes'
import { BoxIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import type { ReactNode } from 'react'
import { type DrawTool, drawingTools } from '@/lib/drawing-tools'

const toolCardClassName =
  'size-20 cursor-pointer flex-col gap-2 rounded-xl p-2 shadow-none hover:bg-primary/10 aria-pressed:ring-1 aria-pressed:ring-ring [&_svg]:size-7'

/**
 * @param levelId 当前正在编辑的楼层 ID
 * @param activeToolId 当前正在使用的工具 ID Ex: activeToolId = 'wall.rectangle' 意味着 Rectangle 当前被选中 if activeToolId = null 意味着当前没有需要高亮显示的工具
 * @param disabled 决定工具卡片是否被禁用 例如用户正在调整场地边界，就不能同时启动新的 Box 摆放
 * @param onStart 回调，它接收一个具体的场景节点 例如 onStart(boxNode) 作用是把这个 Box 节点交给编辑器的摆放系统
 * @param onDraw 回调，接受一个绘制工具的对象 例如 onDraw(rectangleTool) 实际作用是告诉编辑器 用户希望启动 Rectangle 绘制模式 注意：它不负责绘制墙体 真正的逻辑在 useNodeDrawing 里面
 *  */
export function BuildPalette({
  fileControls,
  levelId,
  activeToolId,
  disabled,
  onStart,
  onDraw,
}: {
  /** 宿主提供的场景文件操作 */
  fileControls: ReactNode
  levelId: string | null
  onDraw: (tool: DrawTool) => void
  activeToolId: string | null
  disabled: boolean
  onStart: (node: PlacementNode) => void
}) {
  /* 为当前楼层创建 Box 模板，并交给共用摆放工具 草稿机制*/
  function startBoxPlacement() {
    if (!levelId) return
    onStart(createBlockNode({ parentId: levelId }))
  }

  return (
    <>
      {/* 编辑器侧栏提供 Build 面板容器 */}
      <EditorSidebar>
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">墙体</h3>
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
        <h3 className="mt-4 mb-2 text-xs font-medium text-muted-foreground">盒子 测试专用</h3>
        {/* 进入 Box 摆放的卡片按钮 */}
        <Button
          type="button"
          variant="secondary"
          aria-label="放置 Box"
          aria-pressed={activeToolId === blockDefinition.type}
          disabled={disabled || levelId === null}
          className={toolCardClassName}
          onClick={startBoxPlacement}
        >
          {/* Box 卡片图标 */}
          <BoxIcon aria-hidden="true" />
          <span className="text-xs">盒子 测试用</span>
        </Button>
        {/* 场景文件操作独立于当前楼层和绘制工具 */}
        {fileControls}
      </EditorSidebar>
    </>
  )
}
