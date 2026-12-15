/** 验证场地边界通过公共简单环算法区分近共线凹口和真实相交 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { SiteNodeSchema } from '../src/site/schema.js'

const site = { id: 'site', type: 'architecture:site', parentId: null }

/* 整体放大不改变第 1 条边与第 3 条边的内部交点，乘积溢出不能让边界通过 */
test('极大坐标下场地仍拒绝真实自交', () => {
  for (const scale of [1, 2 ** 550]) {
    const boundary = [
      [scale, 7 * scale],
      [0, 0],
      [4 * scale, 0],
      [0, 6 * scale],
      [0, 7 * scale],
    ]
    const result = SiteNodeSchema.safeParse({ ...site, boundary })
    expect(result.error?.issues[0]?.path).toEqual(['boundary'])
  }
})

/* 轮廓方向和起点不同，极窄但不相交的凹口仍须通过场地字段校验 */
test('场地允许近共线的简单凹环', () => {
  const step = 2 ** -27
  const boundary = [
    [0, 0],
    [1 - step, 1 - 2 * step],
    [1, 0],
    [1, 1 - step],
  ]
  for (let i = 0; i < boundary.length; i++) {
    boundary.push(boundary.shift()!)
    expect(SiteNodeSchema.safeParse({ ...site, boundary }).success).toBe(true)
    expect(SiteNodeSchema.safeParse({ ...site, boundary: [...boundary].reverse() }).success).toBe(
      true,
    )
  }
})

/* 保留场地已有的共线插点、回折、接触与自交规则 */
test('场地允许沿直边插点，拒绝折返、非相邻接触、自交和重复首点', () => {
  const boundary = [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 2],
    [0, 2],
  ]
  expect(SiteNodeSchema.safeParse({ ...site, boundary }).success).toBe(true)
  for (const invalid of [
    [
      [0, 0],
      [2, 0],
      [1, 0],
      [1, 1],
    ],
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [1, 0],
      [0, 2],
    ],
    [
      [0, 0],
      [3, 2],
      [0, 2],
      [1, 0],
    ],
    [...boundary, [0, 0]],
  ]) {
    const result = SiteNodeSchema.safeParse({ ...site, boundary: invalid })
    expect(result.error?.issues[0]?.path).toEqual(['boundary'])
  }
})
