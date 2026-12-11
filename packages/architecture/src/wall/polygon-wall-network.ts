/** 用同层已有墙端点连通路径判断 Polygon 是否可以围合 */
/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { buildPolygonWallSegments, crossesWallPolygonDraft, type PolygonPointResult, validateWallPolygonPoint } from './polygon.js'
import { WallNodeSchema } from './schema.js'

/* 指针移动时最多回退这些分支，防止复杂墙网阻塞预览 */
const maxBacktracks = 256

/* 将占用同一楼层的 point 转成精确端点键 */
function endpointKey(point: FloorPlanPoint) {
  return JSON.stringify(point)
}

/* 从活动楼层已提交的墙体读取两端，保留原始坐标与所属墙 ID */
export function collectWallEndpoints(nodes: Iterable<Readonly<BaseNode>>, levelId: string | null) {
  return collectWallSnapTargets(nodes, levelId).endpoints
}

/* 对 levelId 的正式墙建立端点列表与墙身索引，两种吸附共享同一次快照读取 */
export function collectWallSnapTargets(nodes: Iterable<Readonly<BaseNode>>, levelId: string | null) {
  const endpoints: { nodeId: string; point: FloorPlanPoint; height: number }[] = []
  const bodies = new Map<string, { start: FloorPlanPoint; end: FloorPlanPoint; height: number }>()
  for (const node of nodes) {
    if (!levelId || node.parentId !== levelId || node.type !== WallNodeSchema.shape.type.value) continue
    const { start, end, height } = WallNodeSchema.parse(node)
    bodies.set(node.id, { start, end, height })
    endpoints.push({ nodeId: node.id, point: start, height }, { nodeId: node.id, point: end, height })
  }
  return { endpoints, bodies }
}

/* nodes 可以包含整份场景，只索引 levelId 所属墙体 */
export function createWallPolygonValidator(nodes: Iterable<Readonly<BaseNode>>, levelId: string | null) {
  const neighbors = new Map<string, Map<string, FloorPlanPoint>>()

  /* 从 a 指向 b 建立端点邻接，重复墙段只保留一个连通关系 */
  function connect(a: FloorPlanPoint, b: FloorPlanPoint) {
    const key = endpointKey(a)
    const adjacent = neighbors.get(key) ?? new Map<string, FloorPlanPoint>()
    adjacent.set(endpointKey(b), b)
    neighbors.set(key, adjacent)
  }

  for (const node of nodes) {
    if (node.parentId !== levelId || node.type !== WallNodeSchema.shape.type.value) continue
    const { start, end } = WallNodeSchema.parse(node)
    connect(start, end)
    connect(end, start)
  }

  /* points 是通过校验的开放草稿，point 为候选终点 */
  return function validatePoint(points: readonly FloorPlanPoint[], point: FloorPlanPoint): PolygonPointResult {
    const result = validateWallPolygonPoint(points, point)
    const first = points[0]
    const last = points.at(-1)
    if (result.kind === 'invalid' || !first || !last) return result
    const target = endpointKey(first)
    const tail = endpointKey(point)
    if (neighbors.get(endpointKey(last))?.has(tail)) {
      return { kind: 'invalid', reason: '该墙段已经存在' }
    }
    if (result.kind !== 'append') return result
    if (!neighbors.has(target) || !neighbors.has(tail)) return result

    const taken = new Set(points.map(endpointKey))
    taken.delete(target)

    const route = [...points, point]
    const draft = buildPolygonWallSegments(route)
    const available = new Map<string, Map<string, FloorPlanPoint>>()
    const distances = new Map([[target, 0]])
    const pending = [{ key: target, point: first }]
    /* 剔除与草稿相交的墙，从首点记录可达性和最少墙段数 */
    for (const current of pending) {
      const edges = new Map<string, FloorPlanPoint>()
      available.set(current.key, edges)
      for (const [key, next] of neighbors.get(current.key) ?? []) {
        if (taken.has(key) || crossesWallPolygonDraft(current.point, next, draft)) continue
        edges.set(key, next)
        if (distances.has(key)) continue
        distances.set(key, distances.get(current.key)! + 1)
        pending.push({ key, point: next })
      }
    }
    if (!distances.has(tail)) return result

    /* 从 key 优先追踪距离首点最近的路线，仍允许绕过有自交的已有墙链 */
    function getEdges(key: string) {
      return [...available.get(key)!.entries()].sort(
        /* 先尝试 a、b 中距首点边数更短的分支 */
        ([a], [b]) => distances.get(a)! - distances.get(b)!,
      ).values()
    }
    const visited = new Set([...taken, tail])
    const path = [{ key: tail, edges: getEdges(tail) }]
    let backtracks = 0
    while (path.length) {
      const current = path.at(-1)!
      const entry = current.edges.next()
      if (entry.done) {
        if (++backtracks > maxBacktracks) return result
        path.pop()
        route.pop()
        visited.delete(current.key)
        continue
      }
      const [key, next] = entry.value
      if (visited.has(key)) continue
      const step = validateWallPolygonPoint(route, next)
      if (step.kind === 'close') return { kind: 'borrowed-close' }
      if (step.kind !== 'append') continue
      route.push(next)
      visited.add(key)
      path.push({ key, edges: getEdges(key) })
    }
    return result
  }
}
