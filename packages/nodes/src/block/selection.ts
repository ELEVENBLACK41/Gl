/** 解析正式 Block 的组件选择与局部平移自由度 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { BlockNode } from './schema.js'
import type { BlockTopology } from './topology.js'
import { relativeTolerance, scaledPositions } from './validate-block-orientation.js'

export interface Selection {
  nodeId: string
  mode: 'vertex' | 'edge' | 'face'
  selected: string | null
}

type Point = BlockTopology['vertices'][number]['position']

/* topology 已通过实体校验。axes 只提示单轴移动 ids 能否保持邻面共面，实际位移仍由命令校验 */
function translationAxes(topology: BlockTopology, ids: Set<string>) {
  const positions = scaledPositions(topology.vertices)
  let x = true
  let y = true
  let z = true
  for (const { vertexIds } of topology.faces) {
    /* 三角面始终共面，整面移动或完全固定也不改变面内关系 */
    if (vertexIds.length === 3) continue
    const moved: Point[] = []
    const fixed: Point[] = []
    for (const id of vertexIds) {
      const group = ids.has(id) ? moved : fixed
      group.push(positions.get(id)!)
    }
    if (!moved.length || !fixed.length) continue

    /* 沿某轴平移时，两组各自的投影必须落在两条平行线上，点投影也允许 */
    x &&= parallelProjections(moved, fixed, 1, 2)
    y &&= parallelProjections(moved, fixed, 2, 0)
    z &&= parallelProjections(moved, fixed, 0, 1)
    if (!x && !y && !z) break
  }
  return { x, y, z }
}

/* moved、fixed 分别以各自首点为原点，在 u、v 平面检查所有组内向量是否同向或反向 */
function parallelProjections(moved: Point[], fixed: Point[], u: 0 | 1 | 2, v: 0 | 1 | 2) {
  let direction: { du: number; dv: number; scaleU: number; scaleV: number } | undefined
  for (const group of [moved, fixed]) {
    const first = group[0]!
    for (let i = 1; i < group.length; i++) {
      const point = group[i]!
      const du = point[u] - first[u]
      const dv = point[v] - first[v]
      if (!du && !dv) continue
      const scaleU = Math.abs(point[u]) + Math.abs(first[u])
      const scaleV = Math.abs(point[v]) + Math.abs(first[v])
      if (!direction) {
        direction = { du, dv, scaleU, scaleV }
        continue
      }
      /* 极小错移时相近端点相减会放大舍入误差，按叉积两项各自的端点量级传播 */
      const forward = direction.du * dv
      const backward = direction.dv * du
      const rounding =
        Number.EPSILON *
        (direction.scaleU * Math.abs(dv) +
          Math.abs(direction.du) * scaleV +
          direction.scaleV * Math.abs(du) +
          Math.abs(direction.dv) * scaleU)
      const tolerance = relativeTolerance * (Math.abs(forward) + Math.abs(backward)) + rounding
      if (Math.abs(forward - backward) > tolerance) return false
    }
  }
  return true
}

/* node 是本次操作的正式源，selection 的组件 ID 只在对应节点和种类中有效 */
export function blockSelectionVertexIds(
  node: Pick<BlockNode, 'id' | 'topology'>,
  selection: Selection,
) {
  const { mode, selected } = selection
  if (!selected || selection.nodeId !== node.id) return
  const { vertices, edges, faces } = node.topology
  if (mode === 'vertex') {
    return vertices.some(/* 顶点必须仍存在 */ (vertex) => vertex.id === selected)
      ? new Set([selected])
      : undefined
  }
  const component = (mode === 'edge' ? edges : faces).find(
    /* item 属于指定种类 */ (item) => item.id === selected,
  )
  if (component) return new Set(component.vertexIds)
}

/* node 提供当前正式拓扑，selection 按节点、种类与稳定 ID 定位，锚点不用于面内命中 */
export function resolveBlockSelection(
  node: Pick<BlockNode, 'id' | 'topology'>,
  selection: Selection,
) {
  const component = blockSelectionPivot(node, selection)
  if (!component) return
  const { ids, anchor } = component
  return { vertexIds: [...ids], anchor, axes: translationAxes(node.topology, ids) }
}

/* node 提供局部顶点，selection 的去重集合与中心供手柄和缩放命令共用 */
export function blockSelectionPivot(
  node: Pick<BlockNode, 'id' | 'topology'>,
  selection: Selection,
) {
  const ids = blockSelectionVertexIds(node, selection)
  if (!ids) return
  const { vertices } = node.topology
  const positions = new Map(
    vertices.map(/* vertex 使用正式局部坐标 */ (vertex) => [vertex.id, vertex.position]),
  )
  const anchor: Point = [0, 0, 0]
  const points: Point[] = []
  for (const id of ids) {
    const point = positions.get(id)
    if (!point) return
    points.push(point)
  }
  /* 按选中点各轴的最大绝对值归一，避免极小高度逐项下溢或极大偏移累加溢出 */
  for (const axis of [0, 1, 2] as const) {
    let scale = 0
    for (const point of points) scale = Math.max(scale, Math.abs(point[axis]))
    if (!scale) continue
    let sum = 0
    for (const point of points) sum += point[axis] / scale
    anchor[axis] = (sum / points.length) * scale
  }
  return { ids, anchor }
}
