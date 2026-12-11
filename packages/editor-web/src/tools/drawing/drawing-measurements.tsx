/** 显示活动段的长度与最近轴偏角，以及矩形相邻边尺寸 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/** 详细说明。。。。。
 * 这个文件其实主要的目的就是如何将我们wall所显示出来的米数DOM显示的完美，显示的正确
 * 因为主体我们使用的工作面坐标系用的是ThreeJS坐标体系 Y是高度
 * 所以我们在楼层上绘制墙体的时候主要关注点在X，Z 因此一个平面点可以表示为 PlanPoint , 单位是米
 * 那么浏览器的坐标体系是像素，同一个空间点，当你在缩放相机，移动相机，旋转相机的时候，它在屏幕上的位置会不断的发生变化
 * measurePlanSegment 为计算线段的基础几何数据
 */

import { measurePlanSegment } from '@gl/core'
import { PlanOverlay, type PlanPoint, type PlanReference } from '@gl/viewer-web'
import { DrawingAngleArc, getDrawingAxisAngle } from './drawing-guides'

export interface DrawingSegment {
  start: PlanPoint
  end: PlanPoint
}

interface PlanView {
  pixelsPerMeter: number // 每米对应多少像素
  heading: number // 平面朝向 弧度
  center: PlanPoint // 当前相机中心点
  width: number // 视口宽度
  height: number // 视口高度
}

// TS联合类型 意味着变量可以是以下两种结构
type DrawingView = { reference: PlanReference } | PlanView

/**
 * 负责将楼层局部坐标转换为2D屏幕像素坐标
 * 例如假设 point = [6,5] view.center[2,2] view.pixelsPerMeter = 50 
 * dx = (6 - 2) * 50 = 200  dz = (5 - 2) * 50 = 150
 * 说明当前点相对相机中心 x方向便宜200像素 z方向偏移150像素
 */
export function projectDrawingPoint(point: PlanPoint, view: PlanView): PlanPoint {

  // 计算相对相机得距离
  const dx = (point[0] - view.center[0]) * view.pixelsPerMeter
  const dz = (point[1] - view.center[1]) * view.pixelsPerMeter
  // 计算旋转角度 heading是弧度
  const cos = Math.cos(view.heading)
  const sin = Math.sin(view.heading)
  // 转换成最终得屏幕坐标
  return [view.width / 2 + dx * cos - dz * sin, view.height / 2 + dx * sin + dz * cos]
}

/* segment 沿用预览中心线，仅在生成标签时将米制长度保留两位小数 */
function measureLabel(segment: DrawingSegment) {
  const measurement = measurePlanSegment(segment.start, segment.end)
  if (!measurement) return null
  const text = `${measurement.length.toFixed(2)} m`
  return { ...measurement, text, width: text.length * 7.5 + 16 }
}

type LengthLabel = NonNullable<ReturnType<typeof measureLabel>>
type Label = LengthLabel | { center: PlanPoint; text: string; width: number; bounds: PlanPoint[] }

/* label 提供边法向，heading 为平面朝向，closed 指定是否按矩形固定绕向取外侧 */
function planOffset(label: LengthLabel, heading: number, closed: boolean): PlanPoint {
  const [nx, nz] = label.normal
  const x = nx * Math.cos(heading) - nz * Math.sin(heading)
  const y = nx * Math.sin(heading) + nz * Math.cos(heading)
  const side = closed || y < 0 ? -1 : 1
  const distance = side * ((Math.abs(x) * label.width) / 2 + Math.abs(y) * 12 + 10)
  return [x * distance, y * distance]
}

/* labels 按边顺序排布，project 投影边中点，badge 与 tip 定位光标，size 限定画布，heading 和 vertices 仅用于平面选侧 */
function layoutLabels(
  labels: Label[],
  project: (point: PlanPoint, atWallTop?: boolean) => PlanPoint,
  badge: PlanPoint,
  tip: PlanPoint,
  size: { width: number; height: number },
  heading?: number,
  vertices?: readonly PlanPoint[],
  rectangle = false,
) {
  const occupied: { x: number; y: number; width: number; height: number; fixedEdge?: boolean }[] = [
    { x: badge[0], y: badge[1], width: 36, height: 36 },
    { x: tip[0], y: tip[1], width: 12, height: 12 },
  ]
  for (const label of labels) {
    if (!('bounds' in label)) continue
    const corners = label.bounds.map(/* point 是楼层平面上的扇区包围框角点 */ (point) => project(point))
    const xs = corners.map(/* 取屏幕横坐标 */ ([x]) => x)
    const ys = corners.map(/* 取屏幕纵坐标 */ ([, y]) => y)
    const left = Math.min(...xs), right = Math.max(...xs)
    const top = Math.min(...ys), bottom = Math.max(...ys)
    occupied.push({ x: (left + right) / 2, y: (top + bottom) / 2, width: right - left, height: bottom - top })
  }
  /* 固定边始终参与最终位置的避让，包括两侧候选都需要移回画布的情况 */
  if (vertices) {
    for (let i = 1; i < vertices.length; i++) {
      const [ax, ay] = project(vertices[i - 1]!)
      const [bx, by] = project(vertices[i]!)
      occupied.push({
        x: (ax + bx) / 2,
        y: (ay + by) / 2,
        width: Math.abs(bx - ax),
        height: Math.abs(by - ay),
        fixedEdge: true,
      })
    }
  }
  const positions = []
  for (const label of labels) {
    const isLength = 'normal' in label
    const [cx, cy] = project(label.center, isLength)
    const [dx, dy] =
      !isLength ? [0, -16] : heading === undefined ? [0, -22] : planOffset(label, heading, rectangle)
    const margin = label.width / 2 + 4
    /* 两侧都需要限位时，先将标签移回画布，再按实际横坐标避让 */
    const fits = (x: number, y: number) =>
      x >= margin && x <= size.width - margin && y >= 16 && y <= size.height - 16
    const crowded = occupied.some(
      /* box 为光标、固定边或已排尺寸的屏幕范围 */
      (box) =>
        Math.abs(cx + dx - box.x) < margin + box.width / 2 &&
        Math.abs(cy + dy - box.y) < 16 + box.height / 2,
    )
    const flip =
      heading !== undefined &&
      fits(cx - dx, cy - dy) &&
      (!fits(cx + dx, cy + dy) || (vertices && crowded))
    const side = flip ? -1 : 1
    const x = Math.max(margin, Math.min(size.width - margin, cx + side * dx))
    const preferred = Math.max(16, Math.min(size.height - 16, cy + side * dy))
    /* 只检查横向相交的障碍，在其上下边缘寻找离原位置最近的可用高度 */
    const blocked = occupied.flatMap(
      /* box 包含光标、端点或先排好的尺寸，标签高度为 24 像素，留 4 像素间距 */
      (box) => {
        if (Math.abs(x - box.x) >= (label.width + box.width) / 2 + 4) return []
        const clearance = box.height / 2 + 16
        return [{ top: box.y - clearance, bottom: box.y + clearance, fixedEdge: box.fixedEdge }]
      },
    )
    const candidates = [preferred]
    for (const { top, bottom } of blocked) candidates.push(top, bottom)
    let y = Infinity
    let bestEdgeCount = Infinity
    for (const candidate of candidates) {
      if (candidate < 16 || candidate > size.height - 16) continue
      /* 固定边包围框包含斜边周围的空白，空间不足时优先保护光标、角弧与读数 */
      let edgeCount = 0
      for (const { top, bottom, fixedEdge } of blocked) {
        if (candidate <= top || candidate >= bottom) continue
        if (!fixedEdge) {
          edgeCount = Infinity
          break
        }
        edgeCount++
      }
      if (!Number.isFinite(edgeCount) || edgeCount > bestEdgeCount) continue
      if (edgeCount === bestEdgeCount && Math.abs(candidate - preferred) >= Math.abs(y - preferred)) continue
      bestEdgeCount = edgeCount
      y = candidate
    }
    const position = { x, y: Number.isFinite(y) ? y : preferred, width: label.width, height: 24 }
    occupied.push(position)
    positions.push(position)
  }
  return positions
}

/* segment 和 adjacent 为活动边及可选邻边，view 提供投影，vertices 提供已取点，cursor 与 badge 定位光标，两个高度均相对楼层 */
export function DrawingMeasurements({
  segment,
  adjacent,
  view,
  cursor,
  vertices,
  badge,
  wallHeight,
  stemHeight,
  color,
}: {
  segment: DrawingSegment
  adjacent?: DrawingSegment
  view: DrawingView
  cursor: PlanPoint
  vertices?: readonly PlanPoint[]
  badge: PlanPoint
  wallHeight: number
  stemHeight: number
  color: string
}) {
  const first = measureLabel(segment)
  if (!first) return null
  const second = adjacent && measureLabel(adjacent)
  const labels: Label[] = second ? [first, second] : [first]
  const angle = adjacent ? undefined : getDrawingAxisAngle(segment.start, segment.end, first.length)
  if (angle) labels.push({ center: angle.anchor, text: angle.text, width: angle.text.length * 7.5 + 16, bounds: angle.bounds })
  const arc = angle && (
    /* 角弧复用读数对应的活动段与有向参考轴 */
    <DrawingAngleArc angle={angle} plan={'heading' in view} color={color} />
  )
  if ('reference' in view) {
    const overlays = labels.map(
      /* label 锚定墙顶中点，index 对应当前浮层在排布结果中的位置 */
      (label, index) => (
        /* 视口浮层按当前相机刷新屏幕偏移 */
        <PlanOverlay
          key={index}
          point={label.center}
          reference={view.reference}
          screenPosition={
            /* project 将邻边中点和光标引线顶端投影到同一屏幕坐标系 */
            (project, size) => {
              const [bx, by] = project(cursor, stemHeight)
              const positions = layoutLabels(
                labels,
                /* point 对应墙顶中心线上的局部点 */
                (point, atWallTop) => project(point, atWallTop ? wallHeight : 0.05),
                [bx + badge[0], by + badge[1]],
                project(cursor),
                size,
              )
              const position = positions[index]!
              return [position.x, position.y]
            }
          }
        >
          <span className="pointer-events-none block rounded bg-background px-2 py-1 font-mono text-xs font-semibold whitespace-nowrap text-foreground shadow-sm select-none">
            {label.text}
          </span>
        </PlanOverlay>
      ),
    )
    return <>{arc}{overlays}</>
  }

  const { pixelsPerMeter, heading } = view
  const [sx, sy] = projectDrawingPoint(cursor, view)
  const positions = layoutLabels(
    labels,
    /* point 与光标处于同一楼层坐标系 */
    (point) => projectDrawingPoint(point, view),
    [sx + badge[0], sy + badge[1]],
    [sx, sy],
    view,
    heading,
    vertices,
    Boolean(adjacent),
  )
  const overlays = (
    <g
      pointerEvents="none"
      transform={`translate(${cursor}) rotate(${(-heading * 180) / Math.PI}) scale(${1 / pixelsPerMeter})`}
    >
      {positions.map(
        /* x、y 为标签中心，width 包含文字两侧留白，index 对应原始边 */
        ({ x, y, width }, index) => (
          <g key={index} transform={`translate(${x - sx} ${y - sy})`}>
            <rect
              x={-width / 2}
              y={-12}
              width={width}
              height={24}
              rx={4}
              className="fill-background stroke-border"
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-foreground font-mono text-xs font-semibold select-none"
            >
              {labels[index]!.text}
            </text>
          </g>
        ),
      )}
    </g>
  )
  return <>{arc}{overlays}</>
}
