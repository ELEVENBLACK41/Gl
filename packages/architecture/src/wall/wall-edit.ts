/** 为独立直墙的侧面编辑复用原墙、法向和同层占用检查，平移不改变墙轴方向 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import {
  checkFloorPlacement,
  getFloorContext,
  type NodeRegistry,
  type SceneSnapshot,
} from '@gl/core'
import { getWallGeometry } from './geometry.js'
import { type WallNode, WallNodeSchema } from './schema.js'
import { getWallIndependence } from './wall-junctions.js'

/** wallId 指定 snapshot 中的原墙，registry 提供与快照配套的楼层查询 */
export function prepareWallEdit(wallId: string, snapshot: SceneSnapshot, registry: NodeRegistry) {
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
      reason: relation.hasAttachments ? '挂载构件的墙暂不支持编辑' : '连接墙暂不支持独立编辑',
    }

  /** candidate 继承原墙身份，检查时只排除本次替换的原墙 */
  function check(candidate: WallNode) {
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

  return { status: 'ready' as const, wall, normal: geometry.normal, nodesByLevel, check }
}

/** wallId 绑定按下时的目标，snapshot 和 registry 决定同层墙网及碰撞范围 */
export function createWallMoveValidator(
  wallId: string,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const edit = prepareWallEdit(wallId, snapshot, registry)
  if (edit.status !== 'ready') return edit
  const { wall, normal, nodesByLevel, check } = edit

  /** distance 是沿 A 面法向的有符号总位移，B 面外拉为负，两端始终使用同一偏移 */
  function validate(distance: number) {
    /* 与 Pascal 推墙一致，忽略切向投影残差和小于一微米的回原位误差 */
    if (Math.abs(distance) < 1e-6) return { status: 'unchanged' as const }
    const dx = normal[0] * distance
    const dz = normal[1] * distance
    const candidate: WallNode = {
      ...wall,
      start: [wall.start[0] + dx, wall.start[1] + dz],
      end: [wall.end[0] + dx, wall.end[1] + dz],
    }
    const result = check(candidate)
    /* 共线端点刚好相接时墙带可无面积重叠，仍不能隐式加入墙网 */
    if (result.status === 'clear' && !getWallIndependence(candidate, nodesByLevel).independent)
      return { status: 'invalid' as const, reason: '平移暂不支持形成新接点' }
    return result
  }

  return { status: 'ready' as const, validate }
}
