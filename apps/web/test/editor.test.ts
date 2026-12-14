/** 使用真实注册表验证编辑操作、文档隔离与双视口显示贡献 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { createWallNode, wallDefinition } from '@gl/architecture'
import { createSceneStore, getFloorContext, validateSceneDocument } from '@gl/core'
import { createDrawToolCursor, getFloorMoveTarget } from '@gl/editor-web'
import {
  boxDefinition,
  buildingDefinition,
  createBoxNode,
  createDefaultScene,
  levelDefinition,
  siteDefinition,
} from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import { rectangleTool, wallTool } from '../src/lib/drawing-tools'
import { createEditorOperations } from '../src/lib/editor-operations'
import { createEditorSceneRegistry, sceneDefinitions } from '../src/lib/scene-registry'
import { planRenderers, sceneRenderers } from '../src/lib/scene-renderers'

/* 创建与实际编辑器相同的独立文档和活动楼层 */
function session() {
  const registry = createEditorSceneRegistry()
  const scene = createDefaultScene(registry)
  if (!scene.success) throw scene.error
  const store = createSceneStore(scene.data, registry)
  const levels = Object.values(scene.data.nodes).filter(
    /* 只取默认文档中的楼层 */ (node) => node.type === levelDefinition.type,
  )
  const level = levels[0]!.id
  const selection = { level }
  const operations = createEditorOperations(
    store,
    registry,
    /* 模拟面板的实时选择 */ () => selection.level,
  )
  return { registry, store, level, selection, operations, upper: levels[1]!.id }
}

/* 核对领域定义与显示入口，基础容器无需提供网格 */
test('内置构件都已注册，平面与三维显示能力成对提供', () => {
  const registry = createEditorSceneRegistry()
  for (const definition of [
    siteDefinition,
    buildingDefinition,
    levelDefinition,
    wallDefinition,
    boxDefinition,
  ]) {
    expect(registry.get(definition.type)?.schema).toBe(definition.schema)
  }
  const expected = sceneDefinitions
    .filter(/* 仅统计可绘制构件 */ (item) => item.floorplan)
    .map(/* 按持久类型匹配 */ (item) => item.type)
  expect(new Set(sceneRenderers.keys())).toEqual(new Set(expected))
  expect(new Set(planRenderers.keys())).toEqual(new Set(expected))
  const box = createBoxNode({ parentId: 'level' })
  expect(planRenderers.get(box.type)?.getFill?.(box)).toBe(box.color)
})

/* 通用文档结构合法仍需通过建筑领域规则 */
test('缺少空间骨架时拒绝加载，默认场景可以完整往返', () => {
  const { store, registry } = session()
  const data = store.getState()
  const root = data.rootNodeIds[0]!
  expect(validateSceneDocument({ ...data, nodes: {}, rootNodeIds: [] }, registry).success).toBe(
    false,
  )
  expect(
    validateSceneDocument({ ...data, nodes: { [root]: data.nodes[root] } }, registry).success,
  ).toBe(false)
  expect(validateSceneDocument(JSON.parse(JSON.stringify(data)), registry)).toMatchObject({
    success: true,
    data,
  })
})

/* 预览后场景和选层都可能改变，确认失败时不能触发订阅 */
test('创建、移动与画墙复核最新快照，失败不发布且不影响另一文档', () => {
  const { operations, store, registry, level, upper, selection } = session()
  const other = session()
  const original = other.store.getState()
  const publish = vi.fn()
  store.subscribe(publish)
  const box = createBoxNode({ parentId: level })
  const duplicate = createBoxNode({ parentId: level })
  expect(operations.validatePlacement(duplicate).status).toBe('clear')
  expect(operations.commitNewNode(box)).toBeNull()
  expect(operations.commitNewNode(duplicate)).toBeTruthy()
  expect(operations.commitTwoPointDrawing(wallTool, level, [-2, 0], [2, 0])).toBeTruthy()
  expect(publish).toHaveBeenCalledTimes(1)
  const target = getFloorMoveTarget(store.getState().nodes[box.id], registry)!
  expect(operations.commitNodeMove(target, [3, 0, 0])).toBeNull()
  expect(operations.commitNewNode(duplicate)).toBeNull()
  const current = getFloorMoveTarget(store.getState().nodes[box.id], registry)!
  expect(operations.commitNodeMove(current, [0, 0, 0])).toBeTruthy()
  selection.level = upper
  expect(operations.commitNodeMove(current, [4, 0, 0])).toBeTruthy()
  expect(operations.commitTwoPointDrawing(wallTool, level, [1, 2], [3, 2])).toBeTruthy()
  expect(publish).toHaveBeenCalledTimes(3)
  expect(other.store.getState()).toBe(original)
})

/* 非正方形绕 Y 轴转动后，平面轮廓保留原起角和绕向 */
test('Box 平面四角使用楼层坐标，忽略高度并保留旋转方向', () => {
  const box = createBoxNode({ parentId: 'level', position: [3, 7, 5] })
  const rotated = { ...box, size: [4, 1, 2], rotation: Math.PI / 2 }
  expect(boxDefinition.floorplan(rotated)[0]?.outer).toEqual([
    [2, 7],
    [2, 3],
    [4, 3],
    [4, 7],
  ])
})

/* 四条外墙加两条对角线，最后一次落笔同时切开两条对角线 */
test('矩形交叉墙提交一次，四个半段独立拾取且重开后保留 ID', () => {
  const { store, registry, operations, level } = session()
  const draw = operations.commitTwoPointDrawing
  expect(draw(rectangleTool, level, [-3, -2], [3, 2])).toBeNull()
  expect(draw(wallTool, level, [-3, -2], [3, 2])).toBeNull()
  const publish = vi.fn()
  store.subscribe(publish)
  expect(draw(wallTool, level, [-3, 2], [3, -2])).toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  const snapshot = store.getState()
  const walls = Object.values(snapshot.nodes).filter(
    /* 仅统计当前场景的正式墙节点 */ (node) => node.type === wallDefinition.type,
  )
  expect(walls).toHaveLength(8)
  const diagonals = walls.filter(
    /* 以中心端点区分四个可独立拾取的半段 */
    (node) => {
      const { start, end } = wallDefinition.schema.parse(node)
      return Math.hypot(...start) < 1e-8 || Math.hypot(...end) < 1e-8
    },
  )
  expect(diagonals).toHaveLength(4)
  const reopened = createSceneStore(JSON.parse(JSON.stringify(snapshot)), registry)
  const { footprints } = getFloorContext(reopened.getState(), registry)
  for (const wall of diagonals) expect(footprints.has(wall.id)).toBe(true)
})

/* 其他构件变化保留轮廓，邻墙变化重算当前层的接角 */
test('同层墙批次只在依赖变化时失效', () => {
  const { store, registry, level } = session()
  const a = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [2, 0] })
  const b = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [0, 2] })
  store.addNodes([a, b])
  const before = getFloorContext(store.getState(), registry).footprints.get(a.id)
  expect(before).toBeDefined()
  store.addNode(createBoxNode({ parentId: level, position: [3, 0, 5] }))
  expect(getFloorContext(store.getState(), registry).footprints.get(a.id)).toBe(before)
  store.updateNode(b.id, { start: [1, 0] })
  /* 从共端点移动到墙身得到新的 T 接轮廓，继续移离才恢复平端 */
  const junction = getFloorContext(store.getState(), registry).footprints.get(a.id)
  expect(junction?.outer).toContainEqual([1, 0])
  expect(junction).not.toBe(before)
  store.updateNode(b.id, { start: [1, 0.5] })
  expect(getFloorContext(store.getState(), registry).footprints.has(a.id)).toBe(false)
})

/* 两个视口只订阅一次校验结果，点列切换后须复核当前落点 */
test('双视口订阅共享同一个绘制候选', () => {
  const cursor = createDrawToolCursor(0.25)
  const validate = vi.fn(/* 模拟领域判定 */ () => ({ kind: 'close' as const }))
  const first = vi.fn()
  const second = vi.fn()
  cursor.setTargets([], undefined, undefined, undefined, validate)
  cursor.store.subscribe(first)
  cursor.store.subscribe(second)
  cursor.onMove([1, 2], '2d')
  cursor.onMove([1, 2], '3d')
  expect(validate).toHaveBeenCalledTimes(1)
  expect(first.mock.calls[0]![0].candidate).toBe(second.mock.calls[0]![0].candidate)
  cursor.setTargets([], undefined, undefined, undefined, validate)
  expect(validate).toHaveBeenCalledTimes(2)
})
