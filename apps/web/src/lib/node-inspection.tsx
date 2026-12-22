/** 为宿主注册的构件派生只读属性和可选的双视口标记，共用同一份正式数据 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import {
  createWallMoveValidator,
  createWallThicknessValidator,
  getWallIndependence,
  WallNodeSchema,
} from '@gl/architecture'
import { getWallSelection, WallPlanSelection, WallSceneSelection } from '@gl/architecture/render'
import type { SceneSnapshot } from '@gl/core'
import {
  createFaceResize,
  type FaceResize,
  FaceResizeHandles,
  NodePropertyGroup,
  type projectDrawingPoint,
} from '@gl/editor-web'
import { type BlockNode, getBlockDisplayBounds } from '@gl/nodes'
import type { PlanPoint } from '@gl/viewer-web'
import { type ReactNode, useSyncExternalStore } from 'react'
import type { useSitePalette } from '../hooks/use-site-palette'
import type { createEditorOperations } from './editor-operations'
import type { getSceneLevels } from './scene-levels'

type Palette = NonNullable<ReturnType<typeof useSitePalette>>

interface NodeInspection {
  title: string
  content: ReactNode
  /** 构件提供楼层局部锚点，交由平面视口投影 */
  planActionAnchor?: PlanPoint
  plan?: (view: Parameters<typeof projectDrawingPoint>[1]) => ReactNode
  scene?: (palette: Palette) => ReactNode
  outline?: (palette: Palette) => string
  wallMove?: { snapshot: SceneSnapshot; disabledReason?: string }
  resize?: FaceResize
  feedback?: ReactNode
}

export type InspectNode = (
  node: SceneSnapshot['nodes'][string],
  levels: ReturnType<typeof getSceneLevels>,
  operations: ReturnType<typeof createEditorOperations>,
) => NodeInspection | undefined

/** selection 来自正式墙或当前候选，relation 给出连接和挂载限制，preview 时与拖动提示共用毫米精度 */
function WallSelectionInfo({
  selection,
  relation,
  preview,
}: {
  selection: NonNullable<ReturnType<typeof getWallSelection>>
  relation: ReturnType<typeof getWallIndependence>
  preview: boolean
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
          厚度: `${wall.thickness.toFixed(preview ? 3 : 2)} m`,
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

type WallDisplay = {
  node: SceneSnapshot['nodes'][string]
  selection: NonNullable<ReturnType<typeof getWallSelection>>
  reason?: string
  conflictId?: string
  action?: ReturnType<FaceResize['getSnapshot']>['action']
  distance?: number
  stroke?: string
}

/** source 提供本次调厚或平移的唯一显示结果，render 只刷新当前视口的墙或读数 */
function WallPreview({
  source,
  render,
}: {
  source: ReturnType<typeof createFaceResize<WallDisplay>>
  render: (display: WallDisplay) => ReactNode
}) {
  return render(useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot))
}

/** 从 node 和同一快照的 levels 计算正式轮廓，operations 只在松手时提交 */
export const inspectWall: InspectNode = (node, levels, operations) => {
  const wall = WallNodeSchema.parse(node)
  const relation = getWallIndependence(wall, levels.nodesByLevel)
  const selection = getWallSelection(
    wall,
    levels.footprints.get(wall.id),
    relation.connectedWallIds,
  )
  if (!selection) return
  const initial: WallDisplay = { node, selection }
  const { normal } = selection
  /** face 固定抓取面，move 决定沿法向平移还是对称调厚，两个视口共用一次准备 */
  function prepare(face: 'A' | 'B', move: boolean) {
    if (move) {
      const validator = createWallMoveValidator(node.id, levels.snapshot, levels.registry)
      return /** distance 沿 A 面法向为正 */ (distance: number) =>
        validator.status === 'ready' ? validator.validate(distance) : validator
    }
    const validator = createWallThicknessValidator(node.id, levels.snapshot, levels.registry)
    return /** distance 投影回楼层坐标 */ (distance: number) =>
      validator.status === 'ready'
        ? validator.validate(face, [normal[0] * distance, normal[1] * distance])
        : validator
  }

  const resize = relation.independent
    ? createFaceResize(
        initial,
        /** face 与 action 按下时固定，整次手势共用快照和起点 */
        (face, action) => {
          const validate = prepare(face, action === 'move')
          /** distance 为沿墙体 A 面法向的总位移，不叠加上一帧变化 */
          return (distance) => {
            const result = validate(distance)
            if (result.status === 'unchanged') return initial
            if (result.status === 'invalid') return { ...initial, reason: result.reason }
            const conflictId = result.status === 'conflict' ? result.nodeId : undefined
            return {
              node: result.candidate,
              selection: getWallSelection(result.candidate)!,
              distance: action === 'move' ? distance : undefined,
              conflictId,
              reason: conflictId
                ? `与同层构件重叠（ID 尾号 ${conflictId.slice(-8)}），请回拖`
                : undefined,
              stroke: conflictId ? 'var(--editor-site-invalid)' : undefined,
            }
          }
        },
        /** face 和 distance 沿用预览法向，action 指定松手复核的操作 */
        (face, distance, action) =>
          action === 'move'
            ? operations.commitWallMove(levels.snapshot, node.id, distance)
            : operations.commitWallThickness(levels.snapshot, node.id, face, [
                normal[0] * distance,
                normal[1] * distance,
              ]),
      )
    : undefined

  /** render 从同一份候选读取墙体、尺寸及限制，连接墙只显示正式状态 */
  function display(render: (current: WallDisplay) => ReactNode) {
    return resize ? (
      /** 局部订阅侧面编辑预览 */
      <WallPreview source={resize} render={render} />
    ) : (
      render(initial)
    )
  }

  return {
    resize,
    planActionAnchor: selection.center,
    wallMove: {
      snapshot: levels.snapshot,
      disabledReason: relation.independent
        ? undefined
        : relation.hasAttachments
          ? '挂载墙暂不支持移动'
          : '连接墙暂不支持独立移动',
    },
    /** palette 区分墙的冷色轮廓和其他构件的选中色 */
    outline: (palette) => palette.wallOutlineColor,
    title: relation.independent ? '独立墙' : relation.connected ? '连接墙' : '挂载墙',
    content: display(
      /** selection 与画布同帧更新 */ ({ selection }) => (
        /** 墙体专属尺寸和限制 */
        <WallSelectionInfo
          selection={selection}
          relation={relation}
          preview={selection !== initial.selection}
        />
      ),
    ),
    feedback: display(
      /** reason 和 conflictId 来自本次占用和几何检查 */ ({
        selection,
        reason,
        conflictId,
        action,
        distance = 0,
      }) => (
        <span
          data-conflict-node-id={conflictId}
          className={reason ? 'text-destructive' : undefined}
        >
          {reason && selection === initial.selection
            ? reason
            : action === 'move'
              ? `墙体平移 ${Math.abs(distance).toFixed(3)} m · ${reason ?? '松手确认'}`
              : `墙厚预览 ${selection.wall.thickness.toFixed(3)} m · ${reason ?? '松手确认'}`}
        </span>
      ),
    ),
    /** view 提供本帧平面比例、朝向和可见区域 */
    plan: (view) =>
      display(
        /** selection 提供同一墙带与手柄位置 */ ({ selection, reason }) => (
          <>
            {/* 墙带斜线、端点和长度标注 */}
            <WallPlanSelection
              selection={selection}
              relation={relation}
              invalid={!!reason}
              heading={view.heading}
            />
            {/* 平面两侧调厚圆点和平移箭头 */}
            {resize && (
              <FaceResizeHandles
                source={resize}
                center={selection.center}
                angle={selection.angle}
                size={selection.wall.thickness}
                height={wall.height / 2}
                plan={view}
              />
            )}
          </>
        ),
      ),
    /** palette 提供当前主题的端棱和贴面手柄颜色 */
    scene: (palette) =>
      display(
        /** selection 同时控制端棱和侧面圆点 */ ({ selection, reason }) => (
          <>
            {/* 墙端竖向虚线 */}
            <WallSceneSelection
              selection={selection}
              color={reason ? palette.invalidColor : palette.resize.ring}
            />
            {/* 三维两侧调厚圆点和平移箭头 */}
            {resize && (
              <FaceResizeHandles
                source={resize}
                center={selection.center}
                angle={selection.angle}
                size={selection.wall.thickness}
                height={wall.height / 2}
                colors={
                  reason ? { dot: palette.invalidColor, ring: palette.resize.ring } : palette.resize
                }
              />
            )}
          </>
        ),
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
