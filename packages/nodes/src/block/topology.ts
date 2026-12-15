/** 定义可序列化的 Block 拓扑，并从 Box 尺寸生成初始长方体 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { z } from 'zod'
import { type BoxNode, BoxNodeSchema } from './box-schema.js'

/* 组件 ID 在节点内稳定，面按外侧观察的逆时针顺序记录顶点，末尾不重复首点 */
const componentId = z.string().min(1)

export const BlockTopologySchema = z.object({
  vertices: z.array(
    z.object({
      id: componentId,
      position: z.tuple([z.number(), z.number(), z.number()]),
    }),
  ),
  edges: z.array(z.object({ id: componentId, vertexIds: z.tuple([componentId, componentId]) })),
  faces: z.array(z.object({ id: componentId, vertexIds: z.array(componentId).min(3) })),
})

export type BlockTopology = z.infer<typeof BlockTopologySchema>

/* size 按局部 X、Y、Z 给出宽、高、深（米），原点固定在底面中心 */
export function createBoxTopology(size: Readonly<BoxNode['size']>): BlockTopology {
  const [width, height, depth] = BoxNodeSchema.shape.size.unwrap().parse(size)
  const halfWidth = width / 2
  const halfDepth = depth / 2
  /* 极小正数折半后可能归零或舍入，保证对称角点的跨度仍等于原尺寸 */
  if (halfWidth * 2 !== width || halfDepth * 2 !== depth) {
    throw new RangeError('宽度或深度过小，无法用对称顶点准确表示原尺寸')
  }
  const corners = [
    [-halfWidth, -halfDepth],
    [halfWidth, -halfDepth],
    [halfWidth, halfDepth],
    [-halfWidth, halfDepth],
  ] as const

  const topology: BlockTopology = { vertices: [], edges: [], faces: [] }
  const bottom: string[] = []
  const top: string[] = []
  /* 沿底面外环依次建立上下对应的角点、三条边和一个侧面 */
  for (const [i, [px, pz]] of corners.entries()) {
    const next = (i + 1) % corners.length
    const low = `b${i}`
    const high = `t${i}`
    const nextLow = `b${next}`
    const nextHigh = `t${next}`
    bottom.push(low)
    top.push(high)
    topology.vertices.push(
      { id: low, position: [px, 0, pz] },
      { id: high, position: [px, height, pz] },
    )
    topology.edges.push(
      { id: `bottom-${i}`, vertexIds: [low, nextLow] },
      { id: `top-${i}`, vertexIds: [high, nextHigh] },
      { id: `vertical-${i}`, vertexIds: [low, high] },
    )
    topology.faces.push({ id: `side-${i}`, vertexIds: [low, high, nextHigh, nextLow] })
  }

  /* 底面法线沿 -Y，顶面反向绕行使法线沿 +Y */
  topology.faces.push({ id: 'bottom', vertexIds: bottom }, { id: 'top', vertexIds: top.reverse() })
  return topology
}
