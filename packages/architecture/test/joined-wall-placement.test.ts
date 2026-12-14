/** 验证 Box 摆放与正式墙体接角轮廓一致 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { checkFloorPlacement, createSceneStore, NodeRegistry } from '@gl/core'
import {
  boxDefinition,
  buildingDefinition,
  createBoxNode,
  createDefaultScene,
  levelDefinition,
  siteDefinition,
} from '@gl/nodes'
import { expect, test } from 'vitest'
import { buildJoinedWallPlans, createWallNode, wallDefinition } from '../src/index.js'

/* ends 提供各墙终点和可选墙厚，用正式快照同时生成显示轮廓和查询输入 */
function createCorner(...ends: [x: number, z: number, thickness?: number][]) {
  const registry = new NodeRegistry()
  for (const definition of [
    siteDefinition,
    buildingDefinition,
    levelDefinition,
    wallDefinition,
    boxDefinition,
  ]) {
    registry.register(definition)
  }
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const levels = Object.values(scene.data.nodes).filter(
    /* node 为默认文档节点，保留两层以复验异层隔离 */
    (node) => node.type === levelDefinition.type,
  )
  const parentId = levels[0]!.id
  const store = createSceneStore(scene.data, registry)
  const walls = ends.map(
    /* [x, z] 与共同起点确定方向，thickness 省略时使用默认墙厚 */
    ([x, z, thickness]) =>
      createWallNode({ parentId, start: [0, 0], end: [x, z], height: 3, thickness }),
  )
  expect(store.addNodes(walls).success).toBe(true)
  const snapshot = store.getState()
  const footprints = buildJoinedWallPlans(Object.values(snapshot.nodes))
  const box = createBoxNode({ parentId, position: [-0.5, 0, -0.5] })

  /* fields 覆盖默认 Box 参数，mode 指定本次查询是否应用对齐偏移 */
  function check(fields: Partial<typeof box> = {}, mode?: 'snap' | 'reference') {
    return checkFloorPlacement(
      { ...box, ...fields },
      snapshot,
      registry,
      undefined,
      mode,
      footprints,
    )
  }
  return { check, upperLevel: levels[1]!.id }
}

/* 直角墙向外延伸 0.1 m，原平端长方体会漏掉这块区域 */
test('直角外角拦截穿透，贴面、容差内接触、异层和高度分离放行', () => {
  const { check, upperLevel } = createCorner([2, 0], [0, 2])
  expect(check().status).toBe('conflict')
  expect(check({}, 'reference')).toMatchObject({ status: 'conflict', approximate: false })
  expect(check({ position: [-0.6, 0, -0.5] }).status).toBe('clear')
  expect(check({ position: [-0.5999995, 0, -0.5] }).status).toBe('clear')
  expect(check({ position: [-0.599998, 0, -0.5] }).status).toBe('conflict')
  expect(check({ parentId: upperLevel }).status).toBe('clear')
  expect(check({ position: [-0.5, 3, -0.5] }).status).toBe('clear')
})

/* 吸附前 Box 已穿入外角，吸附到两条外边线后只接触角点 */
test('按吸附后的最终位置判定接角碰撞', () => {
  const { check } = createCorner([2, 0], [0, 2])
  expect(check({ position: [-0.55, 0, -0.55] }, 'reference').status).toBe('conflict')
  expect(check({ position: [-0.55, 0, -0.55] }, 'snap')).toMatchObject({
    status: 'clear',
    volume: { position: [-0.6, 0, -0.6] },
  })
})

/* 两侧斜墙接角向负 Z 延伸，包围盒内部同时包含空白和实墙 */
test('斜墙外尖角拦截穿透，包围盒内的空白可放置旋转 Box', () => {
  const { check } = createCorner([2, 2], [-2, 2])
  expect(check({ position: [0, 0, -0.61] }).status).toBe('conflict')
  const position: [number, number, number] = [1.25, 0, 0.75]
  const size: [number, number, number] = [1, 1, 0.1]
  expect(check({ position, size, rotation: -Math.PI / 4 }).status).toBe('clear')
  expect(check({ position, size, rotation: Math.PI / 4 }).status).toBe('conflict')
  expect(check({ position: [1, 0, 1], size: [0.05, 1, 0.05] }).status).toBe('conflict')
})

/* 墙身斜向厚度小于接触容差，接角前后都沿墙体法线比较实际交叠宽度 */
test('极薄斜墙接角前后保持相同的接触容差', () => {
  const single = createCorner([2, 2, 0.5e-6])
  const joined = createCorner([2, 2, 0.5e-6], [-2, 2])
  expect(single.check({ position: [1, 0, 1] }).status).toBe('clear')
  expect(joined.check({ position: [1, 0, 1] }).status).toBe('clear')
})
