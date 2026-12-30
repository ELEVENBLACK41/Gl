/** 从墙网有界面提取独立直墙环的有向区间，供房间识别使用 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { getSimpleRingWinding } from '@gl/core'
import { getWallGeometry } from '../wall/geometry.js'
import type { WallNode } from '../wall/schema.js'
import { getWallIndependence, indexWallChain } from '../wall/wall-junctions.js'
import { buildWallNetwork } from '../wall/wall-network.js'

interface RoomBoundary {
  readonly levelId: string
  /** 中心线参考面积，未扣除墙厚 */
  readonly referenceArea: number
  /** 沿环行进，from 和 to 均从对应正式墙的起点量取，单位为米 */
  readonly spans: readonly { readonly wallId: string; readonly from: number; readonly to: number }[]
}

/** index 按范围筛出邻墙。共线重叠、短臂和异高相交可能没有切点，仍须确认 wall 在环外没有连接 */
function hasOutsideConnection(
  wall: WallNode,
  ringIds: ReadonlySet<string>,
  index: ReturnType<typeof indexWallChain>,
) {
  const nearby = index
    .candidates(wall)
    .filter(
      /** other 只保留本层未参与围合的墙 */ (other) =>
        other.parentId === wall.parentId && !ringIds.has(other.id),
    )
  return (
    nearby.length > 0 && getWallIndependence(wall, new Map([[wall.parentId, nearby]])).connected
  )
}

/** walls 为正式直墙与弧墙。只返回沿完整直墙闭合的独立候选，不把弧墙当弦或将分支误认成独立边 */
export function getRoomBoundaries(walls: readonly WallNode[]): RoomBoundary[] {
  let index: ReturnType<typeof indexWallChain> | undefined
  const boundaries: RoomBoundary[] = []
  buildWallNetwork(
    walls,
    /** ring 为有序墙臂，referenceArea 取墙网计算值，isolated 排除分支接点 */ (
      ring,
      referenceArea,
      isolated,
    ) => {
      if (!isolated || !Number.isFinite(referenceArea)) return
      if (ring.some(/** arm 必须从正式墙端出发 */ (arm) => arm.curved || arm.at === 'body')) return
      const points = ring.map(/** 每条 arm 的终点也是下一条臂的起点 */ (arm) => arm.toward)
      if (getSimpleRingWinding(points) !== 1) return

      /* 有独立候选才建索引，直弧分类只读正式墙字段，不依赖接角后的显示轮廓 */
      index ??= indexWallChain(walls, new Map())
      const ringIds = new Set(ring.map(/** wallId 为正式墙身份 */ (arm) => arm.wallId))
      const spans = []
      for (const { wallId, at } of ring) {
        const wall = index.byId.get(wallId)!
        if (hasOutsideConnection(wall, ringIds, index)) return
        const { length } = getWallGeometry(wall)!
        spans.push(
          at === 'start' ? { wallId, from: 0, to: length } : { wallId, from: length, to: 0 },
        )
      }
      boundaries.push({ levelId: index.byId.get(ring[0]!.wallId)!.parentId, referenceArea, spans })
    },
  )
  return boundaries
}
