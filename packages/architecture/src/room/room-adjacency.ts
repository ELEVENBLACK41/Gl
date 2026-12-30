/** 按正式墙的两侧区间验证房间占用并求共墙邻接，不给临时面分配身份 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import type { RoomBoundary } from './room-boundary.js'

interface SideInterval {
  readonly start: number
  readonly end: number
  readonly room: RoomBoundary
}

/** rooms 来自同一文档，按沿墙正向的左、右侧分组。端点相接不算重叠 */
export function getRoomAdjacencies(rooms: readonly RoomBoundary[]) {
  const groups = new Map<string, { left: SideInterval[]; right: SideInterval[] }>()
  for (const room of rooms) {
    for (const { wallId, from, to } of room.spans) {
      const group = groups.get(wallId) ?? { left: [], right: [] }
      if (from < to) group.left.push({ start: from, end: to, room })
      else group.right.push({ start: to, end: from, room })
      groups.set(wallId, group)
    }
  }

  const adjacencies = []
  for (const [wallId, { left, right }] of groups) {
    for (const side of [left, right]) {
      side.sort(/** a、b 已统一为从原墙起点量取的递增区间 */ (a, b) => a.start - b.start)
      for (let i = 1; i < side.length; i++) {
        if (side[i]!.start < side[i - 1]!.end)
          return {
            status: 'invalid' as const,
            wallId,
            room: side[i]!.room,
            reason: '房间边界占用了同一墙侧的重叠区间',
          }
      }
    }
    /* 两侧各自无重叠，先结束的一侧前进，长边可以连续对应多间短边房间 */
    let i = 0
    let j = 0
    while (i < left.length && j < right.length) {
      const a = left[i]!
      const b = right[j]!
      const from = Math.max(a.start, b.start)
      const to = Math.min(a.end, b.end)
      if (from < to && a.room !== b.room)
        adjacencies.push({ wallId, from, to, left: a.room, right: b.room })
      if (a.end <= b.end) i++
      if (b.end <= a.end) j++
    }
  }
  return { status: 'ready' as const, adjacencies }
}
