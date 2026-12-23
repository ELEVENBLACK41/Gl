/** 为独立墙的调厚、平移、端点和弯曲编辑复用原墙与同层占用检查 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  checkFloorPlacement,
  CONTACT_TOLERANCE,
  type FloorAlignmentMode,
  type FloorPlacementResult,
  type FloorPlanPoint,
  getAxisAlignedBounds,
  getFloorContext,
  type NodeRegistry,
  overlapsFloorVolumes,
  type SceneSnapshot,
} from '@gl/core'
import { createWallNode } from './create.js'
import { getWallGeometry } from './geometry.js'
import { createWallPolygonChanges, createWallPolygonValidator } from './polygon-wall-network.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallCurveFootprint, getWallCurveOffset } from './wall-curve.js'
import { getWallIndependence, touchesCurveEnd } from './wall-junctions.js'

type WallPlacement = Exclude<FloorPlacementResult, { status: 'unsupported' }> & {
  candidate: WallNode
}

/** 墙体编辑还允许无变化或生成候选前的几何错误 */
export type WallEditResult =
  | WallPlacement
  | { status: 'unchanged' }
  | { status: 'invalid'; reason: string }

/** wallId 指定 snapshot 中的原墙，registry 提供楼层查询，curve 表示直墙也可能生成弧形候选 */
export function prepareWallEdit(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
  curve = false,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== WallNodeSchema.shape.type.value)
    return { status: 'invalid' as const, reason: '未找到目标墙体' }

  /* 正式快照已经通过节点校验，直接沿用原墙端点和扩展字段 */
  const wall = source as WallNode
  const { nodesByLevel, footprints } = getFloorContext(snapshot, registry)
  const geometry = getWallGeometry(wall)
  if (!geometry) return { status: 'invalid' as const, reason: '墙段尺寸无效' }
  const relation = getWallIndependence(wall, nodesByLevel, footprints)
  if (!relation.independent)
    return {
      status: 'invalid' as const,
      reason: relation.hasAttachments ? '挂载构件的墙暂不支持编辑' : '连接墙暂不支持独立编辑',
    }

  /* 只有极低墙会被三维高度容差排除，按快照提取需补做平面复核的同层弧带 */
  const planarArcs = new Map<string, ReturnType<typeof getAxisAlignedBounds>>()
  for (const node of nodesByLevel.get(wall.parentId) ?? []) {
    if (node.type !== wall.type || node.id === wallId) continue
    if (Math.min(wall.height, (node as WallNode).height) > CONTACT_TOLERANCE) continue
    const footprint = footprints.get(node.id)
    if (!curve && !wall.curveOffset && !footprint?.arcBand) continue
    const volume = registry.get(node.type)?.getFloorPlacementVolume?.(node, footprint)
    if (volume) planarArcs.set(node.id, { ...getAxisAlignedBounds(volume), y: [0, 1] })
  }

  /** candidate 继承原墙身份，alignmentMode 控制参考线和吸附，查询排除自身 */
  function check(candidate: WallNode, alignmentMode?: FloorAlignmentMode): WallPlacement {
    const placement = checkFloorPlacement(candidate, snapshot, registry, {
      movingNodeId: wallId,
      alignmentMode,
    })
    if (placement.status === 'unsupported')
      return { status: 'invalid', reason: '无法计算墙体占用范围', candidate }
    if (placement.status === 'clear' && planarArcs.size) {
      const bounds = { ...getAxisAlignedBounds(placement.volume), y: [0, 1] as const }
      for (const [nodeId, other] of planarArcs) {
        if (overlapsFloorVolumes(bounds, other))
          return { ...placement, status: 'conflict', nodeId, approximate: false, candidate }
      }
    }
    return { ...placement, candidate }
  }

  /** result 使用最终落点，action 用于提示共线相接等没有面积重叠的新接点 */
  function checkJunction(result: WallPlacement, action: string): WallPlacement {
    if (result.status !== 'clear' || result.candidate === wall) return result
    /* 弧墙沿最终占用轮廓检查端盖，不能把弦当成直墙接入墙网 */
    if (result.candidate.curveOffset && 'footprint' in result.volume) {
      for (const other of nodesByLevel.get(wall.parentId) ?? []) {
        if (other.type !== wall.type || other.id === wall.id) continue
        if (touchesCurveEnd(other as WallNode, result.volume.footprint.outer))
          return { ...result, status: 'invalid', reason: `${action}暂不支持形成新接点` }
      }
    } else if (!getWallIndependence(result.candidate, nodesByLevel, footprints).independent)
      return { ...result, status: 'invalid', reason: `${action}暂不支持形成新接点` }
    return result
  }

  return {
    status: 'ready' as const,
    wall,
    center: getWallCurveFootprint(wall)?.curve.midpoint ?? geometry.center,
    length: geometry.length,
    normal: geometry.normal,
    nodesByLevel,
    footprints,
    checkJunction,
    check,
  }
}

/** wallId 固定原墙，snapshot 与 registry 负责排除自身并复核同层真实墙带 */
export function createWallCurveValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const edit = prepareWallEdit(wallId, snapshot, registry, true)
  if (edit.status !== 'ready') return edit
  const { wall, length, check, checkJunction } = edit
  const original = wall.curveOffset ?? 0
  const limit = length / 2
  const straightSnap = Math.min(0.03, Math.max(0.005, length * 0.005))

  /** distance 是指针相对按下点沿弦左法向的总位移，只对手势限制半圆和近弦回直 */
  function offsetAtDistance(distance: number) {
    /* 与法向平移一致，先去掉纯切向投影尾差，保留文件中的精确浅弧 */
    if (Math.abs(distance) < 1e-6) return original
    const offset = original - distance
    if (Math.abs(offset) <= straightSnap) return 0
    return Math.max(-limit, Math.min(limit, offset))
  }

  /** point 是菜单取点的楼层坐标，按有向弦投影后与手柄共用吸附范围 */
  function offsetAtPoint(point: FloorPlanPoint) {
    const offset = getWallCurveOffset(wall, point)
    return offset === null ? NaN : offsetAtDistance(original - offset)
  }

  /** curveOffset 是精确的有符号弓高，输入非法时不替用户选择另一个落点 */
  function validate(curveOffset: number): WallEditResult {
    if (curveOffset === original) return { status: 'unchanged' }
    return checkJunction(check({ ...wall, curveOffset }), curveOffset ? '弯曲' : '拉直')
  }
  return { status: 'ready' as const, center: edit.center, offsetAtDistance, offsetAtPoint, validate }
}

/** wallId 绑定按下时的目标，snapshot 和 registry 决定同层墙网及碰撞范围 */
export function createWallMoveValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const edit = prepareWallEdit(wallId, snapshot, registry)
  if (edit.status !== 'ready') return edit
  const { wall, center, normal, checkJunction, check } = edit

  /** dx、dz 从起始墙轴量取，两端始终使用同一偏移，回原位保留正式节点身份 */
  function movedWall(dx: number, dz: number): WallNode {
    if (dx === 0 && dz === 0) return wall
    return {
      ...wall,
      start: [wall.start[0] + dx, wall.start[1] + dz],
      end: [wall.end[0] + dx, wall.end[1] + dz],
    }
  }

  /** dx、dz 为初始位移，alignmentMode 由摆放会话选择，接点只检查最终墙轴 */
  function translate(dx: number, dz: number, alignmentMode?: FloorAlignmentMode): WallPlacement {
    const result = check(movedWall(dx, dz), alignmentMode)
    if (result.status === 'invalid') return result
    /* core 已用吸附后的占用体校验碰撞，墙端和预览必须应用同一偏移 */
    const [x, z] = result.alignment?.offset ?? [0, 0]
    if (x || z) result.candidate = movedWall(dx + x, dz + z)
    return checkJunction(result, '平移')
  }

  /** distance 是沿 A 面法向的有符号总位移，B 面外拉为负 */
  function validate(distance: number): WallEditResult {
    /* 与 Pascal 推墙一致，忽略切向投影残差和小于一微米的回原位误差 */
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    return translate(normal[0] * distance, normal[1] * distance)
  }

  /** point 为网格或原始墙心，alignmentMode 指定角点吸附或仅显示距离参考 */
  function validateAt(
    point: FloorPlanPoint,
    alignmentMode?: FloorAlignmentMode,
  ): WallPlacement & { center: FloorPlanPoint } {
    /* 菜单保留精确落点，不能把吸附后的小位移当成手柄的投影残差 */
    const result = translate(point[0] - center[0], point[1] - center[1], alignmentMode)
    const [dx, dz] = 'alignment' in result ? (result.alignment?.offset ?? [0, 0]) : [0, 0]
    return { ...result, center: [point[0] + dx, point[1] + dz] }
  }

  return { status: 'ready' as const, center, validate, validateAt }
}

/** wallId 和 endpoint 绑定原墙与活动端，snapshot 和 registry 提供同层校验上下文 */
export function createWallEndpointValidator(
  wallId: string,
  endpoint: 'start' | 'end',
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const edit = prepareWallEdit(wallId, snapshot, registry)
  if (edit.status !== 'ready') return edit
  const { wall, check, checkJunction, nodesByLevel, footprints } = edit
  let validateNetwork: ReturnType<typeof createWallPolygonValidator> | undefined
  const original = wall[endpoint]

  /** point 为最终活动端，join 仅在命中正式墙时允许按绘墙规则规划接角和分段 */
  function validate(
    point: FloorPlanPoint,
    join = false,
  ): WallEditResult | ReturnType<typeof connect> {
    if (point[0] === original[0] && point[1] === original[1]) return { status: 'unchanged' }
    const candidate = { ...wall, [endpoint]: [point[0], point[1]] }
    if (!wall.curveOffset && join && getWallIndependence(candidate, nodesByLevel, footprints)[`${endpoint}Connected`])
      return connect(candidate)
    return checkJunction(check(candidate), '拖动端点')
  }

  /** candidate 保留原墙方向与尺寸，墙网中排除原件，避免与自身重叠 */
  function connect(candidate: WallNode) {
    validateNetwork ??= createWallPolygonValidator(
      (nodesByLevel.get(wall.parentId) ?? []).filter(
        /** node 是同层正式构件 */ (node) => node.id !== wall.id,
      ),
      wall.parentId,
      { registry, height: wall.height, thickness: wall.thickness, footprints },
    )
    const plan = validateNetwork([candidate.start], candidate.end, 'line')
    if (plan.kind === 'invalid')
      return { status: 'invalid' as const, reason: plan.reason, candidate }
    if (
      plan.kind === 'append' ||
      plan.splits.some(
        /** host 的挂载关系不能随分段静默迁移 */ ({ wall: host }) =>
          nodesByLevel.get(host.id)?.length,
      )
    )
      return { status: 'invalid' as const, reason: '暂不支持拆分挂载构件的墙', candidate }
    return {
      status: 'clear' as const,
      candidate,
      splitCount: plan.splits.length + (plan.insertions.length > 1 ? 1 : 0),
      /** 仅在确认时分配新 ID，保留固定端所在段的身份及扩展字段 */
      changes() {
        const parts = [...plan.insertions]
        const fixed = endpoint === 'end' ? parts.shift()! : parts.pop()!
        const changes = createWallPolygonChanges(
          wall.parentId,
          wall.height,
          { ...plan, insertions: parts },
          /** input 为分段尺寸，原宿主后段保留宿主厚度 */ (input) =>
            createWallNode({ thickness: wall.thickness, ...input }),
        )
        changes.replacements.push({ ...wall, [endpoint]: [...fixed[endpoint]] })
        return changes
      },
    }
  }

  return { status: 'ready' as const, validate }
}
