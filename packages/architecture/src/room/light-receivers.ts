/** 从同层正式净区分配墙侧分段和室内构件的自动光，不保存受光关系 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  CONTACT_TOLERANCE,
  createSegmentRangeQuery,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getVolumeCorners,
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
    const objects = nodes.filter(
      /** node 只处理本层可接入光照的构件 */ (node) => node.type === blockDefinition.type,
    )
    const rooms = []
    for (const [id, { anchor, footprint, boundary }] of measurements) {
      const height = (snapshot.nodes[id] as RoomNode).ceiling.height
      const light = { id, anchor, height }
      lightAnchors.set(id, anchor)
      /** 沿用求净区时的走向和原墙分段，支墙的去程与回程分别认领两面 */
      for (const edge of boundary.walk ?? boundary.spans) {
        const { wallId, from, to } = 'span' in edge ? edge.span : edge
        const sides: WallLights = walls.get(wallId) ?? { a: [], b: [] }
        const side = from < to ? sides.a : sides.b
        side['partIndex' in edge ? edge.partIndex : 0] = light
        walls.set(wallId, sides)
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
        start: [x[0], z[0]] as const,
        end: [x[1], z[1]] as const,
      })
    }
    if (!objects.length) return
    const query = createSegmentRangeQuery(rooms)
    for (const node of objects) {
      const bounds = getAxisAlignedBounds(
        blockDefinition.getFloorPlacementVolume(node as BlockNode),
      )
      const { x, y, z } = bounds
      const candidates = query({ start: [x[0], z[0]], end: [x[1], z[1]] })
      for (const { start, end, light, outside } of candidates) {
        if (
          y[0] < -CONTACT_TOLERANCE ||
          y[1] > light.height + CONTACT_TOLERANCE ||
          x[0] < start[0] - CONTACT_TOLERANCE ||
          x[1] > end[0] + CONTACT_TOLERANCE ||
          z[0] < start[1] - CONTACT_TOLERANCE ||
          z[1] > end[1] + CONTACT_TOLERANCE
        )
          continue
        if (outside) {
          const projection = getAxisAlignedBounds({
            footprint: bounds.footprint ?? { outer: getVolumeCorners(bounds) },
            minY: 0,
            maxY: 1,
          })
          if (overlapsFloorVolumes(outside, projection)) continue
        }
        blocks.set(node.id, light)
        break
      }
    }
  }
  return { walls, blocks, lightAnchors, addLevel }
}
