/** 从同层正式净区分配墙侧分段和室内构件的自动光，不保存受光关系 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  CONTACT_TOLERANCE,
  createSegmentRangeQuery,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getVolumeCorners,
  isSceneSnapshot,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { type BlockNode, blockDefinition } from '@gl/nodes'
import type { RoomNode } from './schema.js'
import type { getRoomMeasurements } from './validate-room-document.js'

export interface RoomLight {
  readonly id: string
  readonly anchor: FloorPlanPoint
  readonly height: number
}

export interface WallLights {
  readonly a: (RoomLight | undefined)[]
  readonly b: (RoomLight | undefined)[]
}

type SceneNode = SceneSnapshot['nodes'][string]
/** 只以 Store 发布的节点为键。撤销可复用旧占地，同 ID 的新几何或重开文档不会命中 */
const blockBounds = new WeakMap<SceneNode, ReturnType<typeof getAxisAlignedBounds>>()
const wallLights = new WeakMap<SceneNode, WallLights>()

/** previous、next 按原墙分段排列，空位表示这一段没有室内光，不能用跳过稀疏项的 every */
function sameSide(previous: WallLights['a'], next: WallLights['a']) {
  if (previous.length !== next.length) return false
  for (let i = 0; i < next.length; i++) {
    const a = previous[i]
    const b = next[i]
    if (a === b) continue
    if (
      !a ||
      !b ||
      a.id !== b.id ||
      a.height !== b.height ||
      a.anchor[0] !== b.anchor[0] ||
      a.anchor[1] !== b.anchor[1]
    )
      return false
  }
  return true
}

/** 每次组装可见楼层时独立创建，墙段序号只在本次接角结果内使用 */
export function createLightReceivers() {
  const walls = new Map<string, WallLights>()
  const blocks = new Map<string, RoomLight>()
  const lightAnchors = new Map<string, FloorPlanPoint>()

  /** nodes 和 measurements 属于同一楼层，snapshot 按稳定 ID 提供顶高，避免跨层命中重叠净区 */
  function addLevel(
    nodes: readonly SceneSnapshot['nodes'][string][],
    measurements: ReturnType<typeof getRoomMeasurements>,
    snapshot: SceneSnapshot,
  ) {
    if (!measurements.size) return
    const published = isSceneSnapshot(snapshot)
    const levelWalls = new Map<string, WallLights>()
    const objects = nodes.filter(
      /** node 只处理本层可接入光照的构件 */ (node) => node.type === blockDefinition.type,
    )
    const rooms = []
    for (const [id, { anchor, footprint, boundary, holeBoundaries }] of measurements) {
      const height = (snapshot.nodes[id] as RoomNode).ceiling.height
      const light = { id, anchor, height }
      lightAnchors.set(id, anchor)
      /** 孔环反向走外墙皮，内室沿正向走内墙皮，两侧按各自的房间分配灯位 */
      for (const ring of holeBoundaries ? [boundary, ...holeBoundaries] : [boundary]) {
        for (const edge of ring.walk ?? ring.spans) {
          const { wallId, from, to } = 'span' in edge ? edge.span : edge
          const sides: WallLights = levelWalls.get(wallId) ?? { a: [], b: [] }
          const side = from < to ? sides.a : sides.b
          side['partIndex' in edge ? edge.partIndex : 0] = light
          levelWalls.set(wallId, sides)
        }
      }
      if (!objects.length) continue
      const { x, z } = getAxisAlignedBounds({ footprint, minY: 0, maxY: height })
      /** 轴对齐矩形只需包含包围盒。其他净区以外框挖孔，复用占地精判检查跨过凹口的长边 */
      const rectangle =
        footprint.outer.length === 4 &&
        footprint.outer.every(
          /** p 必须与包围盒角点重合，旋转房间仍需精判 */
          (p) => (p[0] === x[0] || p[0] === x[1]) && (p[1] === z[0] || p[1] === z[1]),
        )
      const outside = rectangle
        ? undefined
        : getAxisAlignedBounds({
            footprint: {
              outer: [
                [x[0] - 1, z[0] - 1],
                [x[1] + 1, z[0] - 1],
                [x[1] + 1, z[1] + 1],
                [x[0] - 1, z[1] + 1],
              ],
              holes: [footprint.outer],
            },
            minY: 0,
            maxY: 1,
          })
      rooms.push({
        light,
        outside,
        holes: footprint.holes?.map(/** 整个孔都在外间受光范围之外，跨孔构件也要排除 */ (outer) =>
          getAxisAlignedBounds({ footprint: { outer }, minY: 0, maxY: 1 })),
        start: [x[0], z[0]] as const,
        end: [x[1], z[1]] as const,
      })
    }
    /** 两侧都完成认领后再比对，避免改名和移动物件使墙体重写顶点缓冲 */
    for (const [id, sides] of levelWalls) {
      const wall = snapshot.nodes[id]!
      const previous = published && wallLights.get(wall)
      if (previous && sameSide(previous.a, sides.a) && sameSide(previous.b, sides.b)) {
        walls.set(id, previous)
      } else {
        if (published) wallLights.set(wall, sides)
        walls.set(id, sides)
      }
    }
    if (!objects.length) return
    const query = createSegmentRangeQuery(rooms)
    for (const node of objects) {
      /** 复用几何范围，仍按当前净区重新判定归属，隔墙贯通时未移动的物件也能换房 */
      const cacheable = published && snapshot.nodes[node.id] === node
      let bounds = cacheable ? blockBounds.get(node) : undefined
      if (!bounds) {
        bounds = getAxisAlignedBounds(blockDefinition.getFloorPlacementVolume(node as BlockNode))
        if (cacheable) blockBounds.set(node, bounds)
      }
      const { x, y, z } = bounds
      const candidates = query({ start: [x[0], z[0]], end: [x[1], z[1]] })
      for (const { start, end, light, outside, holes } of candidates) {
        if (
          y[0] < -CONTACT_TOLERANCE ||
          y[1] > light.height + CONTACT_TOLERANCE ||
          x[0] < start[0] - CONTACT_TOLERANCE ||
          x[1] > end[0] + CONTACT_TOLERANCE ||
          z[0] < start[1] - CONTACT_TOLERANCE ||
          z[1] > end[1] + CONTACT_TOLERANCE
        )
          continue
        if (outside || holes) {
          const projection = getAxisAlignedBounds({
            footprint: bounds.footprint ?? { outer: getVolumeCorners(bounds) },
            minY: 0,
            maxY: 1,
          })
          if (outside && overlapsFloorVolumes(outside, projection)) continue
          if (holes?.some(/** 按真实占地排除孔内及跨孔物件 */ (hole) => overlapsFloorVolumes(hole, projection))) continue
        }
        blocks.set(node.id, light)
        break
      }
    }
  }
  return { walls, blocks, lightAnchors, addLevel }
}
