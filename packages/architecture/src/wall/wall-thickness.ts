/** 基于同一正式快照生成独立直墙的对称调厚候选，复核同层占用 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import {
  checkFloorPlacement,
  type FloorPlanPoint,
  getFloorContext,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { getWallGeometry, type WallSegment } from './geometry.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallIndependence } from './wall-junctions.js'

/** 候选沿用快照中冻结的两端和扩展数据，只有厚度取本次计算值 */
type ThicknessCandidate = SceneSnapshot['nodes'][string] &
  WallSegment &
  Readonly<Omit<WallNode, keyof WallSegment>>

/**
 * wallId 指向 snapshot 内的正式原墙，registry 与该快照共用
 * 同一快照只准备一次墙轴与连接关系，换快照后需重新创建校验器
 */
export function createWallThicknessValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const source = snapshot.nodes[wallId]
  if (source?.type !== WallNodeSchema.shape.type.value)
    return { status: 'invalid' as const, reason: '未找到目标直墙' }

  /* 正式快照已经通过节点校验，直接沿用原墙端点和扩展字段 */
  const wall = source as WallNode
  const geometry = getWallGeometry(wall)
  if (!geometry) return { status: 'invalid' as const, reason: '墙段尺寸无效' }
  const { nodesByLevel } = getFloorContext(snapshot, registry)
  const relation = getWallIndependence(wall, nodesByLevel)
  if (!relation.independent)
    return {
      status: 'invalid' as const,
      reason: relation.hasAttachments ? '挂载构件的墙暂不支持调厚' : '连接墙暂不支持独立调厚',
    }

  const [nx, nz] = geometry.normal

  /** face 为抓取面，delta 为自按下起在楼层局部 XZ 的总位移，沿 A 面法向为正 */
  function validate(face: 'A' | 'B', delta: FloorPlanPoint) {
    const x = delta[0] * nx
    const z = delta[1] * nz
    const change = (face === 'A' ? 2 : -2) * (x + z)
    const thickness = wall.thickness + change
    /* 轴向墙直接取坐标分量，斜墙才需吸收两项投影相消及内收至中心线的舍入误差 */
    const roundoff =
      nx === 0 || nz === 0 ? 0 : 4 * Number.EPSILON * Math.max(Math.abs(x), Math.abs(z))
    if (thickness === wall.thickness || (Number.isFinite(change) && Math.abs(change) <= roundoff))
      return { status: 'unchanged' as const }
    if (!Number.isFinite(thickness) || thickness <= roundoff)
      return { status: 'invalid' as const, reason: '墙厚必须是大于零的有限数值' }

    const candidate: ThicknessCandidate = { ...wall, thickness }
    const placement = checkFloorPlacement(candidate, snapshot, registry, { movingNodeId: wallId })
    if (placement.status === 'unsupported')
      return { status: 'invalid' as const, reason: '无法计算墙体占用范围' }
    if (placement.status === 'invalid') return placement
    /* 冲突候选仍可供两侧显示，只有 clear 表示通过本次占用检查 */
    if (placement.status === 'conflict')
      return {
        status: placement.status,
        nodeId: placement.nodeId,
        approximate: placement.approximate,
        candidate,
      }
    return { status: placement.status, candidate }
  }

  return { status: 'ready' as const, validate }
}
