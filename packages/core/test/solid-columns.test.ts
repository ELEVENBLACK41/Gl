/** 验证闭面接触边界及多层实体分区，不依赖渲染和节点注册 */
/* 最后修改时间：2026-12-17；Edit By 性感蟑螂-Sliye */
import { expect, test } from 'vitest'
import {
  buildSolidColumns,
  getAxisAlignedBounds,
  invalidFaceContact,
  overlapsFloorVolumes,
  preparePlanarFace,
} from '../src/index.js'

type Point = [number, number, number]
/* points 是位于水平测试平面或纵向三角面上的有序点 */
function face(points: Point[]) {
  const [a, b, c] = points as [Point, Point, Point]
  const u = b[0] - a[0],
    v = b[1] - a[1],
    w = b[2] - a[2]
  const x = c[0] - a[0],
    y = c[1] - a[1],
    z = c[2] - a[2]
  const normal: Point = [v * z - w * y, w * x - u * z, u * y - v * x]
  return preparePlanarFace({
    points,
    normal,
    first: a,
    /* p 相对测试平面的方向 */ side(p) {
      return Math.sign(
        (p[0] - a[0]) * normal[0] + (p[1] - a[1]) * normal[1] + (p[2] - a[2]) * normal[2],
      )
    },
  })
}

/* 精确交点在上边以内，但求浮点交点会将纵坐标舍入到 1 */
test('穿过极窄面时计数不使用近似交点', () => {
  const y = 1 - 2 ** -50,
    d = 1 - 2 ** -53
  const a = face([
    [0, y, 0],
    [1, y, 0],
    [1, 1, 0],
    [0, 1, 0],
  ])
  const b = face([
    [0.25, 1, 1],
    [0.25, d, -3],
    [0.75, d, -3],
  ])
  expect(invalidFaceContact(a, b)).toBe(true)
  expect(invalidFaceContact(b, a)).toBe(true)
})

/* 接触点只有在两个面使用同一顶点时才允许 */
test('区分共享边、非共享边贴面、顶点触面与共面覆盖', () => {
  const a: Point = [0, 0, 0],
    b: Point = [1, 0, 0]
  const base = face([a, b, [1, 1, 0], [0, 1, 0]])
  expect(invalidFaceContact(base, face([b, a, [0, -1, 0]]))).toBe(false)
  expect(invalidFaceContact(base, face([b, a, [0.5, 0.5, 0]]))).toBe(true)
  expect(
    invalidFaceContact(
      base,
      face([
        [0.1, 0.1, 0],
        [0.5, 0.1, 0],
        [0.5, 0.1, 1],
      ]),
    ),
  ).toBe(true)
  expect(
    invalidFaceContact(
      base,
      face([
        [0.5, 0.5, 0],
        [0.5, 0.75, 1],
        [0.1, 0.2, 1],
      ]),
    ),
  ).toBe(true)
  expect(
    invalidFaceContact(
      base,
      face([
        [1, 0, 0],
        [0, 0, 0],
        [0, -1, 0],
      ]),
    ),
  ).toBe(true)
})

/* 40 级台阶与垂直方向的底板分片，竖直面不参与投影 */
test('共面底板先合并，台阶不产生交叉分片', () => {
  const faces: Point[][] = []
  for (let i = 0; i < 40; i++) {
    const j = i + 1
    faces.push(
      [
        [0, 0, i],
        [40, 0, i],
        [40, 0, j],
        [0, 0, j],
      ],
      [
        [i, j, 0],
        [i, j, 40],
        [j, j, 40],
        [j, j, 0],
      ],
    )
  }
  expect(buildSolidColumns(faces).parts).toHaveLength(40)
})

/* C 形截面的两翼在局部投影重合，保留中间的净空 */
test('同一投影分区保留多段占用', () => {
  const faces: Point[][] = []
  /* x 为水平起点，end 为终点，y 为板面高度，up 决定外向绕序 */
  function plate(x: number, end: number, y: number, up: boolean) {
    const ring: Point[] = [
      [x, y, 0],
      [end, y, 0],
      [end, y, 1],
      [x, y, 1],
    ]
    faces.push(up ? ring.reverse() : ring)
  }
  plate(0, 2, 0, false)
  plate(1, 2, 1, true)
  plate(1, 2, 2, false)
  plate(0, 2, 3, true)
  const { parts } = buildSolidColumns(faces)
  const layers = parts.filter(
    /* part 仅取右侧两翼 */ (part) => part.vertices.every(/* p 是凸片顶点 */ (p) => p[0] >= 1),
  )
  expect(
    layers.map(
      /* part 的底高和顶高 */ (part) => {
        const y = part.vertices.map(/* p 为角点 */ (p) => p[1])
        return [Math.min(...y), Math.max(...y)]
      },
    ),
  ).toEqual([
    [0, 1],
    [2, 3],
  ])
})

/* 两只脚在 Z 方向分开，探针分别蹭到相反的外侧面，不能把两个接触相加 */
test('不同位置的浅接触不跨空隙合并', () => {
  /* left、right、back、front 是两个支脚和连接板的投影范围，y 是外向板面高度 */
  function plate(left: number, right: number, back: number, front: number, y: number, up: boolean) {
    const ring: Point[] = [
      [left, y, back],
      [right, y, back],
      [right, y, front],
      [left, y, front],
    ]
    return up ? ring.reverse() : ring
  }
  const { parts, footprint } = buildSolidColumns([
    plate(-1, 1, 0, 3, 3, true),
    plate(-1, 0, 0, 1, 0, false),
    plate(0, 1, 2, 3, 0, false),
    plate(0, 1, 0, 1, 2, false),
    plate(-1, 1, 1, 2, 2, false),
    plate(-1, 0, 2, 3, 2, false),
  ])
  const body = getAxisAlignedBounds({ parts, footprint, boundary: { vertices: [], faces: [] } })
  for (const [width, expected] of [
    [1.5e-6, false],
    [3e-6, true],
  ] as const) {
    const probe = getAxisAlignedBounds({ position: [0, 0, 1.5], rotation: 0, size: [width, 1, 3] })
    expect(overlapsFloorVolumes(body, probe)).toBe(expected)
    expect(overlapsFloorVolumes(probe, body)).toBe(expected)
  }
})
