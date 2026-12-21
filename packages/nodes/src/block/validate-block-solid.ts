/** 区分已支持的实体路径，检查一般闭合壳体并复用局部占用分区 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */
import { buildSolidColumns, firstInvalidFaceContact, preparePlanarFace } from '@gl/core'
import type { BlockTopology } from './topology.js'
import { checkConvexFaces } from './validate-block-convex.js'
import { blockFacePlane, scaledPositions } from './validate-block-orientation.js'
import { checkPrismFaces, hasSlopedFace } from './validate-block-prism.js'

type Shape =
  | { kind: 'prism' | 'convex' }
  | { kind: 'compound'; columns: ReturnType<typeof buildSolidColumns> }
type Positions = ReturnType<typeof scaledPositions>
const cache = new WeakMap<BlockTopology, { source: BlockTopology; shape: Shape }>()

/* current 与已解析的独立副本 source 对比，未冻结的导入数据也不能复用过期分区 */
function matches(current: BlockTopology, source: BlockTopology) {
  if (
    current.vertices.length !== source.vertices.length ||
    current.faces.length !== source.faces.length
  )
    return false
  for (const [i, v] of current.vertices.entries()) {
    const other = source.vertices[i]!
    if (
      v.id !== other.id ||
      v.position.some(/* value 是第 j 轴坐标 */ (value, j) => value !== other.position[j])
    )
      return false
  }
  for (const [i, f] of current.faces.entries()) {
    const ids = source.faces[i]!.vertexIds
    if (
      ids.length !== f.vertexIds.length ||
      ids.some(/* id 为面环原始点序 */ (id, j) => id !== f.vertexIds[j])
    )
      return false
  }
  return true
}

/* topology 已通过每条边由两个面反向使用的校验。每个顶点的入边到出边必须形成唯一循环 */
function shellIssue({ vertices, faces, edges }: BlockTopology) {
  const links = new Map<string, Map<string, string>>()
  for (const { vertexIds: ring } of faces) {
    for (const [i, id] of ring.entries()) {
      const fan = links.get(id) ?? new Map<string, string>()
      fan.set(ring[(i + ring.length - 1) % ring.length]!, ring[(i + 1) % ring.length]!)
      links.set(id, fan)
    }
  }
  for (const fan of links.values()) {
    const start = fan.keys().next().value!
    let next = start,
      count = 0
    do {
      next = fan.get(next)!
      count++
    } while (next !== start && count < fan.size)
    if (count !== fan.size || next !== start) return '顶点邻域包含多个面环'
  }
  const connected = new Set([vertices[0]!.id])
  for (const id of connected) for (const neighbor of links.get(id)!.keys()) connected.add(neighbor)
  if (connected.size !== vertices.length) return '存在分离的闭合实体'
  if (vertices.length - edges.length + faces.length !== 2) return '暂不支持带贯穿孔的实体'
}

/** topology 已通过共面和正体积检查，positions 保持顶点身份，projectionKey 限定相邻候选的复用范围 */
function generalShape(topology: BlockTopology, positions: Positions, projectionKey: object) {
  for (const p of positions.values())
    for (const value of p)
      if (value !== 0 && Math.abs(value) < 2 ** -200)
        return { message: '实体坐标跨度超出可靠计算范围' }
  const faces = []
  for (const { vertexIds } of topology.faces) {
    const face = preparePlanarFace(blockFacePlane(vertexIds, positions))
    if (!face.winding) break
    faces.push(face)
  }
  const index = firstInvalidFaceContact(faces)
  if (index !== undefined) return { message: '面间穿插、重叠或存在非共享接触', index }
  if (faces.length < topology.faces.length)
    return { message: '面环自交、回折或重合', index: faces.length }
  const points = new Map<string, [number, number, number]>()
  for (const v of topology.vertices) points.set(v.id, v.position)
  try {
    const columns = buildSolidColumns(
      topology.faces.map(
        /* 面环保留局部米制坐标 */ (f) =>
          f.vertexIds.map(/* id 对应原角点 */ (id) => points.get(id)!),
      ),
      projectionKey,
    )
    return { kind: 'compound' as const, columns }
  } catch (error) {
    return { message: error instanceof RangeError ? error.message : '实体投影无法可靠分区' }
  }
}

/* input 是正式拓扑，source 是连接和朝向校验返回的独立副本，供加载、命令和占用共享 */
export function classifyBlock(
  input: BlockTopology,
  source: BlockTopology,
): Shape | { message: string; index?: number } {
  const issue = shellIssue(source)
  if (issue) return { message: issue }
  const cached = cache.get(input)
  if (cached && matches(source, cached.source)) return cached.shape
  const positions = scaledPositions(source.vertices)
  const sloped = hasSlopedFace(source.faces, positions)
  const checked = sloped ? checkConvexFaces(source, positions) : checkPrismFaces(source, positions)
  /** 平移和外挤都保留原边对象，首边仅作弱引用键，能否复用仍逐项核对实际投影 */
  const shape: Shape | { message: string; index?: number } = checked.success
    ? { kind: sloped ? 'convex' : 'prism' }
    : generalShape(source, positions, input.edges[0]!)
  if ('kind' in shape && input !== source) cache.set(input, { source, shape })
  return shape
}

/* topology 来自已确认节点或新建 Box，跨快照复制后按同一规则重建 */
export function blockShape(topology: BlockTopology) {
  const cached = cache.get(topology)
  if (cached && matches(topology, cached.source)) return cached.shape
  const shape = classifyBlock(topology, topology)
  if ('message' in shape) throw new Error(shape.message)
  return shape
}
