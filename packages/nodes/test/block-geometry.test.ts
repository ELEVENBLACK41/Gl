/** 用真实射线验证 Block 三角化、面身份、放置变换及凹口 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { Box3, BufferGeometry, Group, Mesh, Raycaster, Triangle, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { buildBlockGeometry, buildBlockRenderModel, getBlockFaceId } from '../src/block/geometry.js'
import { migrateBoxNode } from '../src/block/migrate-box-node.js'
import { type BlockTopology, createBoxTopology } from '../src/block/topology.js'
import { validateBlockPrism } from '../src/block/validate-block-prism.js'

/* topology 是待测构件的局部拓扑，按渲染器相同的显示偏移还原它的顶点位置 */
function createMesh(topology: BlockTopology) {
  const shape = buildBlockGeometry(topology)
  if (!shape) throw new Error('无法生成测试几何')
  const mesh = new Mesh(shape.geometry)
  mesh.getVertexPosition = shape.getVertexPosition
  mesh.position.copy(shape.origin)
  mesh.updateMatrixWorld()
  return mesh
}

/* mesh 为命中对象，start 和 direction 是世界空间中的射线起点和单位方向 */
function pick(mesh: Mesh, start: Vector3, direction: Vector3) {
  const hit = new Raycaster(start, direction).intersectObject(mesh)[0]
  return hit && getBlockFaceId(mesh.geometry, hit.faceIndex)
}

/* 逐三角形从外侧射向重心，独立核对正面拾取、法线和稳定面 ID */
test('长方体十二个三角形按每面两个映射，重排面后仍能命中原面', () => {
  const topology = createBoxTopology([2, 3, 4])
  topology.faces.reverse()
  topology.faces[0]!.id = 'edited-top'
  const original = structuredClone(topology)
  const mesh = createMesh(topology)
  const geometry = mesh.geometry
  const positions = geometry.getAttribute('position')
  const normals = geometry.getAttribute('normal')
  expect(positions.count).toBe(36)
  const bounds = new Box3().setFromObject(mesh)
  expect(bounds.min.toArray()).toEqual([-1, 0, -2])
  expect(bounds.max.toArray()).toEqual([1, 3, 2])
  const center = new Vector3(0, 1.5, 0)
  const counts = new Map<string, number>()
  for (let i = 0; i < positions.count; i += 3) {
    const triangle = new Triangle().setFromAttributeAndIndices(positions, i, i + 1, i + 2)
    const target = triangle.getMidpoint(new Vector3()).add(mesh.position)
    const normal = triangle.getNormal(new Vector3())
    expect(target.clone().sub(center).dot(normal)).toBeGreaterThan(0)
    for (let j = i; j < i + 3; j++) {
      expect(new Vector3().fromBufferAttribute(normals, j).dot(normal)).toBeCloseTo(1)
    }
    const id = getBlockFaceId(geometry, i / 3)!
    expect(pick(mesh, target.clone().add(normal), normal.negate())).toBe(id)
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  for (const face of topology.faces) expect(counts.get(face.id)).toBe(2)
  expect(pick(mesh, new Vector3(0.2, 5, 0), new Vector3(0, -1, 0))).toBe('edited-top')
  expect(topology).toEqual(original)
})

/* 渲染器按实际拓扑计算范围，构件底部仍在局部零点 */
test('正式 Block 直接使用已编辑的顶点', () => {
  const topology = createBoxTopology([2, 3, 4])
  for (const vertex of topology.vertices) {
    if (vertex.position[0] > 0) vertex.position[0] += 2
  }
  const node = {
    id: 'box_old',
    type: 'primitive:box',
    parentId: 'upper',
    blockVersion: 1,
    topology,
  }
  const model = buildBlockRenderModel(node)
  expect(model?.geometry.boundingBox?.getSize(new Vector3()).toArray()).toEqual([4, 3, 4])
  expect(model?.origin.toArray()).toEqual([1, 1.5, 0])
})

/* 复用旧 Box 迁移结果，检查高度只从底面起算一次 */
test('旧尺寸转换后旋转 90°，楼层局部占地、底部高度和侧面命中保持一致', () => {
  const result = migrateBoxNode({
    id: 'box_test',
    type: 'primitive:box',
    parentId: 'upper',
    position: [3, 7, 5],
    size: [4, 1, 2],
    rotation: Math.PI / 2,
  })
  if (!result.success) throw result.error
  const mesh = createMesh(result.data.topology)
  const group = new Group()
  group.add(mesh)
  group.position.fromArray(result.data.position)
  group.rotation.y = result.data.rotation
  group.updateMatrixWorld()
  const bounds = new Box3().setFromObject(mesh)
  expect(bounds.min.x).toBeCloseTo(2)
  expect(bounds.max.x).toBeCloseTo(4)
  expect(bounds.min.y).toBe(7)
  expect(bounds.max.y).toBe(8)
  expect(bounds.min.z).toBeCloseTo(3)
  expect(bounds.max.z).toBeCloseTo(7)
  expect(pick(mesh, new Vector3(3, 7.25, 0), new Vector3(0, 0, 1))).toBe('side-1')
})

/* 按 points 给出的底面 XZ 轮廓生成高 2 m 的拉伸体 */
function createConcaveBlock(points: [number, number][]): BlockTopology {
  const block: BlockTopology = { vertices: [], edges: [], faces: [] }
  const bottom: string[] = []
  const top: string[] = []
  for (const [i, [x, z]] of points.entries()) {
    const j = (i + 1) % points.length
    bottom.push(`b${i}`)
    top.push(`t${i}`)
    block.vertices.push({ id: `b${i}`, position: [x, 0, z] }, { id: `t${i}`, position: [x, 2, z] })
    block.edges.push(
      { id: `low${i}`, vertexIds: [`b${i}`, `b${j}`] },
      { id: `high${i}`, vertexIds: [`t${i}`, `t${j}`] },
      { id: `vertical${i}`, vertexIds: [`b${i}`, `t${i}`] },
    )
    block.faces.push({ id: `side${i}`, vertexIds: [`b${i}`, `t${i}`, `t${j}`, `b${j}`] })
  }
  block.faces.push({ id: 'lower', vertexIds: bottom }, { id: 'upper', vertexIds: top.reverse() })
  return block
}

/* 两个端面分别核对面积，射线穿过凹口时不命中任何三角形 */
test('L 形上下各保留 7 ㎡，能选中两个分支和凹口内侧', () => {
  const topology = createConcaveBlock([
    [0, 0],
    [1, 0],
    [3, 0],
    [3, 3],
    [2, 3],
    [2, 2],
    [0, 2],
  ])
  expect(validateBlockPrism(topology).success).toBe(true)
  const mesh = createMesh(topology)
  const positions = mesh.geometry.getAttribute('position')
  const area = new Map<string, number>()
  for (let i = 0; i < positions.count; i += 3) {
    const id = getBlockFaceId(mesh.geometry, i / 3)!
    const triangle = new Triangle().setFromAttributeAndIndices(positions, i, i + 1, i + 2)
    area.set(id, (area.get(id) ?? 0) + triangle.getArea())
  }
  expect(area.get('lower')).toBeCloseTo(7)
  expect(area.get('upper')).toBeCloseTo(7)
  const down = new Vector3(0, -1, 0)
  expect(pick(mesh, new Vector3(1, 4, 2.5), down)).toBeUndefined()
  expect(pick(mesh, new Vector3(1, 4, 1), down)).toBe('upper')
  expect(pick(mesh, new Vector3(2.5, 4, 2.5), down)).toBe('upper')
  expect(pick(mesh, new Vector3(1, 1, 2.5), new Vector3(1, 0, 0))).toBe('side4')
})

/* 几何原点补偿在写入 Float32 之前执行，避免远处的窄面合并 */
test('大偏移下保留角点间距，显示偏移不写回节点', () => {
  const topology = createBoxTopology([0.125, 0.25, 0.5])
  for (const { position } of topology.vertices) {
    position[0] += 1e9
    position[1] -= 1e9
    position[2] += 1e9
  }
  const mesh = createMesh(topology)
  expect(new Box3().setFromObject(mesh).getSize(new Vector3()).toArray()).toEqual([
    0.125, 0.25, 0.5,
  ])
  expect(pick(mesh, new Vector3(1e9, -1e9 + 1, 1e9), new Vector3(0, -1, 0))).toBe('top')
})

/* 凹口远离几何中心时，两侧在默认 Float32 原点下可能重合 */
test('窄凹口两侧保持可区分，凹口上方射线能穿过', () => {
  const gap = 1e-8
  const topology = createConcaveBlock([
    [0, 0],
    [4, 0],
    [4, 4],
    [1 + gap, 4],
    [1 + gap, 2],
    [1, 2],
    [1, 4],
    [0, 4],
  ])
  expect(validateBlockPrism(topology).success).toBe(true)
  const mesh = createMesh(topology)
  const down = new Vector3(0, -1, 0)
  expect(pick(mesh, new Vector3(1 + gap / 2, 3, 3), down)).toBeUndefined()
  expect(pick(mesh, new Vector3(1 - gap, 3, 3), down)).toBe('upper')
  expect(pick(mesh, new Vector3(1 + 2 * gap, 3, 3), down)).toBe('upper')
})

/* 同一轴有两处窄缝时，平移显示原点只能让其中一处靠近零 */
test('同轴两道窄凹口的射线均能穿过，两侧仍命中原面', () => {
  const gap = 1e-8
  const topology = createConcaveBlock([
    [0, 0],
    [4, 0],
    [4, 4],
    [3 + gap, 4],
    [3 + gap, 2],
    [3, 2],
    [3, 4],
    [1 + gap, 4],
    [1 + gap, 2],
    [1, 2],
    [1, 4],
    [0, 4],
  ])
  expect(validateBlockPrism(topology).success).toBe(true)
  const mesh = createMesh(topology)
  const down = new Vector3(0, -1, 0)
  for (const x of [1, 3]) {
    expect(pick(mesh, new Vector3(x + gap / 2, 3, 3), down)).toBeUndefined()
    expect(pick(mesh, new Vector3(x - gap, 3, 3), down)).toBe('upper')
    expect(pick(mesh, new Vector3(x + 2 * gap, 3, 3), down)).toBe('upper')
  }
})

/* 半高可表示时，沿用原长方体两侧对称的缓冲范围 */
test('高度超过 Float32 上限但半高可表示时仍能生成有限坐标', () => {
  const mesh = createMesh(createBoxTopology([2, 4e38, 4]))
  const bounds = new Box3().setFromObject(mesh)
  expect(bounds.min.y / 4e38).toBeCloseTo(0)
  expect(bounds.max.y / 4e38).toBeCloseTo(1)
})

/* 缺失或越界的三角形序号不能回落到任意面 */
test('无效命中不产生面 ID', () => {
  const { geometry } = createMesh(createBoxTopology([1, 1, 1]))
  for (const index of [null, undefined, -1, 12, 1.5])
    expect(getBlockFaceId(geometry, index)).toBeUndefined()
  expect(getBlockFaceId(new BufferGeometry(), 0)).toBeUndefined()
})
