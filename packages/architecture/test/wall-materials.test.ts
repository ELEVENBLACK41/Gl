/** 验证直墙和弧墙的墙面槽位、方向、节点拾取与三维选中标记 */
/* 最后修改时间：2026-12-23；Edit By 性感蟑螂-Sliye */

import {
  BoxGeometry,
  ExtrudeGeometry,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Shape,
  Vector2,
  Vector3,
} from 'three'
import { expect, test } from 'vitest'
import { buildJoinedWallPlans, buildRectangleWallSegments, createWallNode } from '../src/index.js'
import { buildWallCurveFootprint } from '../src/render.js'
import { buildWallCurveMesh, createWallCurveRaycast } from '../src/wall/curve-mesh.js'
import { groupWallFaces } from '../src/wall/render.js'
import { getWallSelection } from '../src/wall/selection.js'
import { getWallCurveFrame } from '../src/wall/wall-curve.js'

test('弧墙拾取按真实弧面保留墙 ID，排除内弧空隙', /** 正反弯的相邻采样点之间各取一条竖直射线 */ () => {
  for (const offset of [0.5, -0.5]) {
    const wall = createWallNode({ parentId: 'level', start: [-2, 0], end: [2, 0], height: 3 })
    const plan = buildWallCurveFootprint(wall, offset)!
    const geometry = buildWallCurveMesh(plan, wall.height, { cap: 0, a: 1, b: 2 })
    const mesh = new Mesh(geometry, new MeshStandardMaterial())
    mesh.raycast = createWallCurveRaycast(plan, wall.height)
    mesh.name = wall.id
    mesh.position.set(12, 6, 9)
    mesh.rotation.y = 0.7
    mesh.updateMatrixWorld()
    const { point, normal } = getWallCurveFrame(plan.curve, 1 / (plan.outer.length - 2))!
    /** distance 是向内弧一侧的偏移，返回最近可见命中 */
    function pick(distance: number) {
      const d = Math.sign(offset) * distance
      const origin = new Vector3(point[0] + normal[0] * d, 5, point[1] + normal[1] * d)
      return new Raycaster(mesh.localToWorld(origin), new Vector3(0, -1, 0)).intersectObject(
        mesh,
      )[0]
    }
    expect(pick(-0.0999)?.object.name).toBe(wall.id)
    expect(pick(0.1001)).toBeUndefined()
    expect(pick(0)?.point.y).toBeCloseTo(9)
    geometry.dispose()
    mesh.material.dispose()
  }
})

test('水平射线分别命中内外弧和端盖，空弦与裁剪范围外不命中', /** 半圆沿负 Z 展开 */ () => {
  const wall = createWallNode({ parentId: 'level', start: [-2, 0], end: [2, 0], height: 3 })
  const plan = buildWallCurveFootprint(wall, 2)!
  const mesh = new Mesh(
    buildWallCurveMesh(plan, 3, { cap: 0, a: 1, b: 2 }),
    new MeshStandardMaterial(),
  )
  mesh.raycast = createWallCurveRaycast(plan, wall.height)
  /** x、z 为水平起点，dz 指定射线方向，far 是最远拾取距离 */
  function hitAt(x: number, z: number, dz: number, far = Infinity) {
    return new Raycaster(new Vector3(x, 1, z), new Vector3(0, 0, dz), 0, far).intersectObject(
      mesh,
    )[0]
  }
  expect(hitAt(0, 0, -1)?.distance).toBeCloseTo(1.9, 10)
  expect(hitAt(0, -3, 1)?.distance).toBeCloseTo(0.9, 10)
  expect(hitAt(2, 1, -1)?.distance).toBeCloseTo(1, 10)
  expect(hitAt(-2, 1, -1)?.distance).toBeCloseTo(1, 10)
  expect(hitAt(0, -3, 1, 0.89)).toBeUndefined()
  expect(
    new Raycaster(new Vector3(0, 4, 0), new Vector3(0, -1, 0)).intersectObject(mesh),
  ).toHaveLength(0)
  mesh.material.dispose()
  mesh.geometry.dispose()
})

test('双视口拒绝转为局部 Float32 后内外边重合的弧墙', /** 半圆在墙端附近的两面会合并 */ () => {
  const thin = { start: [0, 0], end: [4, 0], thickness: 1e-9 } as const
  expect(buildWallCurveFootprint(thin, 2)).toBeNull()
})

test('弧墙顶底逐点复用二维墙带，正反弯与半圆的所有三角形均朝外', /** 远坐标斜墙在弦中点附近建网 */ () => {
  const wall = { start: [1e8, 1e8], end: [1e8 + 3, 1e8 + 4], thickness: 0.2 } as const
  for (const offset of [0.5, -0.5, 2.5, -2.5, 1e-12]) {
    const plan = buildWallCurveFootprint(wall, offset)!
    const geometry = buildWallCurveMesh(plan, 2.7, { cap: 0, a: 1, b: 2 })
    const positions = geometry.getAttribute('position')
    const normals = geometry.getAttribute('normal')
    const index = geometry.getIndex()!
    const [cx, cz] = plan.curve.chord.center
    const footprint = new Set(
      plan.outer.map(
        /** p 与网格采用相同的局部浮点精度 */ (p) =>
          [Math.fround(p[0] - cx), Math.fround(p[1] - cz)].join(','),
      ),
    )
    const levels = [new Set<string>(), new Set<string>()]
    for (let i = 0; i < positions.count; i++) {
      const y = positions.getY(i)
      expect(y === 0 || y === Math.fround(2.7)).toBe(true)
      levels[y === 0 ? 0 : 1]!.add([positions.getX(i), positions.getZ(i)].join(','))
    }
    expect(levels).toEqual([footprint, footprint])
    expect(index.count).toBe((4 * (plan.outer.length / 2 - 1) + 2) * 6)
    const a = new Vector3()
    const b = new Vector3()
    const c = new Vector3()
    const normal = new Vector3()
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(positions, index.getX(i))
      b.fromBufferAttribute(positions, index.getX(i + 1))
      c.fromBufferAttribute(positions, index.getX(i + 2))
      const outward = b.sub(a).cross(c.sub(a)).normalize()
      for (let k = i; k < i + 3; k++) {
        normal.fromBufferAttribute(normals, index.getX(k))
        expect(outward.dot(normal)).toBeGreaterThan(0.999)
      }
    }
    geometry.dispose()
  }
})

test('弧墙保持 A/B 面、端盖硬边与空弦，零弓高和非法输入不生成假弧', /** 从真实弧中点和端点射入 */ () => {
  const wall = { start: [-2, 0], end: [2, 0], thickness: 0.2 } as const
  expect(buildWallCurveFootprint(wall, 0)?.curve.arc).toBeNull()
  expect(buildWallCurveFootprint(wall, 2.1)).toBeNull()
  for (const offset of [0.5, -0.5, 2, -2]) {
    const plan = buildWallCurveFootprint(wall, offset)!
    const geometry = buildWallCurveMesh(plan, 3, { cap: 0, a: 1, b: 2 })
    const materials = [
      new MeshStandardMaterial(),
      new MeshStandardMaterial(),
      new MeshStandardMaterial(),
    ]
    const mesh = new Mesh(geometry, materials)
    const middle = new Vector3(0, 1.5, -offset)
    expect(geometry.groups).toHaveLength(3)
    expect(hit(mesh, new Vector3(0, 0, 0.5), middle)).toBe(1)
    expect(hit(mesh, new Vector3(0, 0, -0.5), middle)).toBe(2)
    expect(hit(mesh, new Vector3(0, 3, 0), middle)).toBe(0)
    expect(hit(mesh, new Vector3(0, -3, 0), middle)).toBe(0)
    const halfAngle = plan.curve.arc!.angle / 2
    const outward = new Vector3(-Math.cos(halfAngle), 0, Math.sign(offset) * Math.sin(halfAngle))
    expect(hit(mesh, outward, new Vector3(-2, 1.5, 0))).toBe(0)
    const empty = new Raycaster(new Vector3(0, 5, 0), new Vector3(0, -1, 0))
    expect(empty.intersectObject(mesh)).toHaveLength(0)
    geometry.dispose()
    for (const material of materials) material.dispose()
  }
})

test('远坐标墙的两侧虚线保留墙厚与端部间距', /** 绝对坐标直接转 Float32 会丢失两侧偏移 */ () => {
  const wall = createWallNode({
    start: [1e8, 0],
    end: [1e8, 4],
    parentId: 'level',
    height: 3,
  })
  const { center, positions } = getWallSelection(wall)!
  expect(center).toEqual([1e8, 2])
  expect(positions).toHaveLength(24)
  expect(positions[0]).toBeGreaterThan(wall.thickness / 2)
  expect(positions[12]).toBeLessThan(-wall.thickness / 2)
  expect(positions[2]).toBeGreaterThan(-2)
  expect(positions[8]).toBeLessThan(2)
})

/* mesh 为同一正式墙，从 offset 指定的方向对准 target 检查材质槽和拾取对象 */
function hit(mesh: Mesh, offset: Vector3, target = new Vector3(0, 1.5, 0)) {
  mesh.updateMatrixWorld()
  const ray = new Raycaster(target.clone().add(offset), offset.clone().normalize().negate())
  const [result] = ray.intersectObject(mesh)
  expect(result?.object).toBe(mesh)
  return result?.face?.materialIndex
}

/* 平端墙的局部 +Z 为 A 面，绕 Y 旋转后保持与存储方向一致 */
test('平端墙旋转后两侧可区分，墙顶、墙底和外露端面属于封边', () => {
  const geometry = new BoxGeometry(4, 3, 0.2)
  groupWallFaces(geometry)
  const mesh = new Mesh(geometry, [
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
  ])
  mesh.position.y = 1.5
  mesh.rotation.y = -Math.PI / 2
  expect(hit(mesh, new Vector3(-3, 0, 0))).toBe(1)
  expect(hit(mesh, new Vector3(3, 0, 0))).toBe(2)
  expect(hit(mesh, new Vector3(0, 4, 0))).toBe(0)
  expect(hit(mesh, new Vector3(0, -4, 0))).toBe(0)
  expect(hit(mesh, new Vector3(0, 0, 4))).toBe(0)
  expect(hit(mesh, new Vector3(0, 0, -4))).toBe(0)
})

/* 直角短臂把内角拉离原偏移线，沿长墙延伸的边仍是 A 面 */
test('短墙限长后，轻微倾斜的长墙侧面不能变成灰色封边', () => {
  const main = createWallNode({ start: [0, 0], end: [4, 0], parentId: 'level', height: 3 })
  const short = createWallNode({ start: [0, 0], end: [0, 0.15], parentId: 'level', height: 3 })
  const plan = buildJoinedWallPlans([main, short]).get(main.id)!
  const shape = new Shape(
    plan.outer.map(/* [x, z] 移到长墙中心 */ ([x, z]) => new Vector2(x - 2, -z)),
  )
  const geometry = new ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false })
  groupWallFaces(geometry, { normal: [0, 1], center: [2, 0] }, plan)
  const mesh = new Mesh(geometry, [
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
  ])
  mesh.rotation.x = -Math.PI / 2
  expect(hit(mesh, new Vector3(0, 0, 1))).toBe(1)
  expect(hit(mesh, new Vector3(0, 0, -1))).toBe(2)
})

/* 旧墙网生成重合内角，拉伸合并重复点后，两条对称的斜分界仍应使用封边 */
test('极窄外框合并顶点后侧壁槽位不偏移', () => {
  const edges = buildRectangleWallSegments([0, 0], [4, 0.1])
  edges.push({ start: [0, 0], end: [4, 0.1] }, { start: [0, 0.1], end: [4, 0] })
  const walls = edges.map(
    /* segment 是原始外框或未拆对角线 */ (segment) =>
      createWallNode({ ...segment, parentId: 'level', height: 3 }),
  )
  const plan = buildJoinedWallPlans(walls).get(walls[0]!.id)!
  const shape = new Shape(
    plan.outer.map(/* 转换底墙楼层坐标 [x, z] */ ([x, z]) => new Vector2(x - 2, -z)),
  )
  const geometry = new ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false })
  groupWallFaces(geometry, { normal: [0, 1], center: [2, 0] }, plan)
  const mesh = new Mesh(geometry, [
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
  ])
  mesh.rotation.x = -Math.PI / 2
  for (const x of [-1, 1]) expect(hit(mesh, new Vector3(0, 0, 1), new Vector3(x, 1.5, 0))).toBe(0)
  expect(hit(mesh, new Vector3(0, 0, -1))).toBe(2)
})

/* sign 控制墙的存储方向，固定射线从同一物理侧面命中反向重建的墙 */
test.each([1, -1])('斜墙接角重建后按墙向 %i 识别 A/B 面', (sign) => {
  const wall = createWallNode({
    start: [-2 * sign, -2 * sign],
    end: [2 * sign, 2 * sign],
    parentId: 'level',
    height: 3,
  })
  const adjacent = createWallNode({ start: [2, 2], end: [4, 1], parentId: 'level', height: 3 })
  const plan = buildJoinedWallPlans([wall, adjacent]).get(wall.id)!
  const shape = new Shape(
    plan.outer.map(/* 将实际接角顶点 [x, z] 映射到拉伸平面 */ ([x, z]) => new Vector2(x, -z)),
  )
  const geometry = new ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false })
  const normal = [-sign * Math.SQRT1_2, sign * Math.SQRT1_2] as const
  groupWallFaces(geometry, { normal, center: [0, 0] }, plan)
  const mesh = new Mesh(geometry, [
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
    new MeshStandardMaterial(),
  ])
  mesh.rotation.x = -Math.PI / 2
  expect(hit(mesh, new Vector3(-2, 0, 2))).toBe(sign === 1 ? 1 : 2)
  expect(hit(mesh, new Vector3(2, 0, -2))).toBe(sign === 1 ? 2 : 1)
  expect(hit(mesh, new Vector3(0, 4, 0))).toBe(0)
  expect(hit(mesh, new Vector3(-4, 0, -4))).toBe(0)
})
