/** 解析正式 Block 的组件选择与局部平移自由度 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import type { BlockNode } from './schema.js'
import type { BlockTopology } from './topology.js'

export interface Selection {
  nodeId: string
  mode: 'vertex' | 'edge' | 'face'
  selected: string | null
}

type Point = BlockTopology['vertices'][number]['position']

/* topology 已通过竖直拉伸体验证，移动 ids 时保持端面等高、侧面竖直，有限位移另做实体校验 */
function translationAxes(topology: BlockTopology, ids: Set<string>, positions: Map<string, Point>) {
  let x = true
  let y = true
  let z = true
  for (const { vertexIds } of topology.faces) {
    const moved = vertexIds.filter(/* id 属于当前面环 */ (id) => ids.has(id))
    if (!moved.length || moved.length === vertexIds.length) continue
    const points = vertexIds.map(/* id 已通过拓扑连接检查 */ (id) => positions.get(id)!)
    const first = points[0]!
    if (points.every(/* point 与首点等高表示水平端面 */ (point) => point[1] === first[1])) {
      y = false
      continue
    }

    /* 两组各自投影到单个 XZ 点时，整列可带动侧面转向，否则只能沿原侧面滑动 */
    const fixed = vertexIds.filter(/* id 保持原位 */ (id) => !ids.has(id))
    if (oneColumn(moved) && oneColumn(fixed)) continue
    x &&= points.every(/* point 与首点同 Z 时侧面平行 X */ (point) => point[2] === first[2])
    z &&= points.every(/* point 与首点同 X 时侧面平行 Z */ (point) => point[0] === first[0])
  }
  return { x, y, z }

  /* group 为同一侧面上同步移动或固定的顶点 ID */
  function oneColumn(group: string[]) {
    const [x0, , z0] = positions.get(group[0]!)!
    return group.every(
      /* id 指向待比较的局部点 */ (id) => {
        const [px, , pz] = positions.get(id)!
        return px === x0 && pz === z0
      },
    )
  }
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
  return { vertexIds: [...ids], anchor, axes: translationAxes(node.topology, ids, positions) }
}
