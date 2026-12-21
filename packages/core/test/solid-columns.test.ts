/** 验证闭面接触边界及多层实体分区，不依赖渲染和节点注册 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */
import { difference } from 'polyclip-ts'
import { expect, test, vi } from 'vitest'
import {
  buildSolidColumns,
  firstInvalidFaceContact,
  getAxisAlignedBounds,
  invalidFaceContact,
  overlapsFloorVolumes,
  preparePlanarFace,
} from '../src/index.js'

/** 保留实际几何运算，按差集调用判断同形分片是否意外退回全量裁剪 */
vi.mock('polyclip-ts', { spy: true })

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

/** 先扫到左侧错误时仍应报告原面序右侧的首个错误，区间端点相等也要精判 */
test('面接触扫描保留边界和原始错误下标', () => {
  /** x 为不共享顶点的方形左端点 */
  function square(x: number) {
    return face([
      [x, 0, 0],
      [x + 1, 0, 0],
      [x + 1, 1, 0],
      [x, 1, 0],
    ])
  }
  expect(firstInvalidFaceContact([square(10), square(0), square(11), square(1)])).toBe(2)
  expect(firstInvalidFaceContact([square(10), square(0), square(11.01)])).toBeUndefined()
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

/** 唯一顶面直接提供投影，复用结果必须保留当前输入坐标的零值符号 */
test('投影从负零变为正零时不沿用旧轮廓', () => {
  const key = {}
  const faces: Point[][] = [
    [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    [
      [-0, 1, 0],
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
  ]
  const top = faces[1]!
  expect(buildSolidColumns(faces, key).footprint.outer[0]![0]).toBe(-0)
  top[0]![0] = 0
  expect(buildSolidColumns(faces, key)).toStrictEqual(buildSolidColumns(faces))
})

/** 相邻顶面只改变高度，合并、拆开和再次合并都必须与独立计算一致 */
test('相同投影在水平分片改变分组时重算', () => {
  const key = {}
  const faces: Point[][] = [
    [
      [0, 0, 0],
      [2, 0, 0],
      [2, 0, 1],
      [0, 0, 1],
    ],
    [
      [0, 1, 0],
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
    ],
    [
      [1, 1, 0],
      [1, 1, 1],
      [2, 1, 1],
      [2, 1, 0],
    ],
  ]
  for (const height of [1, 2, 3, 1]) {
    for (const point of faces[2]!) point[1] = height
    const result = buildSolidColumns(faces, key)
    expect(result).toEqual(buildSolidColumns(faces))
    expect(result.parts).toHaveLength(height === 1 ? 1 : 2)
  }
})

/** 斜边两侧各有一对同形面，投影包围盒相同。改变侧向跨度后两块仍应各用自己的高度 */
test('倾斜分段侧向拉伸保留上下配对，错缝时按交叉轮廓重新分区', () => {
  const key = {}
  for (const width of [2, 3, 1.25]) {
    /** 分片跨同一个矩形的对角线，下表面刻意交换面序和起始角点 */
    const faces: Point[][] = [
      [
        [0, 3, 0],
        [width, 3, 1],
        [width, 3, 0],
      ],
      [
        [0, 4, 0],
        [0, 4, 1],
        [width, 4, 1],
      ],
      [
        [0, 1, 1],
        [0, 1, 0],
        [width, 1, 1],
      ],
      [
        [width, 0, 0],
        [width, 0, 1],
        [0, 0, 0],
      ],
    ]
    vi.mocked(difference).mockClear()
    const { parts } = buildSolidColumns(faces, key)
    expect(difference).not.toHaveBeenCalled()
    expect(parts).toHaveLength(2)
    for (const part of parts) {
      const right = part.vertices.some(/** p 为右下角投影 */ (p) => p[0] === width && p[2] === 0)
      const heights = part.vertices.map(/** p 为分片角点 */ (p) => p[1])
      expect([Math.min(...heights), Math.max(...heights)]).toEqual(right ? [0, 3] : [1, 4])
    }
    /** 改用另一条对角线拆分底板，包围盒不变但交叉处需要四个分区 */
    faces[2] = [
      [0, 1, 0],
      [width, 1, 0],
      [0, 1, 1],
    ]
    faces[3] = [
      [width, 0, 0],
      [width, 0, 1],
      [0, 0, 1],
    ]
    const crossed = buildSolidColumns(faces, key)
    expect(difference).toHaveBeenCalled()
    expect(crossed.parts).toHaveLength(4)
    expect(crossed).toEqual(buildSolidColumns(faces))
  }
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

/** 两层投影沿同一轴贯穿，窄条宽度小于摆放容差时仍需保留全部上下表面 */
test('矩形分区保留极窄条带，换轴、改高度和外部写入不会污染复用结果', () => {
  const key = {}
  const width = 2 ** -24
  /** swap 切换分区轴，start 为窄条起点，height 为上层顶高 */
  function strips(swap: boolean, start: number, height: number) {
    /** a 和 b 为条带边界，y 为板面高度，up 控制法线方向 */
    function plate(a: number, b: number, y: number, up: boolean) {
      const ring: Point[] = [
        [a, y, 0],
        [b, y, 0],
        [b, y, 1],
        [a, y, 1],
      ]
      if (swap) for (const p of ring) [p[0], p[2]] = [p[2], p[0]]
      return up !== swap ? ring.reverse() : ring
    }
    return [
      plate(0, 3, 0, false),
      plate(start, start + width, 1, true),
      plate(start, start + width, 2, false),
      plate(0, 3, height, true),
    ]
  }
  for (const swap of [false, true]) {
    for (const start of [1, 1 + width]) {
      for (const height of [3, 4]) {
        const faces = strips(swap, start, height)
        const result = buildSolidColumns(faces, key)
        expect(result).toEqual(buildSolidColumns(faces))
        expect(result.parts).toHaveLength(4)
        const narrow = result.parts.filter(
          /** part 的投影完全落在窄条内 */ (part) =>
            part.vertices.every(
              /** p 为凸片角点 */ (p) => {
                const x = p[swap ? 2 : 0]
                return x === start || x === start + width
              },
            ),
        )
        expect(narrow).toHaveLength(2)
        expect(narrow[1]!.vertices[1]![1]).toBe(height)
        result.footprint.outer[0]![0] = 100
        faces[0]![0]![0] = 200
      }
    }
  }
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
