/** 复验多边形交集的分片、孔洞、方向和远坐标精度 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { type FloorPlanRing, getPolygonIntersectionArea } from '../src/index.js'

test.each([0, 100000])(
  'M5-4d 平移 %s 后两个分片均计入，内孔只扣一次',
  /** offset 是共同平移量 */ (offset) => {
    /** ring 按原环序平移，避免修改传入顶点 */
    function shift(ring: FloorPlanRing) {
      return ring.map(/** x、z 为局部坐标 */ ([x, z]) => [x + offset, z - offset] as const)
    }
    const a = {
      outer: shift([
        [0, 0],
        [8, 0],
        [8, 8],
        [5, 8],
        [5, 2],
        [3, 2],
        [3, 8],
        [0, 8],
      ]),
      holes: [
        shift([
          [1, 4],
          [1, 5],
          [2, 5],
          [2, 4],
        ]),
      ],
    }
    const b = {
      outer: shift([
        [-1, 3],
        [-1, 7],
        [9, 7],
        [9, 3],
      ]),
    }
    expect(getPolygonIntersectionArea(a, b)).toBe(23)
    expect(getPolygonIntersectionArea(b, a)).toBe(23)
    expect(
      getPolygonIntersectionArea(a, {
        outer: shift([
          [3, 2],
          [5, 2],
          [5, 8],
          [3, 8],
        ]),
      }),
    ).toBe(0)
  },
)
