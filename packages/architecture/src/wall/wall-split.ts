/** 沿直墙或圆弧的真实中心线规划手动切割，预览只派生距离与分段，不生成正式 ID */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { type FloorPlanPoint, getFloorContext, type NodeRegistry, type SceneSnapshot } from '@gl/core'
import { getRoomWallEdit } from '../room/room-wall-edit.js'
import { bindRoomWalls, planRoomWallRanges } from '../room/room-wall-ranges.js'
import { checkCurveNeighbors } from './definition.js'
import { buildJoinedWallPlans } from './joins.js'
import { createWallPolygonChanges } from './polygon-wall-network.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { hasBranchOutline } from './wall-branch-move.js'
import { getWallCurveFrame, getWallCurveGeometry, projectToWallCurve } from './wall-curve.js'
import { getWallIndependence, planWallCurveSplit, wallJunctionTolerance } from './wall-junctions.js'
import { collectSeamNeighbors, inspectConnections } from './wall-network.js'

const minLength = 0.05
const maxCuts = 32

type FloorContext = ReturnType<typeof getFloorContext>
type Relation = ReturnType<typeof getWallIndependence>

/** wallId 绑定初始墙，snapshot 和 registry 提供原接缝及同层端点，确认时仍需核对快照身份 */
export function prepareWallSplit(wallId: string, snapshot: SceneSnapshot, registry: NodeRegistry) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== WallNodeSchema.shape.type.value) return
  const wall = source as WallNode
  const context = getFloorContext(snapshot, registry)
  const relation = getWallIndependence(wall, context.nodesByLevel, context.footprints)
  return getWallSplitAction(wall, snapshot, context, relation).prepare?.()
}

/** wall 是 snapshot 的原墙，context 和 relation 提供同层接缝，菜单与工具共用限制 */
export function getWallSplitAction(
  wall: WallNode, snapshot: SceneSnapshot, context: FloorContext, relation: Relation,
) {
  if (relation.hasAttachments) return { reason: '带挂载的墙暂不支持切割' }
  if (wall.cutBridge) return { reason: '推墙产生的连接段须先回齐，不能直接切割' }
  const axis = getWallCurveGeometry(wall, wall.curveOffset)
  if (!axis || axis.length < 2 * (minLength - wallJunctionTolerance))
    return { reason: '墙长不足 10 cm，无法切出两段' }

  const { length } = axis
  const { connectedWallIds } = relation
  /** 普通墙进入工具后才收集吸附点，短墙预检和本次切割共用同一份规划 */
  const prepare = () => createSplitPlan(wall, axis, snapshot, context, connectedWallIds)
  if (!connectedWallIds.length) return { prepare }
  /* 每个直邻墙最多提供一个墙身点。即使两端都按最厚邻墙预留，仍能放下切点时跳过墙网查询 */
  let margin = minLength
  for (const id of connectedWallIds)
    margin = Math.max(margin, (snapshot.nodes[id] as WallNode).thickness)
  if (length > 2 * (margin + minLength * connectedWallIds.length)) return { prepare }

  const network = inspectConnections(context.nodesByLevel.get(wall.parentId)!, wall.id)
  if (!network) return { reason: '无法确定墙段的切割范围' }
  const { parts } = network
  /** endpoint 取原墙端序，span 为到下一接点的距离。直角内缩最多占半段，切后仍须保留原内角 */
  function clearance(endpoint: 'start' | 'end', span: number) {
    const joint = endpoint === 'start' ? parts[0]!.start : parts.at(-1)!.end
    const minimum = minLength - wallJunctionTolerance
    if (joint.arms.length !== 2) return minimum
    const [a, b] = joint.arms
    if (!a || !b || a.curved || b.curved) return minimum
    const [x, z] = a.direction
    if (Math.abs(x * b.direction[0] + z * b.direction[1]) > 1e-10) return minimum
    const neighbor = snapshot.nodes[a.wallId === wall.id ? b.wallId : a.wallId] as WallNode
    if (neighbor.height !== wall.height) return minimum
    return Math.max(minimum, Math.min(neighbor.thickness, span) - 2 * wallJunctionTolerance)
  }

  let previous = 0
  for (const [index, part] of parts.entries()) {
    const last = index === parts.length - 1
    const station = last ? length : Math.hypot(
      part.end.point[0] - wall.start[0], part.end.point[1] - wall.start[1],
    )
    const span = station - previous
    const from = previous + (index ? minLength : clearance('start', span))
    const to = station - (last ? clearance('end', span) : minLength)
    previous = station
    if (from > to) continue
    if (to - from > 4 * wallJunctionTolerance) return { prepare }
    /* 临界位置复用正式切缝检查，单个失败区间不影响其他区间 */
    const edit = prepare()
    if (edit.plan([(from + to) / 2]).split)
      return { prepare: /** 复用本次临界切点的规划 */ () => edit }
  }
  return { reason: '接点或墙角占用切割位置，无法保留两段至少 5 cm 的墙' }
}

/** wall 和 axis 给出切割方向，snapshot、context 及 connectedWallIds 锁定需复核的原墙网 */
function createSplitPlan(
  wall: WallNode, axis: NonNullable<ReturnType<typeof getWallCurveGeometry>>,
  snapshot: SceneSnapshot, { nodesByLevel, footprints }: FloorContext, connectedWallIds: readonly string[],
) {
  const wallId = wall.id
  const { length, midpoint: center, chord: { normal } } = axis
  const [nx, nz] = normal
  /* 直接邻墙的远端可能触发三角闭环内缩，沿正式接缝收集整组，避免遗漏被分段的斜边 */
  const floor = nodesByLevel.get(wall.parentId)!
  const rooms = getRoomWallEdit(floor)
  const related = collectSeamNeighbors(floor, footprints, new Set([wallId]), connectedWallIds)
  const neighbors = Array.from(related, /** 同层接墙按原 ID 查找 */ (id) => snapshot.nodes[id] as WallNode)

  /** point 投影到原墙有向中心线，墙外落点钳制在端点供无效预览 */
  function station(point: FloorPlanPoint) {
    if (axis.arc) return projectToWallCurve(axis, point)?.station ?? Number.NaN
    const distance = (point[0] - wall.start[0]) * nz - (point[1] - wall.start[1]) * nx
    return Math.max(0, Math.min(length, distance))
  }
  const anchors = [length / 2]
  for (const node of floor) {
    if (node.type !== wall.type || node.id === wall.id) continue
    const side = node as WallNode
    anchors.push(station(side.start), station(side.end))
  }
  /* 同一份正式墙网也包含弧端落在直墙墙身的接点，空弦不参与切割 */
  const joints = !axis.arc && neighbors.length
    ? inspectConnections(floor, wallId)!.parts.slice(0, -1)
      .map(/** part 只取内部接点的有向距离 */ (part) => station(part.end.point))
    : []
  const hasCurves = !!axis.arc || neighbors.some(/** 邻弧按真实墙带校验 */ (side) => side.curveOffset)

  /** point 是墙面命中，cuts 是切线数，step 为网格间距，lines 开启中点及邻墙端点对齐 */
  function distances(point: FloorPlanPoint, cuts: number, step?: number, lines = false) {
    if (!Number.isInteger(cuts) || cuts < 1 || cuts > maxCuts) return []
    if (cuts > 1)
      return Array.from({ length: cuts }, /** index 从第一条内部分界开始 */ (_, index) =>
        length * (index + 1) / (cuts + 1),
      )
    const raw = station(point)
    let distance = raw
    if (step) {
      const grid = Math.round(raw / step) * step
      if (grid >= minLength && grid <= length - minLength) distance = grid
    } else if (lines) {
      let gap = 0.08
      for (const anchor of anchors) {
        const delta = Math.abs(anchor - raw)
        if (anchor < minLength || anchor > length - minLength || delta >= gap) continue
        distance = anchor
        gap = delta
      }
    }
    return [distance]
  }

  /** cuts 按原墙起点起算，拒绝重复、逆序、超界及会改变原接角的切点 */
  function plan(cuts: readonly number[]) {
    if (!Array.isArray(cuts) || !cuts.length || cuts.length > maxCuts) return { reason: '切线数量须为 1～32' } as const
    const points: FloorPlanPoint[] = [wall.start]
    let previous = 0
    for (const d of cuts) {
      if (!Number.isFinite(d) || d - previous < minLength - wallJunctionTolerance ||
          length - d < minLength - wallJunctionTolerance)
        return { reason: '切点不能重复，每段至少 5 cm' } as const
      if (joints.some(/** 已有墙身接点不能再切出微小余段 */ (joint) => Math.abs(joint - d) < minLength))
        return { reason: '切点过于靠近已有接点' } as const
      /* 直墙从站距原点直接取点，避免经中点和比例换算后切点与房间引用发生偏移 */
      points.push(axis.arc
        ? getWallCurveFrame(axis, d / length)!.point
        : [wall.start[0] + nz * d, wall.start[1] - nx * d])
      previous = d
    }
    const division = axis.arc ? planWallCurveSplit(wall, points.slice(1), nodesByLevel) : {
      /* 远坐标下相加后会舍入，后续合并也按实际切点投影，不能继续用输入距离 */
      wall, stations: [0, ...points.slice(1).map(station), length],
      segments: points.map(/** start 为区间起点，下一段沿用同一切点 */ (start, i) => ({ start, end: points[i + 1] ?? wall.end })),
    }
    if ('kind' in division && division.kind === 'invalid') return { reason: division.reason } as const
    const split = { segments: [], splits: [division] }
    if (neighbors.length || axis.arc) {
      /* 切点贴近墙角可能截短斜接，局部重算后核对原邻墙轮廓 */
      let index = 0
      const changes = createWallPolygonChanges(wall.parentId, wall.height, split,
        /** input 只替换轴端，临时身份不进入文档 */ (input) => {
          let id: string
          do id = `split:${wall.id}:${++index}`
          while (Object.hasOwn(snapshot.nodes, id))
          return { ...wall, ...input, id, start: [...input.start], end: [...input.end] }
        },
      )
      const parts = [...changes.replacements, ...changes.additions]
      const local = [...neighbors, ...parts]
      const after = buildJoinedWallPlans(local)
      if (hasCurves && checkCurveNeighbors(local, nodesByLevel, after))
        return { reason: '切割后弧墙接缝不完整或墙面穿插，请调整切点' } as const
      for (const [i, part] of parts.entries()) {
        const footprint = after.get(part.id)
        const outline = footprint?.outer
        /* 弧带按左右采样对校验，邻段之间必须形成真实接缝，不能退回未收口的独立弧带 */
        if (axis.arc) {
          const previous = parts[i - 1]
          if (!outline || (previous && (!after.get(part.id)?.joinedWallIds?.has(previous.id) ||
              !after.get(previous.id)?.joinedWallIds?.has(part.id))))
            return { reason: '子弧无法保持连续接缝，请调整切点' } as const
          continue
        }
        if (!footprint) continue
        /* 长墙还可能穿过原来的十字接点，两臂仅在交点相接，须分别验环 */
        if (!hasBranchOutline(footprint))
          return { reason: '切割后墙面无效，请远离接角' } as const
        /* 三角形内缩可能把共线切缝拉成折线，两个新端盖都要与预览垂直切面一致 */
        for (const end of [i > 0 && part.start, i < cuts.length && part.end]) {
          if (!end) continue
          for (const offset of [-wall.thickness / 2, wall.thickness / 2]) {
            if (!footprint.outer.some(/** 外环必须包含切线两端 */ ([x, z]) =>
              Math.hypot(x - end[0] - nx * offset, z - end[1] - nz * offset) <= wallJunctionTolerance,
            )) return { reason: '原接角会改变切缝位置，请调整切点' } as const
          }
        }
      }
      for (const side of neighbors) {
        const a = footprints.get(side.id)?.outer
        const b = after.get(side.id)?.outer
        if (a?.length !== b?.length || a?.some(/** 同序顶点容纳浮点误差 */ ([x, z], i) =>
          Math.hypot(x - b![i]![0], z - b![i]![1]) > wallJunctionTolerance,
        )) return { reason: '切点过于靠近墙角，请向墙内移动' } as const
      }
      if (rooms?.owners.has(wallId)) {
        const mapped = planRoomWallRanges(rooms, changes, footprints)
        if (!mapped.rooms) return { reason: mapped.reason } as const
        return { split: { ...split, resolveRooms: bindRoomWalls(mapped.rooms, changes.additions) } } as const
      }
    }
    return { split } as const
  }
  return { wall, center, length, normal, maxCuts, distances, plan }
}
