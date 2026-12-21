/** 从真实编辑命令复核分段实体、逻辑面、净空和正式加载 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */
import { getAxisAlignedBounds, overlapsFloorVolumes } from '@gl/core'
import { Mesh, Raycaster, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { extrudeBlockFace } from '../src/block/extrude-face.js'
import { buildBlockGeometry, getBlockFaceId } from '../src/block/geometry.js'
import {
  type BlockNode,
  BlockNodeSchema,
  blockDefinition,
  createBlockNode,
  rotateBlockComponents,
  translateBlockComponents,
} from '../src/index.js'

/* source 是上次确认的节点，id 为本次外挤一米的逻辑面 */
function extend(source: BlockNode, id = 'top') {
  const result = extrudeBlockFace(source, id, 1)
  if (!result.success) throw new Error(result.issue.message)
  return result.data
}

/* 顶段来自真实上挤命令，用端点坐标找到新增的正 X 侧壁 */
function segment() {
  const node = extend(createBlockNode({ parentId: 'level', size: [2, 2, 2] }))
  const ids = new Set<string>()
  for (const {
    id,
    position: [x, y],
  } of node.topology.vertices)
    if (x === 1 && y >= 2) ids.add(id)
  const side = node.topology.faces.find(
    /* 面的每个顶点都应在顶段右侧 */ (f) =>
      f.vertexIds.every(/* id 指向共享顶点 */ (id) => ids.has(id)),
  )!
  return { node, side: side.id }
}

/* node 按实际渲染偏移创建网格，start 和 direction 为局部射线 */
function hit(node: BlockNode, start: Vector3, direction: Vector3) {
  const shape = buildBlockGeometry(node.topology)!
  const mesh = new Mesh(shape.geometry)
  mesh.getVertexPosition = shape.getVertexPosition
  mesh.position.copy(shape.origin)
  mesh.updateMatrixWorld()
  const first = new Raycaster(start, direction).intersectObject(mesh)[0]
  shape.geometry.dispose()
  return getBlockFaceId(shape.geometry, first?.faceIndex)
}

/* 第二次上挤后只移动顶端，核对斜面、原分段和再次选面 */
test('分段斜柱保留分段线和拾取身份', () => {
  const { node, side } = segment()
  const source = extend(node)
  const result = translateBlockComponents(
    source,
    { nodeId: source.id, mode: 'face', selected: 'top' },
    [0.5, 0, 0],
  )
  if (!result.success) throw new Error(result.issue.message)
  const tilted = BlockNodeSchema.parse(JSON.parse(JSON.stringify(result.data)))
  for (const [i, v] of source.topology.vertices.entries())
    if (v.position[1] < 4) expect(tilted.topology.vertices[i]).toEqual(v)
  expect(hit(tilted, new Vector3(3, 2.5, 0), new Vector3(-1, 0, 0))).toBe(side)
  const cap = hit(tilted, new Vector3(3, 3.5, 0), new Vector3(-1, 0, 0))
  expect(cap).toBeTruthy()
  expect(cap).not.toBe(side)
  expect(extend(tilted, cap).topology.faces).toHaveLength(18)
})

/* 以 rotation 同时旋转主体和探针，交换查询顺序并检查完全包裹 */
test('悬挑保留上部投影和底板拾取，净空贴合允许、穿入一厘米冲突', () => {
  const { node, side } = segment()
  const overhang = extend(node, side)
  expect(hit(overhang, new Vector3(3, 2.5, 0), new Vector3(-1, 0, 0))).toBe(side)
  expect(hit(overhang, new Vector3(1.5, 1, 0), new Vector3(0, 1, 0))).toBeTruthy()
  expect(hit(overhang, new Vector3(3, 1, 0), new Vector3(-1, 0, 0))).toBe('side-1')
  expect(blockDefinition.floorplan(overhang)[0]!.outer).toEqual([
    [-1, -1],
    [2, -1],
    [2, 1],
    [-1, 1],
  ])
  for (const rotation of [0, Math.PI / 5]) {
    const bounds = getAxisAlignedBounds(
      blockDefinition.getFloorPlacementVolume({ ...overhang, rotation }),
    )
    for (const [y, height, expected] of [
      [0, 1, false],
      [0, 2, false],
      [0, 2.01, true],
      [2.2, 0.3, true],
      [3, 1, false],
    ] as const) {
      const probe = getAxisAlignedBounds({
        rotation,
        position: [1.5 * Math.cos(rotation), y, -1.5 * Math.sin(rotation)],
        size: [0.5, height, 0.5],
      })
      expect(overlapsFloorVolumes(bounds, probe)).toBe(expected)
      expect(overlapsFloorVolumes(probe, bounds)).toBe(expected)
    }
  }
})

/* 宽度超过接触容差，跨在内部接缝两侧时每一侧只占 0.75 微米 */
test('悬挑内部接缝不割裂碰撞容差，净空下方仍按外边界判定', () => {
  const { node, side } = segment()
  const bounds = getAxisAlignedBounds(blockDefinition.getFloorPlacementVolume(extend(node, side)))
  for (const [y, expected] of [
    [0, false],
    [2.2, true],
  ] as const) {
    const probe = getAxisAlignedBounds({
      rotation: 0,
      position: [1, y, 0],
      size: [1.5e-6, 0.5, 0.5],
    })
    expect(overlapsFloorVolumes(bounds, probe)).toBe(expected)
    expect(overlapsFloorVolumes(probe, bounds)).toBe(expected)
  }
})

/* 独立加载只检查终态几何，编辑命令另行限制经过竖直位置的手势 */
test('允许简单凹截面，拒绝回折、自交、破洞和缓存后变形', () => {
  const node = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const degrees of [90, 115, 120]) {
    const a = (degrees * Math.PI) / 180
    for (const v of node.topology.vertices) {
      const [x, y] = v.position
      if (y === 0) continue
      const z = v.id === 't2' || v.id === 't3' ? 1 : -1
      v.position = [x, 2 - z * Math.sin(a), z * Math.cos(a)]
    }
    expect(BlockNodeSchema.safeParse(node).success).toBe(degrees !== 120)
  }
  const { node: open } = segment()
  open.topology.faces.pop()
  expect(BlockNodeSchema.safeParse(open).success).toBe(false)
})

/* 不同壳相隔或只共用一个顶点，两种情况均满足单边配对但不构成一个流形 */
test('拒绝分离壳体和夹点', () => {
  for (const pinched of [false, true]) {
    const source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
    const copy = structuredClone(source.topology)
    /* 将副本的角点 b0 与源的 t2 合并，其他 ID 全部独立 */
    function remap(id: string) {
      return pinched && id === 'b0' ? 't2' : 'copy-' + id
    }
    for (const v of copy.vertices) {
      if (pinched && v.id === 'b0') continue
      const [x, y, z] = v.position
      source.topology.vertices.push({
        id: remap(v.id),
        position: [x + (pinched ? 2 : 4), y + 2, z + 2],
      })
    }
    for (const edge of copy.edges)
      source.topology.edges.push({
        id: remap(edge.id),
        vertexIds: [remap(edge.vertexIds[0]), remap(edge.vertexIds[1])],
      })
    for (const face of copy.faces)
      source.topology.faces.push({ id: remap(face.id), vertexIds: face.vertexIds.map(remap) })
    const r = BlockNodeSchema.safeParse(source)
    if (r.success) throw new Error('非法闭合壳体通过加载')
    expect(r.error.issues[0]!.message).toContain(pinched ? '顶点邻域' : '分离')
  }
})

/* 终点余弦恢复为正也不能使水平面绕水平轴穿越竖直位置 */
test('水平面转过竖直位置后不能靠整圈绕回', () => {
  const node = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  for (const degree of [90, 115, 300, -300, 345, 360, 375]) {
    expect(
      rotateBlockComponents(
        node,
        { nodeId: node.id, selected: 'top', mode: 'face' },
        { axis: 'x', angle: (degree * Math.PI) / 180 },
      ).success,
    ).toBe(false)
  }
})

/* 在原凹角上方抬起局部平台，轮廓并集仍须保留缺口 */
test('L 形的局部加高保留凹口，向缺口挤出造成重合面时拒绝', () => {
  const source = extend(createBlockNode({ parentId: 'level', size: [2, 2, 2] }), 'side-1')
  /* 从 node 中按 axis 坐标和新增面范围查找目标逻辑面 */
  function piece(node: BlockNode, axis: number, value: number) {
    const points = new Map(
      node.topology.vertices.map(/* v 指向局部坐标 */ (v) => [v.id, v.position]),
    )
    return node.topology.faces
      .slice(-4)
      .find(
        /* f 是上次外挤新增侧壁 */ (f) =>
          f.vertexIds.every(/* id 对应逻辑面顶点 */ (id) => points.get(id)![axis] === value),
      )!.id
  }
  const l = extend(source, piece(source, 2, 1))
  const raised = extend(l, piece(l, 1, 2))
  expect(blockDefinition.floorplan(raised)[0]!.outer).toHaveLength(6)
  const body = getAxisAlignedBounds(blockDefinition.getFloorPlacementVolume(raised))
  const notch = getAxisAlignedBounds({ position: [0.75, 0, 1.5], rotation: 0, size: [0.5, 3, 0.5] })
  expect(overlapsFloorVolumes(notch, body)).toBe(false)
  expect(extrudeBlockFace(l, piece(l, 0, 1), 0.5).success).toBe(false)
})

/** 连续编辑同一分段斜柱，复用投影后的占用必须与重新加载的独立节点完全一致 */
test('多段斜柱抬高顶面和外挤端面与冷启动结果一致', () => {
  let source = createBlockNode({ parentId: 'level', size: [2, 2, 2] })
  const selection = { nodeId: source.id, mode: 'face' as const, selected: 'side-1' }
  for (let i = 0; i < 6; i++) {
    source = extend(source, selection.selected)
    if (i % 2) continue
    const tilted = translateBlockComponents(source, selection, [0, 0.5, 0])
    if (!tilted.success) throw new Error(tilted.issue.message)
    source = tilted.data
  }
  const original = structuredClone(source)
  const positions = new Map(
    source.topology.vertices.map(/** v 的高度用于定位末段水平顶面 */ (v) => [v.id, v.position[1]]),
  )
  const height = Math.max(...positions.values())
  const top = source.topology.faces
    .slice(-4)
    .find(
      /** f 位于最后一次外挤生成的四个侧壁中 */ (f) =>
        f.vertexIds.every(/** id 指向顶面的角点 */ (id) => positions.get(id) === height),
    )!
  for (const selected of [top.id, selection.selected]) {
    for (const distance of [0.25, 0.5, 0.25]) {
      const result =
        selected === top.id
          ? translateBlockComponents(source, { ...selection, selected }, [0, distance, 0])
          : extrudeBlockFace(source, selected, distance)
      if (!result.success) throw new Error(result.issue.message)
      const cold = BlockNodeSchema.parse(structuredClone(result.data))
      expect(blockDefinition.getFloorPlacementVolume(result.data)).toEqual(
        blockDefinition.getFloorPlacementVolume(cold),
      )
    }
  }
  expect(source).toEqual(original)
})

/* 两件悬挑投影重合时交换候选与邻居 */
test('两个悬挑仅上下贴合时允许放置', () => {
  const { node, side } = segment()
  const top = extend(node, side)
  /* 上件降低一厘米后才与下件重叠 */
  const upper = getAxisAlignedBounds(blockDefinition.getFloorPlacementVolume(top))
  for (const [dy, expected] of [
    [3, false],
    [2.99, true],
  ] as const) {
    const next = getAxisAlignedBounds(
      blockDefinition.getFloorPlacementVolume({ ...top, position: [0, dy, 0] }),
    )
    expect(overlapsFloorVolumes(upper, next)).toBe(expected)
    expect(overlapsFloorVolumes(next, upper)).toBe(expected)
  }
})
