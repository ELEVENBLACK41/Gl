/** 为宿主注册的构件派生只读属性和可选的双视口标记，共用同一份正式数据 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { getWallIndependence, WallNodeSchema } from '@gl/architecture'
import { getWallSelection, WallPlanSelection, WallSceneSelection } from '@gl/architecture/render'
import type { SceneSnapshot } from '@gl/core'
import { NodePropertyGroup, projectDrawingPoint } from '@gl/editor-web'
import { type BlockNode, getBlockDisplayBounds } from '@gl/nodes'
import type { ReactNode } from 'react'
import type { getSceneLevels } from './scene-levels'

interface NodeInspection {
  title: string
  content: ReactNode
  plan?: (view: Parameters<typeof projectDrawingPoint>[1]) => ReactNode
  scene?: (color: string) => ReactNode
}

export type InspectNode = (
  node: SceneSnapshot['nodes'][string],
  levels: ReturnType<typeof getSceneLevels>,
) => NodeInspection | undefined

/** selection 来自正式墙轴，relation 给出连接和挂载限制 */
function WallSelectionInfo({
  selection,
  relation,
}: {
  selection: NonNullable<ReturnType<typeof getWallSelection>>
  relation: ReturnType<typeof getWallIndependence>
}) {
  const { wall, length } = selection
  return (
    <>
      {/* 墙长按中心线量测，接角延伸不计入长度 */}
      <NodePropertyGroup
        title="尺寸"
        fields={{
          高度: `${wall.height.toFixed(2)} m`,
          中心线长度: `${length.toFixed(2)} m`,
          厚度: `${wall.thickness.toFixed(2)} m`,
        }}
      />
      {selection.faces.length ? (
        /** 按原墙方向列出各段，隔墙占用的缺口不计入墙面长度 */
        <NodePropertyGroup
          title="墙面净长"
          fields={Object.fromEntries(
            selection.faces.map(
              /** label 与平面尺寸线共用同一编号 */ ({ label, length }) => [
                `${label} 面`,
                `${length.toFixed(2)} m`,
              ],
            ),
          )}
        />
      ) : relation.connected ? (
        <p className="border-t border-border p-3 text-muted-foreground">
          接角不完整，暂不显示墙面净长
        </p>
      ) : null}
      {!relation.independent && (
        <div className="border-t border-border p-3 text-muted-foreground">
          {relation.hasAttachments ? '有挂载构件，暂不支持编辑' : '连接墙暂不支持独立编辑'}
        </div>
      )}
    </>
  )
}

/** 从 node 和同一快照的 levels 计算一次墙带与连接关系，视口变化只更新投影 */
export const inspectWall: InspectNode = (node, levels) => {
  const wall = WallNodeSchema.parse(node)
  const relation = getWallIndependence(wall, levels.nodesByLevel)
  const selection = getWallSelection(
    wall,
    levels.footprints.get(wall.id),
    relation.connectedWallIds,
  )
  if (!selection) return
  return {
    title: relation.independent ? '独立墙' : relation.connected ? '连接墙' : '挂载墙',
    content: (
      /** 墙体专属尺寸和限制 */
      <WallSelectionInfo selection={selection} relation={relation} />
    ),
    /** view 提供本帧平面比例、朝向和可见区域 */
    plan: (view) => (
      /** 墙带斜线、端点和长度标注 */
      <WallPlanSelection
        selection={selection}
        relation={relation}
        heading={view.heading}
        viewport={{
          center: projectDrawingPoint(selection.center, view),
          width: view.width,
          height: view.height,
        }}
        pixelsPerMeter={view.pixelsPerMeter}
      />
    ),
    /** color 为根主题提供的三维选中色 */
    scene: (color) => (
      /** 墙端竖向虚线 */
      <WallSceneSelection selection={selection} color={color} />
    ),
  }
}

/** node 已按 Block 类型分派，沿局部轴量测顶点范围，整体旋转不改变尺寸 */
export const inspectBlock: InspectNode = (node) => {
  const block = node as BlockNode
  const bounds = getBlockDisplayBounds(block.topology.vertices)
  if (!bounds) return
  const { min, max } = bounds
  return {
    title: 'Block',
    content: (
      /** 挤出或倾斜后仍显示包围盒跨度，避免误作单条边长 */
      <NodePropertyGroup
        title="局部包围盒"
        fields={{
          '宽度 X': `${(max[0] - min[0]).toFixed(2)} m`,
          '高度 Y': `${(max[1] - min[1]).toFixed(2)} m`,
          '深度 Z': `${(max[2] - min[2]).toFixed(2)} m`,
        }}
      />
    ),
  }
}
