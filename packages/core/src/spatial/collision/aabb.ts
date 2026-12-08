/** 计算绕 Y 轴旋转的长方体包围盒，并按米制接触容差判断区间重叠 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

const CONTACT_TOLERANCE = 1e-6

type Interval = readonly [min: number, max: number]

/* position 为底面中心，size 按 X、Y、Z 排列，rotation 为绕 Y 轴的弧度 */
export interface FloorBox {
  readonly position: readonly [x: number, y: number, z: number]
  readonly size: readonly [width: number, height: number, depth: number]
  readonly rotation: number
}

/* 从 volume 的底面中心和绕 Y 轴朝向计算楼层局部轴对齐包围盒 AABB包围盒*/
export function getAxisAlignedBounds(volume: FloorBox) {
  const [x, y, z] = volume.position
  const [width, height, depth] = volume.size
  const cos = Math.cos(volume.rotation)
  const sin = Math.sin(volume.rotation)
  const halfX = (width / 2) * Math.abs(cos) + (depth / 2) * Math.abs(sin)
  const halfZ = (width / 2) * Math.abs(sin) + (depth / 2) * Math.abs(cos)

  return {
    x: [x - halfX, x + halfX] as const,
    y: [y, y + height] as const,
    z: [z - halfZ, z + halfZ] as const,
    volume,
    cos,
    sin,
  }
}

/* first 和 second 的交叠长度超过米制接触容差时才算重叠 */
export function overlaps(first: Interval, second: Interval) {
  return Math.min(first[1], second[1]) - Math.max(first[0], second[0]) > CONTACT_TOLERANCE
}

export type FloorBounds = ReturnType<typeof getAxisAlignedBounds>
