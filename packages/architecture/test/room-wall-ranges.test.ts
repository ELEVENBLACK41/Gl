/** 验证房间有向区间在切割、换向、局部推移和回齐中的覆盖与顺序 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { expect, test } from 'vitest'
import { mapRoomSpan } from '../src/room/room-wall-ranges.js'

/** wallId 指定正式墙，from 和 to 按房间环序从墙起点量取 */
function span(wallId: string, from: number, to: number) {
  return { wallId, from, to }
}

test('M5-2e 十米共墙在四米处切割，反侧逆序引用，切点外的区间只归一段', /** ADR 0006 的双侧六米样例 */ () => {
  const parts = [
    { start: 0, end: 4, target: span('W', 0, 4) },
    { start: 4, end: 10, target: span('U', 0, 6) },
  ]
  expect(mapRoomSpan(span('W', 0, 6), parts)).toEqual([span('W', 0, 4), span('U', 0, 2)])
  expect(mapRoomSpan(span('W', 6, 0), parts)).toEqual([span('U', 2, 0), span('W', 4, 0)])
  expect(mapRoomSpan(span('W', 2, 3), parts)).toEqual([span('W', 2, 3)])
  expect(mapRoomSpan(span('W', 6, 4), parts)).toEqual([span('U', 2, 0)])
  const reverse = [{ start: 0, end: 10, target: span('R', 10, 0) }]
  expect(mapRoomSpan(span('W', 0, 6), reverse)).toEqual([span('R', 10, 4)])
  expect(mapRoomSpan(span('W', 6, 0), reverse)).toEqual([span('R', 4, 10)])
  expect(mapRoomSpan(span('W', 2, 3), reverse)).toEqual([span('R', 8, 7)])
})

test('M5-2e 局部推移和回齐只换算对应段，补墙无原区间，缺段或重叠拒绝', /** 不猜测新折边的身份 */ () => {
  const moved = { start: 0, end: 6, target: span('M', 6, 0) }
  const fixed = { start: 6, end: 10, target: span('W', 0, 4) }
  const source = span('W', 2, 8)
  expect(mapRoomSpan(source, [moved, fixed])).toEqual([span('M', 4, 0), span('W', 0, 2)])
  expect(mapRoomSpan(span('M', 4, 0), [{ start: 0, end: 6, target: span('W', 6, 0) }]))
    .toEqual([span('W', 2, 6)])
  expect(mapRoomSpan(span('W', 0, 2), [{ start: 0, end: 4, target: span('W', 6, 10) }]))
    .toEqual([span('W', 6, 8)])
  expect(mapRoomSpan(source, [moved])).toBeUndefined()
  expect(mapRoomSpan(source, [moved, { ...fixed, start: 5 }])).toBeUndefined()
  expect(mapRoomSpan(source, [moved, { ...fixed, start: 7 }])).toBeUndefined()
})
