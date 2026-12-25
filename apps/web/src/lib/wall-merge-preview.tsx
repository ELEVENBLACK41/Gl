/** 由有序墙选择生成共享的分段标注、虚线范围与合并预览，保留正式墙拾取 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { planWallMerge, type WallNode, wallDefinition } from '@gl/architecture'
import { getWallSelection } from '@gl/architecture/render'
import type { FloorPlanPolygon } from '@gl/core'
import { PlacementVolumeFeedback, PlanOverlay, type PlanReference } from '@gl/viewer-web'
import { type ReactNode, useId } from 'react'
import type { getSceneLevels } from './scene-levels'

/** wall 和 footprint 来自同一正式墙或合并候选，双视口沿用真实收口 */
function display(wall: WallNode, footprint?: FloorPlanPolygon) {
  const polygon = footprint ?? wallDefinition.floorplan(wall)[0]
  if (!polygon) return
  const selection = getWallSelection(wall, polygon)
  const volume = wallDefinition.getFloorPlacementVolume(wall, polygon)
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
          const { wall, center, length, angle, path } = part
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
                <path d={`M${-half} ${offset}H${half}`} />
                {[-half, half].map(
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
    if (node?.type !== wallDefinition.type || node.parentId !== activeLevelId || node.curveOffset)
      return
    const part = display(node as WallNode, footprints.get(id))
    if (!part) return
    parts.push(part)
  }
  const plan = planWallMerge(sourceId, ids.slice(1), snapshot, registry)
  const merged =
    plan.status === 'clear' ? display(plan.replacements[0]!, plan.footprint) : undefined
  const total = parts.reduce(
    /** sum 累加所选正式段的中心线长度 */ (sum, part) => sum + part.length,
    0,
  )
  const summary = `已选 ${parts.length} 段 · ${total.toFixed(2)} m`
  const label = merged && `合并后 ${merged.length.toFixed(2)} m`
  return {
    valid: !!merged,
    /** previewing 为真时保留完整选择，只切换合并显示 */
    feedback(previewing: boolean) {
      if (plan.status === 'invalid') return `已选 ${parts.length} 段 · ${plan.reason}`
      return previewing ? `预览 · ${label} · Esc 返回多选` : `${summary} · Ctrl 点击增减墙段`
    },
    /** heading 和 pixelsPerMeter 来自当前平面取景，previewing 指定显示单条合并轮廓 */
    plan(heading: number, pixelsPerMeter: number, previewing: boolean) {
      return (
        /** 选中墙带、分段尺寸和选择框 */
        <WallGroupPlan
          sourceId={sourceId}
          parts={previewing && merged ? [merged] : parts}
          heading={heading}
          pixelsPerMeter={pixelsPerMeter}
        />
      )
    },
    /** reference 定位墙顶，colors 来自主题，previewing 与平面共用候选，actions 只由活动侧挂载 */
    scene(
      reference: PlanReference,
      colors: { alignmentLineColor: string },
      previewing: boolean,
      actions: ReactNode,
    ) {
      const visible = previewing && merged ? [merged] : parts
      const anchor = merged ?? parts[0]!
      return (
        <>
          {visible.map(
            /** part 的轮廓不参与正式拾取 */ (part) => (
              /** 使用已校验的墙带显示多选和连续墙预览 */
              <PlacementVolumeFeedback
                key={part.wall.id}
                volume={part.volume}
                color={colors.alignmentLineColor}
              />
            ),
          )}
          {/* 多选操作栏跟随整组中心，预留墙顶读数的高度 */}
          {actions && (
            <PlanOverlay
              point={anchor.center}
              reference={reference}
              lift={anchor.wall.height}
              interactive
              screenPosition={
                /** project 将整组墙顶中心转换为屏幕像素 */ (project) => {
                  const [x, y] = project(anchor.center, anchor.wall.height)
                  return [x, y - 68]
                }
              }
            >
              {actions}
            </PlanOverlay>
          )}
          {/* 读数与墙顶共用楼层变换 */}
          <PlanOverlay point={anchor.center} reference={reference} lift={anchor.wall.height}>
            <span
              data-wall-merge-label={sourceId}
              className="block -translate-y-7 whitespace-nowrap rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground shadow-sm"
            >
              {previewing ? label : summary}
            </span>
          </PlanOverlay>
        </>
      )
    },
  }
}
