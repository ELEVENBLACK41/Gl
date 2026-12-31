/** 验证单行标签与色点切换、低角度投影和原位重叠 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import type { RoomLabel } from '@gl/architecture/render'
import type { PlanProjection } from '@gl/viewer-web'
import { expect, test } from 'vitest'
import { placeRoomLabels } from '../src/lib/room-label-layout'

const view: PlanProjection = {
  kind: '2d',
  width: 400,
  height: 300,
  /** point 已经是测试视口的像素坐标 */ project: (point) => point,
}

/** width 控制锚点两侧的可用空间，id 区分竞争同一位置的房间 */
function label(width: number, id = 'living'): RoomLabel {
  const left = 200 - width / 2
  const right = 200 + width / 2
  return {
    id,
    number: 1,
    title: undefined,
    area: 8,
    areaText: '8.0 m²',
    description: 'Room 1 · 8.0 m²',
    color: 'var(--editor-room-dot-0)',
    lift: 2.6,
    anchor: [200, 150],
    footprint: {
      outer: [
        [left, 50],
        [right, 50],
        [right, 250],
        [left, 250],
      ],
    },
  }
}

test('M5-3b 完整显示或只显示色点，长名称不截断', /** 窄房间和长名称均直接收为点 */ () => {
  for (const width of [180, 110, 60, 40, 12]) {
    expect(placeRoomLabels([label(width)], view)[0]?.tier).toBe(width === 180 ? 'full' : 'dot')
  }
  const long = { ...label(300), title: '非常长的房间名称'.repeat(6) }
  expect(placeRoomLabels([long], view)[0]?.tier).toBe('dot')
  expect(placeRoomLabels([long], { ...view, width: 160 })).toHaveLength(0)
})

test('M5-4c 标签锚点在室内但文字横跨孔边时只显示色点', /** 外框空间充足，孔壁距离锚点仅二十像素 */ () => {
  const room = label(300)
  const footprint = { ...room.footprint, holes: [[[220, 80], [220, 220], [300, 220], [300, 80]]] } as const
  for (const kind of ['2d', '3d'] as const)
    expect(placeRoomLabels([{ ...room, footprint }], { ...view, kind })[0]?.tier).toBe('dot')
})

test('M5-3b 平视下多个标签允许原位重叠，不偏移也不降级', /** 前后房间投影到同一位置 */ () => {
  const scene: PlanProjection = {
    ...view,
    kind: '3d',
    /** x 保留屏幕宽度，地面深度在平视时趋近于零 */ project: ([x]) => [x, 150],
  }
  const rooms = Array.from({ length: 6 }, /** i 区分前后排房间 */ (_, i) => label(180, String(i)))
  const slots = placeRoomLabels(rooms, scene)
  expect(slots).toHaveLength(rooms.length)
  for (const slot of slots) expect(slot).toMatchObject({ tier: 'full', x: 200, y: 150 })
  expect(placeRoomLabels([label(40)], scene)[0]?.tier).toBe('dot')
})

test('M5-3b 沿视口边缘收为色点仍保持原锚点', /** 宽度足够但顶部空间不足 */ () => {
  const room = { ...label(180), anchor: [200, 12] as const }
  expect(placeRoomLabels([room], { ...view, kind: '3d' })[0]).toMatchObject({
    tier: 'dot',
    x: 200,
    y: 12,
  })
})
