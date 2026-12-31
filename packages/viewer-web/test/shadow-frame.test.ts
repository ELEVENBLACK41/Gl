/** 检查日月阴影的复用条件，覆盖取景、楼层变换、几何编辑和交接 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import {
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderTarget,
} from 'three'
import { expect, test } from 'vitest'
import { createShadowFrame } from '../src/systems/environment_sys/shadow-frame'

/** 模拟每帧完成阴影绘制后 Three 清除 needsUpdate，区分视角变化和实际投影物变化 */
test('同一方向平移缩放复用深度图，移动、换层、撤销和切换日月重新投影', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const level = new Group()
  const wall = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  wall.castShadow = true
  scene.add(level)
  level.add(wall)
  const sun = new DirectionalLight()
  const moon = new DirectionalLight()
  sun.castShadow = true
  scene.add(sun, moon)
  const direction = new Vector3(0, 1, 0)
  const update = createShadowFrame()
  /** light 是当前投影的光源，radius 只控制场地最低覆盖范围 */
  function frame(light = sun, radius = 0) {
    update(scene, camera, radius, light, direction)
    const redraw = light.shadow.autoUpdate || light.shadow.needsUpdate
    light.shadow.map ??= new WebGLRenderTarget()
    light.shadow.needsUpdate = false
    return redraw
  }
  expect(frame()).toBe(true)
  camera.position.set(8, 10, 0)
  camera.zoom = 2
  camera.updateProjectionMatrix()
  expect(frame()).toBe(false)
  /** 恢复 WebGL 上下文时即使投影条件相同，也不能覆盖外部发出的重绘请求 */
  sun.shadow.needsUpdate = true
  expect(frame()).toBe(true)
  expect(frame()).toBe(false)
  level.position.y = 4
  expect(frame()).toBe(true)
  expect(frame()).toBe(false)
  wall.geometry = new BoxGeometry(2, 1, 1)
  expect(frame()).toBe(true)
  wall.geometry.getAttribute('position').needsUpdate = true
  expect(frame()).toBe(true)
  level.visible = false
  expect(frame()).toBe(true)
  expect(frame()).toBe(false)
  level.visible = true
  expect(frame()).toBe(true)
  direction.set(1, 1, 0).normalize()
  expect(frame()).toBe(true)
  expect(frame(sun, 60)).toBe(true)
  expect(frame(moon)).toBe(true)
  expect(frame(moon)).toBe(false)
  update(scene, camera, 0, undefined, direction)
  expect(frame(moon)).toBe(true)
  expect(frame()).toBe(true)
  wall.material.visible = false
  expect(frame()).toBe(true)
  wall.material.visible = true
  expect(frame()).toBe(true)
  expect(frame()).toBe(false)
})
