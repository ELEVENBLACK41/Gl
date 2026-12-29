/** 验证二维简单环判定的绕向、相交规则和近共线点精度 */
/* 最后修改时间：2026-12-29；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { cornerTurn, getSimpleRingWinding } from '../src/index.js'

test('长环的底边与非相邻短边接触或相交时拒绝，两种绕向一致', /** 长边横跨全部短边，间隔一列形成凹角 */ () => {
  for (const gap of [1e-9, 0, -1e-9]) {
    const ring: [number, number][] = [[0, 0], [100, 0]]
    for (let x = 100; x >= 0; x--) ring.push([x, x === 7 ? gap : 2 + (x % 2)])
    expect(getSimpleRingWinding(ring)).toBe(gap > 0 ? 1 : 0)
    expect(getSimpleRingWinding(ring.reverse())).toBe(gap > 0 ? -1 : 0)
  }
})

/* 两项乘积相差 2 的负 54 次方，直接相减会丢失方向 */
test('近共线点保留真实转向，交换端点后符号反转', () => {
  const step = 2 ** -27
  const a = [0, 0] as const
  const b = [1 - step, 1 - 2 * step] as const
  const c = [1, 1 - step] as const
  expect(cornerTurn(a, b, c)).toBe(1)
  expect(cornerTurn(b, a, c)).toBe(-1)
  expect(cornerTurn(a, [1, 1], [2, 2])).toBe(0)
})

/* 极端尺度下，方向谓词的乘积可能溢出或下溢 */
test('按轴缩放后仍区分合法凹环与自交环', () => {
  for (const s of [2 ** 550, 2 ** -550]) {
    expect(
      getSimpleRingWinding([
        [0, 0],
        [2 * s, 0],
        [s, s],
        [0, 3 * s],
      ]),
    ).toBe(1)
    expect(
      getSimpleRingWinding([
        [s, 7 * s],
        [0, 0],
        [4 * s, 0],
        [0, 6 * s],
        [0, 7 * s],
      ]),
    ).toBe(0)
  }
})

/* 凹环沿直边增加点仍然合法，循环移动起点不能改变绕向 */
test('凹环按实际点序返回绕向', () => {
  const ring: [number, number][] = [
    [0, 0],
    [1, 0],
    [2, 0],
    [2, 1],
    [1, 1],
    [1, 2],
    [0, 2],
  ]
  for (let i = 0; i < ring.length; i++) {
    expect(getSimpleRingWinding(ring)).toBe(1)
    expect(getSimpleRingWinding([...ring].reverse())).toBe(-1)
    ring.push(ring.shift()!)
  }
})

/* 少于三个点、全共线、回折、触边和非对称交叉都没有合法绕向 */
test('退化环与非简单环返回零', () => {
  for (const ring of [
    [],
    [
      [0, 0],
      [1, 0],
    ],
    [
      [0, 0],
      [1, 1],
      [2, 2],
    ],
    [
      [0, 0],
      [2, 0],
      [1, 0],
      [1, 2],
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
    [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 0],
    ],
  ] as const) {
    expect(getSimpleRingWinding(ring)).toBe(0)
  }
})
