/** 按正式墙网分别准备各编辑动作，能力只在选中时派生，不写入墙节点 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import { getFloorContext, type NodeRegistry, type SceneSnapshot } from '@gl/core'
import type { WallNode } from './schema.js'
import { createWallCurveValidator } from './wall-edit.js'
import { prepareWallJointMove } from './wall-joint-move.js'
import { getWallIndependence } from './wall-junctions.js'
import { prepareWallCornerMove } from './wall-move.js'
import { inspectConnections } from './wall-network.js'
import { getWallSplitAction } from './wall-split.js'
import { createWallThicknessValidator } from './wall-thickness.js'

/** wall 是 snapshot 中的选中墙，registry 提供正式接缝。预览与确认复用各自的领域规划器 */
export function prepareWallActions(
  wall: WallNode,
  snapshot: SceneSnapshot,
  registry: NodeRegistry,
) {
  const context = getFloorContext(snapshot, registry)
  const { nodesByLevel, footprints } = context
  const relation = getWallIndependence(wall, nodesByLevel, footprints)
  const corner = relation.connected ? prepareWallCornerMove(wall.id, snapshot, registry) : undefined
  const thickness = createWallThicknessValidator(wall.id, snapshot, registry)
  const bend = createWallCurveValidator(wall.id, snapshot, registry)
  const joints = {
    start: relation.startConnected
      ? prepareWallJointMove(wall.id, 'start', snapshot, registry)
      : undefined,
    end: relation.endConnected
      ? prepareWallJointMove(wall.id, 'end', snapshot, registry)
      : undefined,
  }
  let network: ReturnType<typeof inspectConnections>

  /** endpoint 指定原墙端序。独立墙沿用单端拖动，公共角按各端的实际规划结果开放 */
  function endpointReason(endpoint: 'start' | 'end') {
    if (relation.independent || joints[endpoint]) return
    if (relation.hasAttachments) return '墙上有挂载构件'
    if (!(endpoint === 'start' ? relation.startConnected : relation.endConnected))
      return '连接墙的自由端暂不支持单独拖动'
    network ??= inspectConnections(nodesByLevel.get(wall.parentId)!, wall.id)
    const parts = network?.parts
    const joint = endpoint === 'start' ? parts?.[0]?.start : parts?.at(-1)?.end
    if (!joint) return '无法确定接点'
    if (joint.through.length > 1) return '接点有多条贯通轴，无法唯一确定滑动方向'
    if (joint.arms.some(/** arm 来自贯通墙的临时分段 */ (arm) => arm.at === 'body'))
      return '墙身接点无法保持原接缝，请先检查贯通墙和分段'
    if (joint.arms.length > 2)
      return joint.through.length ? '无法保留贯通轴和相邻墙的完整接缝' : '多墙转角没有可滑动的贯通轴'
    if (
      joint.through.length &&
      !joint.arms.some(/** 弧端按真实切向，不能视为直墙切点 */ (arm) => arm.curved)
    )
      return '共线分段点暂不支持拖动'
    if (relation.curveWallId) return '当前弧墙组不支持拖动此角'
    return '未能确定可联动的双墙接缝'
  }

  return {
    relation,
    corner,
    thickness,
    bend,
    joints,
    endpointReasons: { start: endpointReason('start'), end: endpointReason('end') },
    splitDisabledReason: getWallSplitAction(wall, snapshot, context, relation).reason,
  }
}
