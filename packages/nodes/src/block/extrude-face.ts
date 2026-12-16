/** 沿单个面的局部外法线挤出，生成保留端面身份的 Block 候选 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { getBlockDisplayBounds } from './display-bounds.js'
import { type BlockNode, BlockNodeSchema } from './schema.js'
import type { Selection } from './selection.js'
import { blockFacePlane } from './validate-block-orientation.js'

/* source 为命令启动时的构件，selection 锁定同一构件上的面，distance 为累计外挤距离 */
export function extrudeBlockSelection(source: BlockNode, selection: Selection, distance: number) {
  if (selection.nodeId !== source.id || selection.mode !== 'face' || !selection.selected) {
    return {
      success: false as const,
      issue: { path: ['selection'], message: '请选择当前构件的面' },
    }
  }
  return extrudeBlockFace(source, selection.selected, distance)
}

/* source 为已验证的起始节点，faceId 指定端面，distance 是向外挤出的米数 */
export function extrudeBlockFace(source: BlockNode, faceId: string, distance: number) {
  const topology = source.topology
  const face = topology.faces.find(/* item 为源节点中的逻辑面 */ (item) => item.id === faceId)
  if (!face || !Number.isFinite(distance) || distance <= 0) {
    return {
      success: false as const,
      issue: { path: ['distance'], message: '请选择有效面并输入有限的正距离' },
    }
  }

  /* 以面环首点为原点，按面跨度等比缩放，避免极小面积下溢或改变斜向法线 */
  const positions = new Map<string, [number, number, number]>()
  for (const vertex of topology.vertices) positions.set(vertex.id, vertex.position)
  const points = face.vertexIds.map(/* id 对应未缩放的局部坐标 */ (id) => positions.get(id)!)
  const [ox, oy, oz] = points[0]!
  let span = 0
  for (const [x, y, z] of points) {
    span = Math.max(span, Math.abs(x - ox), Math.abs(y - oy), Math.abs(z - oz))
  }
  const unit = 2 ** Math.min(1023, Math.floor(Math.log2(span)))
  for (const [i, id] of face.vertexIds.entries()) {
    const [x, y, z] = points[i]!
    positions.set(id, [(x - ox) / unit, (y - oy) / unit, (z - oz) / unit])
  }
  const { normal } = blockFacePlane(face.vertexIds, positions)
  const length = Math.hypot(...normal)
  const vertices = [...topology.vertices]
  const edges = [...topology.edges]
  const faces = [...topology.faces]
  const used = new Set<string>()
  for (const items of [vertices, edges, faces]) {
    for (const item of items) used.add(item.id)
  }
  let serial = 0
  /* 按固定顺序取空闲 ID，同一起始拓扑的预览与提交保持一致 */
  function nextId() {
    while (used.has(`extrude-${serial}`)) serial++
    return `extrude-${serial++}`
  }

  const cap: string[] = []
  for (const [x, y, z] of points) {
    const id = nextId()
    cap.push(id)
    vertices.push({
      id,
      position: [
        x + (normal[0] / length) * distance,
        y + (normal[1] / length) * distance,
        z + (normal[2] / length) * distance,
      ],
    })
  }
  /* 原边仍由邻面使用，侧壁沿原环正向、端面环反向闭合 */
  faces[faces.indexOf(face)] = { ...face, vertexIds: cap }
  for (const [i, a] of face.vertexIds.entries()) {
    const j = (i + 1) % cap.length
    const b = face.vertexIds[j]!
    const u = cap[i]!
    const v = cap[j]!
    edges.push({ id: nextId(), vertexIds: [a, u] }, { id: nextId(), vertexIds: [u, v] })
    faces.push({ id: nextId(), vertexIds: [a, b, v, u] })
  }

  const candidate = { ...source, topology: { ...topology, vertices, edges, faces } }
  const result = BlockNodeSchema.safeParse(candidate)
  if (!result.success) return { success: false as const, issue: result.error.issues[0]! }
  if (!getBlockDisplayBounds(vertices)) {
    return {
      success: false as const,
      issue: { path: ['topology', 'vertices'], message: '挤出后的顶点超出三维显示范围' },
    }
  }
  return { success: true as const, data: candidate }
}
