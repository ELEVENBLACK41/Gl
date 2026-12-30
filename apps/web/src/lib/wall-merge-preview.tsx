/** 按正式墙带显示多选范围和分段标注，为合并菜单提供资格与整组锚点 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import {
  planWallMerge,
  prepareWallCornerMove,
  prepareWallJointMove,
  type WallNode,
  wallDefinition,
} from '@gl/architecture'
import { getWallSelection } from '@gl/architecture/render'
import type { FloorPlanPolygon } from '@gl/core'
import { PlanFaceActionBounds } from '@gl/editor-web'
import { ObjectOverlay, PlacementVolumeFeedback } from '@gl/viewer-web'
import { type ReactNode, useId, useRef } from 'react'
import type { Group } from 'three'
import type { getSceneLevels } from './scene-levels'

/** wall 和 footprint 来自同一正式墙，双视口沿用真实收口 */
function display(wall: WallNode, footprint?: FloorPlanPolygon) {
  const polygon = footprint ?? wallDefinition.floorplan(wall)[0]
  if (!polygon) return
  const selection = getWallSelection(wall, polygon)
  const volume = wallDefinition.getFloorPlacementVolume(wall, footprint)
  if (!selection || !volume) return
  return { ...selection, volume, outer: polygon.outer }
}

type Part = NonNullable<ReturnType<typeof display>>

/** parts 按墙段显示原始长度，heading 用于正向读数，pixelsPerMeter 保持标注和虚线的屏幕尺寸 */
function WallGroupPlan({
  parts,
  heading,
  pixelsPerMeter,
  sourceId,
}: {
  parts: Part[]
  heading: number
  pixelsPerMeter: number
  sourceId: string
}) {
  const pattern = useId()
  const scale = 1 / pixelsPerMeter
  const points = parts.flatMap(/** 异厚接角可能超出中心线端点 */ ({ outer }) => outer)
  const xs = points.map(/** 取楼层横坐标 */ ([x]) => x)
  const zs = points.map(/** 取楼层纵坐标 */ ([, z]) => z)
  const pad = 5 * scale
  const x0 = Math.min(...xs) - pad
  const x1 = Math.max(...xs) + pad
  const z0 = Math.min(...zs) - pad
  const z1 = Math.max(...zs) + pad
  const corners = [
    [x0, z0],
    [x1, z0],
    [x1, z1],
    [x0, z1],
  ]
  const color = 'var(--editor-wall-dimension)'
  return (
    <g data-wall-merge={sourceId} pointerEvents="none" stroke={color} fill="none">
      <defs>
        <pattern
          id={pattern}
          patternUnits="userSpaceOnUse"
          width={11 * scale}
          height={11 * scale}
          patternTransform={`rotate(${(parts[0]!.angle * 180) / Math.PI - 45})`}
        >
          <rect width={11 * scale} height={11 * scale} fill="var(--background)" stroke="none" />
          <path d={`M${5.5 * scale} 0V${11 * scale}`} strokeWidth={2 * scale} />
        </pattern>
      </defs>
      <rect
        data-plan-action-group={sourceId}
        x={x0}
        y={z0}
        width={x1 - x0}
        height={z1 - z0}
        strokeDasharray="4 4"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      {corners.map(
        /** point 指示选择范围的四角，不能拦截墙体拾取 */ (point, i) => (
          <circle
            key={i}
            cx={point[0]}
            cy={point[1]}
            r={3 * scale}
            fill="var(--background)"
            strokeWidth={scale}
          />
        ),
      )}
      {parts.map(
        /** part 的端点与尺寸保持原始 ID，反向存储时读数仍在同一侧 */ (part) => {
          const { wall, center, angle, path, curve } = part
          const length = curve?.length ?? part.length
          const degrees = (angle * 180) / Math.PI + (Math.cos(angle + heading) < 0 ? 180 : 0)
          const half = (length * pixelsPerMeter) / 2
          const edge = (wall.thickness * pixelsPerMeter) / 2
          const offset = edge + 22
          return (
            <g key={wall.id} data-merge-part={wall.id}>
              <path
                d={path}
                fill={`url(#${pattern})`}
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
              />
              <g
                transform={`translate(${center}) rotate(${degrees}) scale(${scale})`}
                strokeWidth={1}
              >
                {!curve && <path d={`M${-half} ${offset}H${half}`} />}
                {!curve && [-half, half].map(
                  /** x 为局部端点，绘制量测延伸线与斜刻度 */ (x) => (
                    <path
                      key={x}
                      d={`M${x} ${edge + 2}V${offset + 5}M${x - 4} ${offset + 4}l8 -8`}
                    />
                  ),
                )}
                {half >= 22 && (
                  <text
                    y={offset - 6}
                    textAnchor="middle"
                    fill={color}
                    stroke="var(--background)"
                    strokeWidth={3}
                    paintOrder="stroke"
                    fontSize={12}
                  >
                    {length.toFixed(2)} m
                  </text>
                )}
              </g>
            </g>
          )
        },
      )}
    </g>
  )
}

/** parts 是所选真实墙带，color 取自主题，actions 复用单选操作栏的世界锚点和相机缩放 */
function WallGroupScene({
  parts,
  color,
  actions,
}: {
  parts: Part[]
  color: string
  actions: ReactNode
}) {
  const root = useRef<Group>(null)
  return (
    <group ref={root}>
      {parts.map(
        /** 只用参与选择的墙带计算整组范围，轮廓不参与拾取 */ (part) => (
          /** 多选墙体的三维轮廓 */
          <PlacementVolumeFeedback key={part.wall.id} volume={part.volume} color={color} />
        ),
      )}
      {actions && (
        /* 与普通构件共用三维菜单投影 */
        <ObjectOverlay objectRef={root} interactive>
          {actions}
        </ObjectOverlay>
      )}
    </group>
  )
}

/** levels 提供正式场景，plan 提供合并后仍存在的接缝，菜单只避让单选时可用的手柄 */
function mergeHandleBounds(
  levels: ReturnType<typeof getSceneLevels>,
  plan: Extract<ReturnType<typeof planWallMerge>, { status: 'clear' }>,
) {
  const wall = plan.replacements[0]!
  if (plan.relation.independent)
    return { endpoints: [wall.start, wall.end], moveOnly: false, hideFaces: false }
  if (!plan.footprint) return

  /* 在候选墙网上复用推墙和公共角资格，选择变化时计算一次，缩放与旋转不再重建 */
  const { snapshot, registry } = levels
  const nodes = { ...snapshot.nodes, [wall.id]: wall }
  for (const room of plan.roomReplacements ?? []) nodes[room.id] = room
  for (const id of plan.deletionIds) delete nodes[id]
  const candidate = { ...snapshot, nodes }
  const hideFaces = prepareWallCornerMove(wall.id, candidate, registry).status !== 'ready'
  const endpoints = []
  for (const key of ['start', 'end'] as const) {
    if (plan.relation[`${key}Connected`] && prepareWallJointMove(wall.id, key, candidate, registry))
      endpoints.push(wall[key])
  }
  return { endpoints, moveOnly: true, hideFaces }
}

/** levels 提供当前楼层的正式快照，ids 按选择顺序指定保留墙和全部待并入段 */
export function prepareWallMergePreview(
  levels: ReturnType<typeof getSceneLevels>,
  ids: readonly string[],
) {
  const { snapshot, registry, footprints, activeLevelId } = levels
  const sourceId = ids[0]!
  const parts: Part[] = []
  for (const id of ids) {
    const node = snapshot.nodes[id]
    if (node?.type !== wallDefinition.type || node.parentId !== activeLevelId)
      return
    const part = display(node as WallNode, footprints.get(id))
    if (!part) return
    parts.push(part)
  }
  const plan = planWallMerge(sourceId, ids.slice(1), snapshot, registry)
  /* 独立墙以有向长方体计算包围盒，接角墙使用最终墙带，避免楼栋旋转后分段包围盒放大 */
  const merged =
    plan.status === 'clear' ? display(plan.replacements[0]!, plan.footprint) : undefined
  const handles = plan.status === 'clear' ? mergeHandleBounds(levels, plan) : undefined
  return {
    snapshot,
    valid: !!merged,
    feedback: plan.status === 'invalid' ? plan.reason : null,
    planActionAnchor: merged?.center,
    /** heading 与 pixelsPerMeter 保持尺寸正向及屏幕间距 */
    plan(heading: number, pixelsPerMeter: number) {
      return (
        <>
          {/* 保持原有分段轮廓和标注 */}
          <WallGroupPlan
            sourceId={sourceId}
            parts={parts}
            heading={heading}
            pixelsPerMeter={pixelsPerMeter}
          />
          {merged && handles && (
            /* 按候选墙的实际方向预留单选操作栏的手柄净空 */
            <PlanFaceActionBounds
              nodeId={sourceId}
              center={merged.center}
              angle={merged.angle}
              size={merged.wall.thickness}
              pixelsPerMeter={pixelsPerMeter}
              {...handles}
            />
          )}
        </>
      )
    },
    /** color 为多选轮廓色，actions 为当前视口持有的唯一操作栏 */
    scene(color: string, actions: ReactNode) {
      return (
        /** 三维只显示墙带和操作栏 */
        <WallGroupScene parts={merged ? [merged] : parts} color={color} actions={actions} />
      )
    },
  }
}
