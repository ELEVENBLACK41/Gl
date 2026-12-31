/** 在视口像素空间安放完整单行房间标签，放不下时只显示色点 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { RoomLabel } from '@gl/architecture/render'
import type { PlanPoint, PlanProjection } from '@gl/viewer-web'

type Tier = 'full' | 'dot'
interface Slot {
  label: RoomLabel
  tier: Tier
  x: number
  y: number
  width: number
  height: number
}

/** center 是已验证的室内点。沿屏幕两轴和各边法向做分离轴检查，避免矩形横跨支墙凹口 */
function fits(outer: PlanPoint[], [x, y]: PlanPoint, width: number, height: number) {
  const w = width / 2 + 2
  const h = height / 2 + 2
  let [ax, ay] = outer.at(-1)!
  for (const [bx, by] of outer) {
    const dx = bx - ax
    const dy = by - ay
    if (
      Math.min(ax, bx) <= x + w &&
      Math.max(ax, bx) >= x - w &&
      Math.min(ay, by) <= y + h &&
      Math.max(ay, by) >= y - h &&
      Math.abs(dx * (y - ay) - dy * (x - ax)) <= Math.abs(dx) * h + Math.abs(dy) * w
    )
      return false
    ax = bx
    ay = by
  }
  return true
}

const widths = new WeakMap<RoomLabel, number>()
let context: CanvasRenderingContext2D | null | undefined

/** title 必须完整显示。用标签的实际字体量宽，无画布环境按字符保守估算 */
function nameWidth(title: string) {
  if (context === undefined && typeof document !== 'undefined') {
    context = document.createElement('canvas').getContext('2d')
    if (context) context.font = '600 12px Arial, Helvetica, sans-serif'
  }
  return context?.measureText(title).width ?? title.length * 12
}

/** label 的身份随内容变化。缓存文字宽度，加上内边距、边框、色点和两处间距 */
function fullWidth(label: RoomLabel) {
  const cached = widths.get(label)
  if (cached !== undefined) return cached
  const name = nameWidth(label.title ?? `Room ${label.number}`)
  const width = 42 + Math.ceil(name) + Math.ceil(label.areaText.length * 7.25)
  widths.set(label, width)
  return width
}

/** labels 共用房间净区，view 只决定锚点和可用像素，其他构件及标签不影响位置与级别 */
export function placeRoomLabels(labels: readonly RoomLabel[], view: PlanProjection) {
  const slots: Slot[] = []
  for (const label of labels) {
    const center = view.project(label.anchor, label.lift)
    if (!center) continue
    const [x, y] = center
    const spaceX = Math.min(x, view.width - x) - 3
    const spaceY = Math.min(y, view.height - y) - 3
    if (spaceX < 7 || spaceY < 7) continue

    const width = fullWidth(label)
    let full = width <= spaceX * 2 && spaceY >= 13
    if (full) {
      const outer: PlanPoint[] = []
      for (const point of label.footprint.outer) {
        const pixel = view.project(point, label.lift)
        if (pixel) outer.push(pixel)
      }
      if (view.kind === '2d') {
        full = fits(outer, center, width, 26)
      } else {
        /** 平视时地面可能投影成线，横向跨度达到整行宽度的七成即可显示 */
        const xs = outer.map(/** point 是净区顶点的屏幕坐标 */ (point) => point[0])
        full = Math.max(...xs) - Math.min(...xs) >= width * 0.7
      }
      for (const hole of label.footprint.holes ?? []) {
        if (!full) break
        const pixels: PlanPoint[] = []
        for (const point of hole) {
          const pixel = view.project(point, label.lift)
          if (pixel) pixels.push(pixel)
        }
        full = pixels.length === hole.length && fits(pixels, center, width, 26)
      }
    }
    slots.push({
      label,
      x,
      y,
      tier: full ? 'full' : 'dot',
      width: full ? width : 14,
      height: full ? 26 : 14,
    })
  }
  return slots
}
