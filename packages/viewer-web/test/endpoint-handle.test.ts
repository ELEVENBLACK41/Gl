/** 验证三维端点六边形在近景和正交镜头下的屏幕命中范围 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { expect, test } from 'vitest'
import { getEndpointHitRadius } from '../src/canvas/axis-handle-overlay'

test('近景偏心抓点的前侧倒角也能命中', /** 实测原命中半径约 64 px，右侧外沿超过 76 px */ () => {
  const camera = new PerspectiveCamera(45, 1.6, 0.1, 100)
  const center = new Vector3(1.05, 0, -2)
  const edge = center
    .clone()
    .add(new Vector3(0.15 * (0.86 + 0.11 / Math.cos(Math.PI / 6)), 0, 0.15 * 0.11))
  const pixels = (edge.project(camera).x - center.clone().project(camera).x) * 640
  expect(pixels).toBeGreaterThan(76)
  expect(getEndpointHitRadius(camera, center, 0.15, 1280, 800)).toBeGreaterThanOrEqual(pixels)
})

test('正交视口的命中半径只随缩放和实体半径变化', /** 视口每米 100 px */ () => {
  const camera = new OrthographicCamera(-6.4, 6.4, 4, -4, 0.1, 100)
  expect(getEndpointHitRadius(camera, new Vector3(0, 0, -2), 0.15, 1280, 800)).toBeCloseTo(15)
  expect(getEndpointHitRadius(camera, new Vector3(5, 2, -30), 0.23, 1280, 800)).toBeCloseTo(23)
})
