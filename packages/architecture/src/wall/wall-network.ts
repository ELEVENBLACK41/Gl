/** 从正式墙段派生局部编辑范围，临时交点和围合关系只属于本次墙网 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { FloorPlanPoint } from '@gl/core'
import type { BaseNode } from '@gl/core/schema'
import { endKey, type WallFootprint } from './joins.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFrame, getWallCurveGeometry } from './wall-curve.js'
import { wallJunctionSegments } from './wall-junctions.js'

interface Arm {
  readonly wallId: string
  /** 沿原墙方向的临时分段序号，两侧共用，与接角墙带的纵边顺序一致 */
  readonly partIndex: number
  readonly at: 'start' | 'end' | 'body'
  readonly curved: boolean
  readonly direction: FloorPlanPoint
  readonly toward: FloorPlanPoint
}

export interface Junction {
  point: FloorPlanPoint
  arms: Arm[]
  through: [Arm, Arm][]
}

interface Part {
  start: Junction
  end: Junction
  /** 0 为开口或悬臂，1 为单侧围合，2 为两个不同闭环的共用段 */
  closedSides: 0 | 1 | 2
}

/** 两条从同一接点出发的臂 a、b 只有反向共线才贯通，弧端以切向判定 */
function opposite(a: Arm, b: Arm) {
  const [x, z] = a.direction
  const [u, v] = b.direction
  return x * u + z * v < 0 && Math.abs(x * v - z * u) <= 1e-10
}

/** ring 按面在左的方向行进，area 为有向面积，负值表示外侧。isolated 表示无分支，isSpur 判断区间是否在本面往返 */
type WallFaceVisitor = (
  ring: readonly Arm[], area: number, isolated: boolean, isSpur: (edge: Arm) => boolean,
) => void

/**
 * joints 按接角使用的逆时针方向排列。twins 配对同一区间的两臂，bulges 为弧与弦间的有向二倍面积
 * 仅当 visitFace 需要读取有界面时，通过 destinations 核对每条臂到达的接点
 */
function traceFaces(
  joints: Iterable<Junction>,
  twins: Map<Arm, Arm>,
  bulges: Map<Arm, number>,
  destinations: Map<Arm, Junction>,
  visitFace?: WallFaceVisitor,
) {
  const next = new Map<Arm, Arm>()
  for (const { arms, through } of joints) {
    arms.sort(
      /** a、b 均由接点向外 */ (a, b) =>
        Math.atan2(a.direction[1], a.direction[0]) - Math.atan2(b.direction[1], b.direction[0]),
    )
    for (const [i, arm] of arms.entries()) {
      /* 来向的反向臂顺时针取相邻出边，单臂原路返回 */
      next.set(twins.get(arm)!, arms[(i + arms.length - 1) % arms.length]!)
      for (let j = 0; j < i; j++) if (opposite(arms[j]!, arm)) through.push([arms[j]!, arm])
    }
  }
  const faces = new Map<Arm, Arm>()
  const triangles = new Map<string, string[][]>()
  for (const first of next.keys()) {
    const ring: Arm[] = []
    const [x, z] = first.toward
    let area = 0
    let arm = first
    do {
      const [ax, az] = twins.get(arm)!.toward
      const [bx, bz] = arm.toward
      area += (ax - x) * (bz - z) - (az - z) * (bx - x) + (bulges.get(arm) ?? 0)
      ring.push(arm)
      const following = next.get(arm)!
      next.delete(arm)
      arm = following
    } while (arm !== first)
    /* 反向环给出整个连通墙组的外侧。仅供嵌套扣孔使用，不改变 S3 的围合侧数 */
    if (area <= 0) {
      if (area < 0 && visitFace) {
        const outside = new Set(ring)
        visitFace(ring, area / 2, false,
          /** 外伸支墙按实际去程和回程收口，不作为另一个围合 */ (edge) => outside.has(twins.get(edge)!))
      }
      continue
    }
    for (const edge of ring) faces.set(edge, first)
    visitFace?.(
      ring,
      area / 2,
      ring.every(/** edge 的终点仅有本环的来向和去向 */ (edge) => destinations.get(edge)!.arms.length === 2),
      /** edge 反向也在本面时，该段只占用空间，不分隔两个房间 */
      (edge) => faces.get(twins.get(edge)!) === first,
    )
    /* 分段三角形的共线分界由整圈内缩决定。改厚可恢复或打破等厚条件，索引只看方向 */
    if (ring.length <= 3 || ring.some(/** 弧带不参与直墙内缩 */ (edge) => edge.curved)) continue
    let turns = 0
    let previous = ring.at(-1)!
    for (const edge of ring) {
      if (!opposite(twins.get(previous)!, edge)) turns++
      previous = edge
    }
    if (turns !== 3) continue
    const ids = ring.map(/** 每个面仅保留一份区间身份 */ (edge) => edge.wallId)
    for (const id of new Set(ids)) {
      const loops = triangles.get(id) ?? []
      loops.push(ids)
      triangles.set(id, loops)
    }
  }
  return { faces, triangles }
}

/**
 * nodes 来自同一正式快照的楼层索引。按原墙 ID 建一次索引，供本轮不同墙和动作只读查询
 * visitFace 可在追面时同步读取环序，普通墙体编辑无需额外保留边界
 */
export function buildWallNetwork(nodes: readonly Readonly<BaseNode>[], visitFace?: WallFaceVisitor) {
  const joints = new Map<string, Junction>()
  const parts = new Map<string, Part[]>()
  const twins = new Map<Arm, Arm>()
  const bulges = new Map<Arm, number>()
  const edges = new Map<Part, Arm>()
  const destinations = new Map<Arm, Junction>()

  /** point 沿用正式端点或中心线分段的原始坐标，parentId 隔离楼层 */
  function junction(parentId: string, point: FloorPlanPoint): Junction {
    const key = endKey(parentId, point)
    let joint = joints.get(key)
    if (!joint) {
      joint = { point, arms: [], through: [] }
      joints.set(key, joint)
    }
    return joint
  }

  /** 将原墙 wall 上的有向区间 start 到 end 登记为两臂，临时分段不生成新节点 */
  function append(wall: WallNode, start: FloorPlanPoint, end: FloorPlanPoint) {
    if (start[0] === end[0] && start[1] === end[1]) return
    /* 墙身接点可能落在投影容差内，直墙两臂始终沿正式原轴，不能用临时切点重算方向 */
    const geometry = getWallCurveGeometry(wall, wall.curveOffset)
    if (!geometry) return
    const { arc, tangent } = geometry
    const [dx, dz] = arc ? getWallCurveFrame(geometry, 1)!.tangent : tangent
    const intervals = parts.get(wall.id) ?? []
    const from: Arm = {
      wallId: wall.id,
      partIndex: intervals.length,
      at: start === wall.start ? 'start' : 'body',
      curved: !!arc,
      toward: end,
      direction: arc ? getWallCurveFrame(geometry, 0)!.tangent : tangent,
    }
    const to: Arm = {
      wallId: wall.id,
      partIndex: intervals.length,
      at: end === wall.end ? 'end' : 'body',
      curved: !!arc,
      toward: start,
      direction: [-dx, -dz],
    }
    const part: Part = {
      start: junction(wall.parentId, start),
      end: junction(wall.parentId, end),
      closedSides: 0,
    }
    part.start.arms.push(from)
    part.end.arms.push(to)
    twins.set(from, to)
    twins.set(to, from)
    edges.set(part, from)
    destinations.set(from, part.end)
    destinations.set(to, part.start)
    if (arc) {
      /* 圆弓面积补回弦外的区域。浅弧用级数避免小角度与正弦相减丢失精度 */
      const angle = arc.angle
      const area =
        arc.sign *
        (angle < 1e-3
          ? geometry.length ** 2 * angle * (1 / 6 - angle ** 2 / 120)
          : arc.radius ** 2 * (angle - Math.sin(angle)))
      bulges.set(from, area)
      bulges.set(to, -area)
    }
    intervals.push(part)
    parts.set(wall.id, intervals)
  }

  const straight: WallNode[] = []
  const curves: WallNode[] = []
  for (const node of nodes) {
    if (node.type !== WallNodeSchema.shape.type.value) continue
    const wall = node as WallNode
    /* 合法弧身接入已由 B8-4 拆成正式子弧，空弦绝不参与直墙分段 */
    if (wall.curveOffset) {
      curves.push(wall)
      append(wall, wall.start, wall.end)
    } else straight.push(wall)
  }
  for (const { wall, start, end } of wallJunctionSegments(straight, curves)) append(wall, start, end)
  const { faces, triangles } = traceFaces(joints.values(), twins, bulges, destinations, visitFace)
  for (const [part, arm] of edges) {
    const left = faces.get(arm)
    const right = faces.get(twins.get(arm)!)
    if (left !== right) part.closedSides = left && right ? 2 : 1
  }

  /** wallId 为选中原墙。直接相接的墙参与接缝复核，下一接点默认固定，实际写入由具体动作决定 */
  return function inspect(wallId: string) {
    const intervals = parts.get(wallId)
    if (!intervals) return
    const active = new Set<Junction>()
    for (const { start, end } of intervals) {
      active.add(start)
      active.add(end)
    }
    const ids = new Set<string>()
    const fixed = new Set<Junction>()
    for (const joint of active) {
      for (const arm of joint.arms) {
        ids.add(arm.wallId)
        const far = destinations.get(arm)!
        if (!active.has(far)) fixed.add(far)
      }
    }
    return {
      parts: intervals,
      triangles: triangles.get(wallId),
      affectedIds: [...ids].sort(),
      fixedPoints: Array.from(
        fixed,
        /** joint 是接缝之外不随本次局部编辑移动的接点 */ (joint) => joint.point,
      ),
    }
  }
}

/* 楼层数组由 getFloorContext 按快照和注册表派生，换快照后不沿用旧接点 */
const networks = new WeakMap<readonly Readonly<BaseNode>[], ReturnType<typeof buildWallNetwork>>()

/** floor 为同一快照的楼层节点，wallId 为选中墙。仅在需要复核局部接点时建立墙网 */
export function inspectConnections(floor: readonly Readonly<BaseNode>[], wallId: string) {
  let inspect = networks.get(floor)
  if (!inspect) {
    inspect = buildWallNetwork(floor)
    networks.set(floor, inspect)
  }
  return inspect(wallId)
}

/** floor 的正式墙 id 与 other 在平端处直通时，只有无围合、无墙身接点的区间可停止向外重算 */
export function isOpenContinuation(
  floor: readonly Readonly<BaseNode>[], id: string, plan: WallFootprint, other: string,
) {
  if (!plan.continuations || ![...plan.continuations.values()].includes(other)) return false
  const parts = inspectConnections(floor, id)?.parts
  return parts?.length === 1 && parts[0]!.closedSides === 0
}

/** 沿 floor 的真实接点扩展 direct，保留临时墙身切点和闭环。footprints 提供平端边界，selected 由切割合并候选替换 */
export function collectSeamNeighbors(
  floor: readonly Readonly<BaseNode>[],
  footprints: ReadonlyMap<string, WallFootprint>,
  selected: ReadonlySet<string>,
  direct: Iterable<string>,
) {
  const related = new Set(direct)
  for (const id of related) {
    const plan = footprints.get(id)
    const network = inspectConnections(floor, id)
    for (const other of network?.affectedIds ?? []) {
      if (selected.has(other) || related.has(other)) continue
      if (plan && isOpenContinuation(floor, id, plan, other)) continue
      related.add(other)
    }
  }
  return related
}

/** floor 是同一快照的楼层，ids 为本次要重算接缝的墙。补齐共用内缩结果的区间，不扩散到普通矩形链 */
export function includeTriangleSides(floor: readonly Readonly<BaseNode>[], ids: Set<string>) {
  const visited = new Set<string[]>()
  for (const id of ids) {
    for (const loop of inspectConnections(floor, id)?.triangles ?? []) {
      if (visited.has(loop)) continue
      visited.add(loop)
      for (const side of loop) ids.add(side)
    }
  }
}
