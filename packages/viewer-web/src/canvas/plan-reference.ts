/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

export type PlanPoint = readonly [x: number, z: number]

/** 视口度量指针到楼层点或竖边的像素距离，重合时用投影深度排序 */
export interface PlanScreenDistance {
  (candidate: PlanPoint, height?: number): { pixels: number; depth: number }
  /* accepts 限定可吸附的正式节点，返回本次指针实际命中的表面交点 */
  pickSurface?(accepts: (nodeId: string) => boolean): { nodeId: string; point: PlanPoint } | null
}

export interface PlanReference {
  origin: readonly [x: number, y: number, z: number]
  rotation: number
}

/* 将 reference 上的局部 point 转到世界坐标，lift 是显示层的抬高量 */
export function planToWorld(
  reference: PlanReference,
  [x, z]: PlanPoint,
  lift = 0,
): [number, number, number] {
  const [originX, originY, originZ] = reference.origin
  const cos = Math.cos(reference.rotation)
  const sin = Math.sin(reference.rotation)
  return [originX + x * cos + z * sin, originY + lift, originZ - x * sin + z * cos]
}

/* 将世界坐标 point 转回 reference 上的局部米制坐标 */
export function worldToPlan(reference: PlanReference, point: { x: number; z: number }): PlanPoint {
  const x = point.x - reference.origin[0]
  const z = point.z - reference.origin[2]
  const cos = Math.cos(reference.rotation)
  const sin = Math.sin(reference.rotation)
  return [x * cos - z * sin, x * sin + z * cos]
}
