/** 计算视锥内线段到屏幕指针的距离及透视校正后的最近点参数 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import type { Vector4 } from 'three'

const outside = { pixels: Infinity, depth: Infinity, fraction: 0 }

/* base、top 是两个端点的裁剪坐标，bounds 和 event 使用同一屏幕像素坐标系 */
export function measureScreenSegment(
  base: Vector4,
  top: Vector4,
  bounds: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  event: Pick<MouseEvent, 'clientX' | 'clientY'>,
) {
  /* 在透视除法前按六个视锥面裁剪，只计算画面中实际可见的线段 */
  let from = 0
  let to = 1
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const a = base.w + sign * base.getComponent(axis)
      const b = top.w + sign * top.getComponent(axis)
      if (a < 0 && b < 0) return outside
      if (a < 0) from = Math.max(from, a / (a - b))
      if (b < 0) to = Math.min(to, a / (a - b))
    }
  }
  if (from > to) return outside
  const difference = top.clone().sub(base)
  const w0 = base.w + from * difference.w
  const w1 = base.w + to * difference.w
  const x0 = bounds.left + ((1 + (base.x + from * difference.x) / w0) * bounds.width) / 2
  const y0 = bounds.top + ((1 - (base.y + from * difference.y) / w0) * bounds.height) / 2
  const dx = bounds.left + ((1 + (base.x + to * difference.x) / w1) * bounds.width) / 2 - x0
  const dy = bounds.top + ((1 - (base.y + to * difference.y) / w1) * bounds.height) / 2 - y0
  const px = event.clientX - x0
  const py = event.clientY - y0
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSq)) : 0
  const z0 = (base.z + from * difference.z) / w0
  const z1 = (base.z + to * difference.z) / w1
  /* 屏幕插值按两个端点的齐次 w 还原为原线段参数，供三维遮挡复核 */
  const fraction = (t * w0) / ((1 - t) * w1 + t * w0)
  return {
    pixels: Math.hypot(px - t * dx, py - t * dy),
    depth: z0 + t * (z1 - z0),
    fraction: from + (to - from) * fraction,
  }
}
