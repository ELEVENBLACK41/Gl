/** 三维 SAT 的高度、边叉积、接触容差与二维剖分接缝回归 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import {
  CONTACT_TOLERANCE,
  type ConvexPolyhedron,
  getAxisAlignedBounds,
  getConvexBounds,
} from '../src/spatial/collision/aabb.js'
import { overlapsFloorVolumes } from '../src/spatial/collision/sat.js'

type Point = ConvexPolyhedron['vertices'][number]
const faces = [
  [0, 1, 2, 3],
  [4, 7, 6, 5],
  [0, 4, 5, 1],
  [1, 5, 6, 2],
  [2, 6, 7, 3],
  [3, 7, 4, 0],
]

/* transform 将单位立方体的符号角点映到测试实体，面环绕向始终一致 */
function hull(transform: (x: number, y: number, z: number) => Point) {
  const vertices: Point[] = []
  for (const y of [-1, 1]) {
    vertices.push(
      transform(-1, y, -1),
      transform(1, y, -1),
      transform(1, y, 1),
      transform(-1, y, 1),
    )
  }
  return getConvexBounds({ vertices, faces })
}

/* center 为三维中心，size 是局部长宽尺寸，angle 为绕 Y 的弧度 */
function cuboid(center: Point, size: Point = [2, 2, 2], angle = 0) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return hull(
    /* 将局部半尺寸旋转后平移 */ (x, y, z) => [
      center[0] + (x * size[0] * c + z * size[2] * s) / 2,
      center[1] + (y * size[1]) / 2,
      center[2] + (z * size[2] * c - x * size[0] * s) / 2,
    ],
  )
}

/* a、b 为已派生范围的实体，交换输入后结果都应等于 expected */
function both(
  a: Parameters<typeof overlapsFloorVolumes>[0],
  b: Parameters<typeof overlapsFloorVolumes>[1],
  expected: boolean,
) {
  expect(overlapsFloorVolumes(a, b)).toBe(expected)
  expect(overlapsFloorVolumes(b, a)).toBe(expected)
}

/* 顶宽深 1 m，底宽深 2 m，高 2 m */
const frustum = hull(
  /* 顶面按一半比例取角点 */ (x, y, z) => [x * (y > 0 ? 0.5 : 1), y + 1, z * (y > 0 ? 0.5 : 1)],
)

/* 在相同水平位置改变探针高度，同时验证完全包含 */
test('棱台上部留空、下部穿入，凸体与原有长方体结果一致', () => {
  for (const [y, expected] of [
    [1.6, false],
    [0.1, true],
  ] as const) {
    both(
      frustum,
      getAxisAlignedBounds({ position: [0.85, y, 0], size: [0.1, 0.2, 0.1], rotation: 0 }),
      expected,
    )
    both(frustum, cuboid([0.85, y + 0.1, 0], [0.1, 0.2, 0.1]), expected)
  }
  both(frustum, cuboid([0, 1, 0], [0.1, 0.1, 0.1]), true)
})

/* 斜面方程 x + y/4 = 1，斜面上的接触深度按单位法线度量 */
test('斜面贴边和米制容差不受边长影响', () => {
  for (const depth of [0, 0.99, 1.01]) {
    const x = 0.85 - depth * CONTACT_TOLERANCE * Math.hypot(1, 0.25)
    both(frustum, cuboid([x, 1.1, 0], [0.2, 0.2, 0.2]), depth > 1)
  }
})

/* 沿局部坐标轴平移两个同时旋转的立方体，面、边、点相接均放行 */
test('旋转后面边点接触、近似平行和重叠', () => {
  for (const angle of [Math.PI / 4, 1e-10]) {
    const a = cuboid([0, 0, 0], [2, 2, 2], angle)
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    for (const [y, z] of [
      [0, 0],
      [0, 2],
      [2, 2],
    ] as const) {
      both(a, cuboid([2 * c + z * s, y, z * c - 2 * s], [2, 2, 2], angle), false)
    }
    both(a, cuboid([1.99 * c, 0, -1.99 * s], [2, 2, 2], angle + 1e-12), true)
  }
})

/* 两根长杆在全部六个面法线上重叠，仅长边叉积方向 (0,1,-1) 能分开它们 */
test('异面长边必须检查叉积轴', () => {
  const a = cuboid([0, 0, 0], [6, 0.2, 0.2])
  for (const gap of [0, 1]) {
    const b = hull(
      /* 三个正交方向分别为 (1,1,1)、(1,-1,0)、(1,1,-2) */ (x, y, z) => {
        const u = x * Math.sqrt(3)
        const v = (y * 0.1) / Math.sqrt(2)
        const w = (z * 0.1) / Math.sqrt(6)
        return [u + v + w, u - v + w + gap, u - 2 * w - gap]
      },
    )
    both(a, b, gap === 0)
  }
})

/* 两杆长轴夹角约 1.4e-10 弧度，沿 Y、Z 的跨度仍足以遮住各自的间隙 */
test('近似平行长边的微小叉积仍能提供有效分离轴', () => {
  const a = cuboid([0, 0, 0], [2e10, 0.2, 0.2])
  for (const gap of [0, 0.5]) {
    const b = hull(
      /* 沿 X 错切长杆，两条短边在 YZ 平面内旋转 */ (x, y, z) => [
        x * 1e10,
        x + 0.1 * y + 0.05 * z + gap,
        x + 0.1 * z - 0.05 * y - gap,
      ],
    )
    both(a, b, gap === 0)
  }
})

/* 大范围的投影原点不能使被包含的小探针丢失厚度 */
test('极宽实体与内部小凸体的交集仍按米制尺寸判断', () => {
  const wide = hull(/* 两端相减会超出双精度有限范围 */ (x, y, z) => [x * 1e308, y, z])
  both(wide, cuboid([0, 0, 0], [0.01, 0.01, 0.01]), true)
  both(wide, wide, true)
  const offset = hull(
    /* YZ 截面为菱形，包围范围与 wide 重叠，斜面与其棱边仍有间隙 */
    (x, y, z) => [x * 1e308, 1.8 + (y + z) / 2, 1.8 + (z - y) / 2],
  )
  both(wide, offset, false)
  const b = 1.6e308
  const tetrahedron = getConvexBounds({
    vertices: [
      [b, b, 0],
      [b, 0, b],
      [0, b, b],
      [b, b, b],
    ],
    faces: [
      [0, 1, 2],
      [0, 3, 1],
      [1, 3, 2],
      [2, 3, 0],
    ],
  })
  both(tetrahedron, tetrahedron, true)
})

/* 复用同一凹口和内孔坐标，旋转探针的投影在空隙中不应产生误挡 */
test('凹形与带孔轮廓按真实凸片判断', () => {
  for (const footprint of [
    {
      outer: [
        [0, 0],
        [3, 0],
        [3, 1],
        [1, 1],
        [1, 3],
        [0, 3],
      ],
    },
    {
      outer: [
        [0, 0],
        [3, 0],
        [3, 3],
        [0, 3],
      ],
      holes: [
        [
          [1, 1],
          [1, 2],
          [2, 2],
          [2, 1],
        ],
      ],
    },
  ] as const) {
    const bounds = getAxisAlignedBounds({ footprint, minY: 0, maxY: 2 })
    both(bounds, cuboid([1.5, 1, 1.5], [0.5, 1, 0.5], Math.PI / 4), false)
    both(bounds, cuboid([1.5, 1, 1.5], [1, 1, 1]), false)
    both(bounds, cuboid([1.49, 1, 1.5], [1, 1, 1]), true)
    both(bounds, frustum, true)
  }
})

/* 同高的两个孔会使剖分边跨过真实孔壁与孔间内部接缝 */
test('共线双孔的孔壁仍应用接触容差，孔间接缝不漏判', () => {
  const bounds = getAxisAlignedBounds({
    footprint: {
      outer: [
        [0, 0],
        [8, 0],
        [8, 8],
        [0, 8],
      ],
      holes: [
        [
          [1, 1],
          [1, 2],
          [2, 2],
          [2, 1],
        ],
        [
          [3, 1],
          [3, 2],
          [4, 2],
          [4, 1],
        ],
      ],
    },
    minY: 0,
    maxY: 2,
  })
  both(bounds, cuboid([1.0999995, 1, 1.5], [0.2, 1, 0.2]), false)
  both(bounds, cuboid([1.5, 1, 1.1], [0.2, 1, 0.2]), false)
  both(bounds, cuboid([1.5, 1, 1.0999995], [0.2, 1, 0.2]), false)
  both(
    bounds,
    getAxisAlignedBounds({ position: [1.5, 0.5, 1.0999995], size: [0.2, 1, 0.2], rotation: 0 }),
    false,
  )
  both(bounds, cuboid([1.5, 1, 1.099998], [0.2, 1, 0.2]), true)
  both(bounds, cuboid([2.5, 1, 1], [1.2e-6, 1, 1.2e-6]), true)
})

/* 凸体宽度只略大于容差，剖分对角线不得从两侧重复扣除容差 */
test('内部接缝不漏判，真实外边界和薄片仍按米制容差放行', () => {
  const bounds = getAxisAlignedBounds({
    footprint: {
      outer: [
        [0, 0],
        [3, 0],
        [3, 1],
        [1, 1],
        [1, 3],
        [0, 3],
      ],
    },
    minY: 0,
    maxY: 1,
  })
  for (const angle of [0, Math.PI / 4]) {
    both(bounds, cuboid([0.5, 0.5, 0.5], [1.2e-6, 1, 1.2e-6], angle), true)
    both(bounds, cuboid([1, 0.5, 2], [1.2e-6, 1, 1.2e-6], angle), false)
  }
  both(bounds, cuboid([0.5, 0.5, 0.5], [0.5e-6, 1, 0.5], Math.PI / 4), false)
})
