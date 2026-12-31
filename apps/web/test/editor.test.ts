/** 使用真实注册表验证编辑操作、文档隔离与双视口显示贡献 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { buildRectangleWallSegments, collectWallSnapTargets, createWallCurveValidator, createWallEndpointValidator, createWallNode, createWallPolygonValidator, createWallThicknessValidator, roomDefinition, type WallNode, wallDefinition } from '@gl/architecture'
import {
  CONTACT_TOLERANCE,
  checkFloorPlacement,
  createSceneStore,
  getFloorContext,
  intersectArcBand,
  type SceneSnapshot,
  validateSceneDocument,
} from '@gl/core'
import { BaseNodeSchema } from '@gl/core/schema'
import { createDrawToolCursor, getFloorMoveTarget, resolveFloorMove } from '@gl/editor-web'
import {
  type BlockNode,
  blockDefinition,
  buildingDefinition,
  createBlockNode,
  createDefaultScene,
  extrudeBlockSelection,
  getBlockRotation,
  levelDefinition,
  migrateBoxNodes,
  resolveBlockSelection,
  rotateBlockComponents,
  scaleBlockComponents,
  siteDefinition,
  translateBlockComponents,
} from '@gl/nodes'
import { expect, test, vi } from 'vitest'
import { rectangleTool, wallTool } from '../src/lib/drawing-tools'
import { createEditorOperations } from '../src/lib/editor-operations'
import { createMeshPreviewSource, type MeshState } from '../src/lib/mesh-preview'
import { openSceneFile, sceneFileError, serializeSceneFile } from '../src/lib/scene-file'
import { getSceneLevels } from '../src/lib/scene-levels'
import { createEditorSceneRegistry, sceneDefinitions } from '../src/lib/scene-registry'
import { inspectNode, planRenderers, sceneRenderers } from '../src/lib/scene-renderers'

/** 使用与编辑器一致的正式注册表和默认楼层 */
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

/** 在 store 的 level 层按对角 first、opposite 构造旧档四墙，后续接墙、切割与改弯仍走真实命令 */
function addLegacyRectangle(
  store: ReturnType<typeof createSceneStore>,
  level: string,
  first: WallNode['start'],
  opposite: WallNode['end'],
) {
  const walls = buildRectangleWallSegments(first, opposite).map(
    /** segment 沿用矩形工具的墙序及默认首层高度 */
    (segment) => createWallNode({ ...segment, parentId: level, height: 4 }),
  )
  expect(store.addNodes(walls).success).toBe(true)
}

/** 按确认顺序传入 steps，检查 store 每次跳转只发布一次，并恢复对应的完整冻结快照 */
function expectHistoryRoundTrip(
  store: ReturnType<typeof createSceneStore>,
  steps: readonly SceneSnapshot[],
) {
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  const revision = store.getHistoryState().revision
  expect(store.getState()).toBe(steps.at(-1))
  for (let i = steps.length - 2; i >= 0; i--) {
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(steps[i])
    expect(publish).toHaveBeenCalledTimes(steps.length - 1 - i)
  }
  for (let i = 1; i < steps.length; i++) {
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(steps[i])
    expect(publish).toHaveBeenCalledTimes(steps.length - 1 + i)
  }
  stop()
  const jumps = 2 * (steps.length - 1)
  expect(store.getHistoryState().revision).toBe(revision + jumps)
}

/* 核对领域定义与显示入口，基础容器无需提供网格 */
test('内置构件都已注册，平面与三维显示能力成对提供', () => {
  const registry = createEditorSceneRegistry()
  for (const definition of [
    siteDefinition,
    buildingDefinition,
    levelDefinition,
    wallDefinition,
    roomDefinition,
    blockDefinition,
  ]) {
    expect(registry.get(definition.type)?.schema).toBe(definition.schema)
  }
  const expected = sceneDefinitions
    .filter(/** item 以单节点几何或房间宿主净区参与绘制 */ (item) => item.floorplan || item.type === roomDefinition.type)
    .map(/* 按持久类型匹配 */ (item) => item.type)
  expect(new Set(sceneRenderers.keys())).toEqual(new Set(expected))
  expect(new Set(planRenderers.keys())).toEqual(new Set(expected))
  const room = planRenderers.get(roomDefinition.type)
  expect(room?.underlay).toBe(true)
  expect(room?.buildGeometry).toBeUndefined()
  const box = createBlockNode({ parentId: 'level' })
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
  const box = createBlockNode({ parentId: level })
  const duplicate = createBlockNode({ parentId: level })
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
  const rotated = createBlockNode({
    parentId: 'level',
    position: [3, 7, 5],
    size: [4, 1, 2],
    rotation: Math.PI / 2,
  })
  expect(blockDefinition.floorplan(rotated)[0]?.outer).toEqual([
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
  const empty = store.getState()
  addLegacyRectangle(store, level, [-3, -2], [3, 2])
  const room = store.getState()
  expect(getFloorContext(room, registry).footprints.size).toBe(4)
  expect(draw(wallTool, level, [-3, -2], [3, 2])).toBeNull()
  const diagonal = store.getState()
  const plans = getFloorContext(diagonal, registry).footprints
  expect(plans.size).toBe(5)
  const ac = [...plans.keys()].find(/** id 为矩形之后新增的墙段 */ (id) => !room.nodes[id])!
  expect(store.updateNode(ac, { custom: { label: 'AC' } })).toBe(true)
  const tagged = store.getState()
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
  /** 扩展字段单独记一步，交叉分段只需一次撤销就能找回整条 AC */
  expectHistoryRoundTrip(store, [empty, room, diagonal, tagged, snapshot])
  expect(store.undo()).toBe(true)
  expect(store.getState().nodes[ac]).toMatchObject({
    id: ac,
    start: [-3, -2],
    end: [3, 2],
    custom: { label: 'AC' },
  })
  expect(operations.commitTwoPointDrawing(wallTool, level, [-3, -2], [3, 2])).toBeTruthy()
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(snapshot)
  expect(getFloorContext(store.getState(), registry).footprints).toEqual(footprints)
})

/** 以两层楼、分段共墙和旧 Box 验证手动文件只保留正式数据 */
test('H5 文件迁移后保留墙网、拓扑和扩展字段，新文档历史隔离', () => {
  const { store, registry, operations, level, upper } = session()
  addLegacyRectangle(store, level, [0, 0], [4, 4])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [4, 1], [7, 3])).toBeNull()
  const original = store.getState()
  const data = JSON.parse(serializeSceneFile(original))
  expect(data.schemaVersion).toBe(3)
  data.schemaVersion = 1
  expect(Object.keys(data).sort()).toEqual(['nodes', 'rootNodeIds', 'schemaVersion', 'units'])
  data.nodes.box_old = {
    type: blockDefinition.type,
    id: 'box_old',
    parentId: upper,
    size: [2, 1, 3],
    position: [0, 0, 0],
    custom: { label: '上层' },
  }
  const loaded = openSceneFile(JSON.stringify(data), registry)
  expect(loaded.getState().schemaVersion).toBe(3)
  expect(loaded.getState().nodes.box_old).toMatchObject({
    parentId: upper,
    custom: { label: '上层' },
    topology: expect.any(Object),
  })
  expect(loaded.getState().nodes.box_old).not.toHaveProperty('size')
  expect(loaded.getState().nodes).toMatchObject(original.nodes)
  const reopened = openSceneFile(serializeSceneFile(loaded.getState()), registry)
  expect(reopened.getState()).toEqual(loaded.getState())
  expect(reopened.undo()).toBe(false)
  expect(reopened.redo()).toBe(false)
  expect(store.undo()).toBe(true)
  expect(reopened.getState()).toEqual(loaded.getState())
})

test('v2 弧墙往返保留身份、弓高和扩展字段，非法更新不发布', /** 正反半圆与极浅弧都按原值读取 */ () => {
  const { registry, store, level } = session()
  const wall = createWallNode({ parentId: level, start: [-2, 0], end: [2, 0], height: 3 })
  const input = {
    ...store.getState(),
    schemaVersion: 2,
    nodes: { ...store.getState().nodes, [wall.id]: { ...wall, label: '外墙', curveOffset: 0.5 } },
  }
  const loaded = openSceneFile(JSON.stringify(input), registry)
  const before = loaded.getState()
  expect(getFloorContext(before, registry).footprints.get(wall.id)?.arcBand).toBeDefined()
  expect(loaded.updateNode(wall.id, { curveOffset: 2.01 })).toBe(false)
  expect(loaded.updateNode(wall.id, { curveOffset: 2, thickness: 4 })).toBe(false)
  expect(loaded.updateNode(wall.id, { curveOffset: 2, thickness: 1e-9 })).toBe(false)
  expect(loaded.updateNode(wall.id, { height: 1e39 })).toBe(false)
  expect(loaded.getState()).toBe(before)
  expect(loaded.undo()).toBe(false)
  for (const curveOffset of [-2, 2, 1e-9, 0]) {
    expect(loaded.updateNode(wall.id, { curveOffset })).toBe(true)
    const text = serializeSceneFile(loaded.getState())
    const restored = openSceneFile(text, registry).getState()
    expect(restored.nodes[wall.id]).toEqual({ ...wall, label: '外墙', curveOffset })
    expect(!!getFloorContext(restored, registry).footprints.get(wall.id)?.arcBand).toBe(!!curveOffset)
  }
  expect(loaded.undo()).toBe(true)
  expect(loaded.getState().nodes[wall.id]?.curveOffset).toBe(1e-9)
  expect(loaded.redo()).toBe(true)
  expect(loaded.getState().nodes[wall.id]?.curveOffset).toBe(0)
})

test('v2 文件和正式提交都不允许弧墙接入墙网', /** 弧端续接、墙身穿越、弧弧连接分别复核 */ () => {
  const { registry, store, level, upper } = session()
  const arc = createWallNode({
    parentId: level,
    start: [-2, 0],
    end: [2, 0],
    height: 3,
    curveOffset: 2,
  })
  const tangent = createWallNode({ parentId: level, start: [2, 0], end: [2, 1], height: 3 })
  const crossing = createWallNode({ parentId: level, start: [0, -1], end: [0, -3], height: 3 })
  const offsetArc = createWallNode({
    parentId: level,
    start: [2.05, 0],
    end: [6.05, 0],
    height: 3,
    curveOffset: -2,
  })
  const before = store.getState()
  for (const other of [tangent, crossing, { ...tangent, curveOffset: 0.2 }, offsetArc]) {
    const nodes = { ...before.nodes, [arc.id]: arc, [other.id]: other }
    const text = JSON.stringify({ ...before, nodes, schemaVersion: 2 })
    expect(/** 走 H5 完整加载入口 */ () => openSceneFile(text, registry)).toThrow('独立弧墙')
    expect(store.addNodes([other, arc]).success).toBe(false)
    expect(store.getState()).toBe(before)
  }
  const touch = createWallNode({ parentId: level, start: [1.5, 0.1], end: [2.5, 0.1], height: 3 })
  expect(store.addNodes([arc, touch, { ...crossing, parentId: upper }]).success).toBe(true)
  const valid = store.getState()
  expect(store.updateNode(touch.id, { start: [1.5, 0.09], end: [2.5, 0.09] })).toBe(false)
  expect(store.getState()).toBe(valid)
})

test('v1 同名墙扩展有歧义时指出路径，v2 拒绝无效弧墙', /** 版本必须先于曲线解释 */ () => {
  const { registry, store, level } = session()
  const wall = createWallNode({ parentId: level, start: [-2, 0], end: [2, 0], height: 3 })
  const before = store.getState()
  for (const [schemaVersion, offsets] of [[1, [0, 0.5, '备注']], [2, [2.1, null, '0.5']]] as const) {
    for (const curveOffset of offsets) {
      const nodes = { ...before.nodes, [wall.id]: { ...wall, curveOffset } }
      const text = JSON.stringify({ ...before, nodes, schemaVersion })
      try {
        openSceneFile(text, registry)
        expect.fail('不应打开有歧义或不合法的弧墙')
      } catch (error) {
        expect(sceneFileError(error)).toContain(`nodes.${wall.id}.curveOffset`)
      }
    }
  }
  expect(store.getState()).toBe(before)
})

/** 拒绝错误文件，版本判断早于旧节点迁移，保留原文档的重做分支 */
test('H5 拒绝坏 JSON、未来版本、未知类型、非法父链和坏拓扑', () => {
  const { store, registry, operations, level } = session()
  const block = createBlockNode({ parentId: level })
  expect(operations.commitNewNode(block)).toBeNull()
  const saved = store.getState()
  expect(store.undo()).toBe(true)
  expect(/** 解析截断的文件 */ () => openSceneFile('{', registry)).toThrow(SyntaxError)
  for (const patch of [
    { type: 'unknown' },
    { parentId: block.id },
    { topology: {} },
    { blockVersion: 99 },
  ]) {
    const data = JSON.parse(serializeSceneFile(saved))
    Object.assign(data.nodes[block.id], patch)
    expect(
      /** 每个候选均需通过完整校验 */ () => openSceneFile(JSON.stringify(data), registry),
    ).toThrow()
  }
  expect(
    /** 未来版本不得套用当前迁移 */ () =>
      openSceneFile(
        '{"schemaVersion":4,"nodes":{"bad":{"type":"primitive:box","topology":{}}}}',
        registry,
      ),
  ).toThrow('版本')
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(saved)
})

/** 整边共墙、局部借墙与多边形闭合都以一次确认划分历史 */
test('相邻矩形复用或分割原墙，撤销恢复原接角与可用空间', () => {
  const { store, registry, operations, level } = session()
  const draw = operations.commitTwoPointDrawing
  addLegacyRectangle(store, level, [0, 0], [4, 4])
  const room = store.getState()
  const original = getFloorContext(room, registry)
  expect(draw(rectangleTool, level, [7, 4], [4, 0])).toBeNull()
  expect(getFloorContext(store.getState(), registry).footprints.size).toBe(7)
  expectHistoryRoundTrip(store, [room, store.getState()])
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(room)
  expect(draw(rectangleTool, level, [4, 1], [7, 3])).toBeNull()
  const shared = store.getState()
  expect(store.redo()).toBe(false)
  expect(getFloorContext(shared, registry).footprints.size).toBe(9)
  const probe = createBlockNode({ parentId: level, position: [7, 0, 2] })
  expect(operations.validatePlacement(probe).status).toBe('conflict')
  const triangle = [
    [-4, 0],
    [-2, 0],
    [-4, 2],
  ] as const
  expect(operations.commitPolygon(level, triangle, triangle[0])).toBeNull()
  const closed = store.getState()
  expect(getFloorContext(closed, registry).footprints.size).toBe(12)
  expectHistoryRoundTrip(store, [room, shared, closed])
  expect(store.undo()).toBe(true)
  expect(store.undo()).toBe(true)
  expect(getFloorContext(store.getState(), registry)).toBe(original)
  expect(operations.validatePlacement(probe).status).toBe('clear')
  expect(store.redo()).toBe(true)
  expect(operations.validatePlacement(probe).status).toBe('conflict')
})

/** 移开 Block 后在原位绘墙，撤销和重做必须同步切换当前碰撞对象 */
test('移动 Block 与绘墙交替提交，撤销后按当前占用拒绝冲突并保留重做', () => {
  const { store, registry, level, operations } = session()
  const block = createBlockNode({ parentId: level })
  expect(operations.commitNewNode(block)).toBeNull()
  const placed = store.getState()
  const target = getFloorMoveTarget(placed.nodes[block.id], registry)!
  expect(operations.commitNodeMove(target, [4, 0, 0])).toBeNull()
  const moved = store.getState()
  /** 在构件初始位置横穿一面直墙 */
  function draw() {
    return operations.commitTwoPointDrawing(wallTool, level, [-2, 0], [2, 0])
  }
  expect(draw()).toBeNull()
  const built = store.getState()
  const back = getFloorMoveTarget(built.nodes[block.id], registry)!
  expect(operations.commitNodeMove(back, [0, 0, 0])).toContain('重叠')
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(moved)
  expect(operations.validatePlacement(createBlockNode({ parentId: level })).status).toBe('clear')
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(placed)
  expect(draw()).toBeTruthy()
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(moved)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(built)
  expect(operations.commitNodeMove(back, [0, 0, 0])).toContain('重叠')
})

/** 真实候选按当前手势局部更新，双视口与菜单多次读取只执行一次校验 */
test('组件改宽时双视口共用一份拓扑，锚点同步且正式文档零发布', () => {
  const { registry, store, upper, selection, operations } = session()
  selection.level = upper
  const block = createBlockNode({ parentId: upper, size: [2, 2, 2] })
  expect(store.addNode(block).success).toBe(true)
  const snapshot = store.getState()
  const source = snapshot.nodes[block.id] as BlockNode
  const levels = getSceneLevels(snapshot, registry, upper)
  const face = { nodeId: block.id, mode: 'face' as const, selected: 'side-1' }
  const publish = vi.fn()
  store.subscribe(publish)
  const drag = { pointerId: 1, constraint: 'x' as const, cancel: vi.fn() }
  let current: MeshState = {
    ...face,
    source,
    drag,
    tool: 'transform',
    hover: null,
    snapping: { mode: 'grid', step: 0.5 },
  }
  const input = {
    subscribe: vi.fn(),
    /** 返回手势的最新测量 */
    getState: () => current,
  }
  const display = vi.fn(
    /** delta 为当前手柄用于绘制的吸附结果 */
    ({ delta }: MeshState) => {
      if (!delta || !('local' in delta)) return { candidate: source, reason: null }
      return operations.previewMeshTranslation(
        source,
        translateBlockComponents(source, face, delta.local),
      )
    },
  )
  const preview = createMeshPreviewSource(input, display)!
  display.mockClear()
  for (const dx of [0.1, 0.5, 1, -0.25, 1]) {
    current = { ...current, delta: { local: [dx, 0, 0], distance: dx } }
    const frame = preview.getSnapshot()
    const { candidate, reason } = frame
    expect(reason).toBeNull()
    if (!candidate) throw new Error('没有有效预览')
    expect(preview.getSnapshot()).toBe(frame)
    current = {
      ...current,
      rawDelta: { local: [dx + 0.01, 0, 0], distance: dx + 0.01 },
      delta: { local: [dx, 0, 0], distance: dx },
    }
    expect(preview.getSnapshot()).toBe(frame)
    expect(resolveBlockSelection(candidate, face)?.anchor).toEqual([1 + dx, 1, 0])
    expect(blockDefinition.getFloorPlacementVolume(candidate)).toMatchObject({
      size: [2 + dx, 2, 2],
    })
    expect(blockDefinition.floorplan(candidate)[0]?.outer[1]?.[0]).toBeCloseTo(1 + dx)
    expect(levels.levelNodes[0]).toBe(source)
    expect(store.getState()).toBe(snapshot)
  }
  expect(display).toHaveBeenCalledTimes(5)
  current = { ...current, delta: { local: [-2.1, 0, 0], distance: -2.1 } }
  const bad = preview.getSnapshot()
  expect(bad.reason).toContain('整体朝内')
  expect(bad.candidate).toBeUndefined()
  current = { ...current, drag: { ...drag }, delta: { local: [1, 0, 0], distance: 1 } }
  expect(preview.getSnapshot()).toBe(bad)
  expect(createMeshPreviewSource(input, display)?.getSnapshot().candidate).toBeDefined()
  expect(publish).not.toHaveBeenCalled()
})

test.each([false, true])('C7 推墙不能单帧越过薄障碍，连接邻墙 %s', /** connected 覆盖独立推墙与联动推墙 */ (connected) => {
  const { store, level, operations, registry } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const side = createWallNode({ parentId: level, start: [4, 0], end: [4, 5], height: 3 })
  const block = createBlockNode({ parentId: level, position: [2, 0, 1.025], size: [0.01, 1, 0.01] })
  expect(store.addNodes(connected ? [wall, side, block] : [wall, block]).success).toBe(true)
  const before = store.getState()
  const drag = inspectNode(before.nodes[wall.id]!, getSceneLevels(before, registry, level), operations)!.resize!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 模拟下一帧 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    drag.start('A', drag.end, 'move')
    drag.end(2)
    expect(store.getState()).toBe(before)
    drag.start('A', drag.end, 'move')
    for (const distance of [2, 3.5, 1.5]) {
      drag.move(/** 跳到障碍另一侧，目标位置本身合法 */ () => distance, true)
      vi.advanceTimersByTime(16)
      expect(drag.blocker()).toBe(block.id)
      expect((drag.getSnapshot().node as WallNode).start[1]).toBeCloseTo(0.92, 4)
      if (connected) expect((drag.related!.get(side.id)!.getSnapshot().node as WallNode).start[1]).toBeCloseTo(0.92, 4)
    }
    drag.move(/** 回拖恢复跟随 */ () => 0.4, true)
    vi.advanceTimersByTime(16)
    expect(drag.phase()).toBe('dragging')
    expect(publish).not.toHaveBeenCalled()
    drag.end(0.4, true)
    expect(publish).toHaveBeenCalledTimes(1)
    expect(store.getState().nodes[wall.id]!.start).toEqual([0, 0.4])
    expectHistoryRoundTrip(store, [before, store.getState()])
  } finally {
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('C7 菜单平移和端点扫过障碍时不发布，回到可行区间可以继续编辑', /** 端点绕固定端转动，最终位置没有重叠 */ () => {
  const { store, level, operations, registry } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const block = createBlockNode({ parentId: level, position: [2, 0, 1], size: [0.05, 1, 0.05] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const before = store.getState()
  const menu = operations.prepareWallMove(before, wall.id)!
  const blocked = menu.evaluateMove([2, 3])
  expect(blocked.result.status).toBe('conflict')
  expect(blocked.candidate.position[2]).toBeCloseTo(0.875, 4)
  expect(menu.commit(blocked.candidate)).toBeTruthy()
  const drag = inspectNode(before.nodes[wall.id]!, getSceneLevels(before, registry, level), operations)!.resize!
  drag.startEndpoint('end', drag.end)
  drag.endEndpoint([4, 4], true)
  expect(store.getState()).toBe(before)
  drag.startEndpoint('end', drag.end)
  drag.endEndpoint([4, 0.5], true)
  expect(store.getState().nodes[wall.id]!.end).toEqual([4, 0.5])
})

test.each(['端盖', '墙在前', '障碍在前', '斜接'])('C7 端点扫掠与目标墙接入 %s', /** kind 覆盖短接触、接墙顺序与合法斜接 */ (kind) => {
  const { store, level, registry } = session()
  const free = kind === '端盖'
  const clear = kind === '斜接'
  /** start、end 为各场景的真实直墙轴线 */
  function line(start: WallNode['start'], end: WallNode['end']) {
    return createWallNode({ parentId: level, start, end, height: 3 })
  }
  const wall = clear ? line([0, 1], [4, 1]) : line([0, 0], free ? [4, 0] : [3.8, -0.25])
  const host = clear ? line([0, 0], [4, 0]) : line([4, -2], [4, 2])
  const block = createBlockNode({ parentId: level, position: free ? [4.04, 0, 2.05] : [3.9, 0, -0.14], size: [0.01, 1, 0.01] })
  const nodes = clear ? [host] : free ? [block] : kind === '墙在前' ? [host, block] : [block, host]
  expect(store.addNodes([wall, ...nodes]).success).toBe(true)
  const edit = createWallEndpointValidator(wall.id, 'end', store.getState(), registry)
  if (edit.status !== 'ready') throw new Error(edit.reason)
  const target: WallNode['end'] = clear ? [0, 0] : free ? [4, 4] : [4, 0]
  expect(edit.validate(target, !free).status).toBe('clear')
  const preview = edit.constrain(target, !free)
  if (clear) {
    expect(preview.blocked).toBeUndefined()
    expect(edit.constrain([2, 0.5], false).blocked).toBeUndefined()
  }
  else expect(preview.blocked).toMatchObject({ nodeId: block.id })
})

test('C7 异厚错台能跨过补墙尚未形成的区间', /** 邻墙 0.30 m 比选段厚，合法内推仍能形成短墙 */ () => {
  const { store, level, registry, operations } = session()
  addLegacyRectangle(store, level, [0, -3], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
  const [upper, lower] = Object.values(store.getState().nodes).filter(/** 取两段左外墙 */ (n) =>
    n.type === wallDefinition.type && (n as WallNode).start[0] === 0 && (n as WallNode).end[0] === 0)
  expect(store.updateNode(upper!.id, { thickness: 0.3 })).toBe(true)
  const before = store.getState()
  const drag = inspectNode(before.nodes[lower!.id]!, getSceneLevels(before, registry, level), operations)!.resize!
  expect(drag.start('A', drag.end, 'move')).toBe(true)
  drag.end(1, true)
  expect(store.getState().nodes[lower!.id]!.start).toEqual([1, 3])
})

test.each([3, 4])('C7 墙高 %s m 分支滑动、调厚、推移和重开续编', /** height 覆盖三米文件与默认层高 */ (height) => {
  const { store, registry, level, operations } = session()
  const edges = [[0, 0, 6, 0], [0, 0, 3, 4], [3, 4, 4.5, 6], [3, 4, 6, 0]] as const
  const walls = edges.map(/** 各段使用正式 ID，末段为 CB */ ([x, z, u, v]) =>
    createWallNode({ parentId: level, height, start: [x, z], end: [u, v] }))
  expect(store.addNodes(walls).success).toBe(true)
  const id = walls[3]!.id
  const before = store.getState()
  const steps = [before]
  const stop = store.subscribe(/** 按实际发布记录每个历史快照 */ () => steps.push(store.getState()))
  const drag = inspectNode(before.nodes[id]!, getSceneLevels(before, registry, level), operations)!.resize!
  drag.startEndpoint('start', drag.end)
  drag.endEndpoint([6, 8], true)
  expect(store.getState()).toBe(before)
  drag.startEndpoint('start', drag.end)
  drag.endEndpoint([3.15, 4.2], true)
  expect(steps).toHaveLength(2)
  expect(operations.commitWallThickness(store.getState(), id, 0.237)).toBe(true)
  const saved = store.getState()
  const reopened = openSceneFile(serializeSceneFile(saved), registry)
  const commands = createEditorOperations(reopened, registry, /** 原楼层 */ () => level)
  expect(commands.commitWallCornerMove(reopened.getState(), id, 0.24)).toBe(true)
  expect(operations.commitWallCornerMove(saved, id, 0.24)).toBe(true)
  stop()
  const moved = store.getState()
  expect(moved).toEqual(reopened.getState())
  expect(moved.nodes[id]!.thickness).toBe(0.237)
  expect(moved.nodes[id]!.start).toEqual(moved.nodes[walls[2]!.id]!.start)
  expect(steps).toHaveLength(4)
  expectHistoryRoundTrip(store, steps)
})

test('C7 闭环相邻两边改弯、拖弧弧角、调厚、拉直和再拖角', /** 连续使用上一笔的墙网，保持未拉直一侧的弓高 */ () => {
  const { store, registry, level, operations } = session()
  const points = [[0, 0], [6, 0], [6, 4], [0, 4]] as const
  const walls = points.map(/** start 和 i 按矩形顺序建立四边 */ (start, i) =>
    createWallNode({ parentId: level, start, end: points[(i + 1) % 4]!, height: 3 }))
  expect(store.addNodes(walls).success).toBe(true)
  const a = walls[0]!.id
  const b = walls[1]!.id
  const steps = [store.getState()]
  const stop = store.subscribe(/** 每个事件只增加一条历史 */ () => steps.push(store.getState()))
  expect(operations.commitWallCurve(store.getState(), a, 0.5)).toBe(true)
  expect(operations.commitWallCurve(store.getState(), b, -0.5)).toBe(true)
  expect(operations.commitWallJointMove(store.getState(), a, 'end', [6.15, 0.2])).toBe(true)
  expect(operations.commitWallThickness(store.getState(), b, 0.3)).toBe(true)
  expect(operations.commitWallCurve(store.getState(), a, 0)).toBe(true)
  expect(operations.commitWallJointMove(store.getState(), a, 'end', [6, 0])).toBe(true)
  stop()
  expect(store.getState().nodes[b]).toMatchObject({ start: [6, 0], thickness: 0.3, curveOffset: -0.5 })
  expect(steps).toHaveLength(7)
  for (const snapshot of steps) expect(openSceneFile(serializeSceneFile(snapshot), registry).getState()).toEqual(snapshot)
  expectHistoryRoundTrip(store, steps)
})

test('C7 切三段后调厚中段，恢复兼容才能合回', /** 首选首段，异厚两侧的墙不跟随改厚 */ () => {
  const { store, level, operations, registry } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 4])
  const before = store.getState()
  const wall = Object.values(before.nodes).find(/** 取上方横墙 */ (n) =>
    n.type === wallDefinition.type && (n as WallNode).start[1] === 0 && (n as WallNode).end[1] === 0)!
  const edit = operations.prepareSplit(before, wall.id)!
  expect(edit.commit({ ...edit.node, cuts: [2, 4] })).toBeNull()
  const split = store.getState()
  const ids = Object.keys(split.nodes).filter(/** 取新增两段 */ (id) => !before.nodes[id])
  const middle = ids[0]!
  expect(operations.commitWallThickness(split, middle, 0.3)).toBe(true)
  const thicker = store.getState()
  expect(thicker.nodes[wall.id]).toBe(split.nodes[wall.id])
  expect(thicker.nodes[ids[1]!]).toBe(split.nodes[ids[1]!])
  expect(operations.commitWallMerge(thicker, [wall.id, ...ids])).toBeTruthy()
  expect(store.getState()).toBe(thicker)
  expect(openSceneFile(serializeSceneFile(thicker), registry).getState()).toEqual(thicker)
  expect(operations.commitWallThickness(thicker, middle, 0.2)).toBe(true)
  const restored = store.getState()
  expect(operations.commitWallMerge(restored, [wall.id, ...ids])).toBeNull()
  expect(store.getState()).toEqual(before)
  expectHistoryRoundTrip(store, [before, split, thicker, restored, store.getState()])
})

test('C7 绕过障碍后回起点仍按最后一段路径复核', /** 回原点是移动目标，Esc 才直接丢弃草稿 */ () => {
  const { store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const block = createBlockNode({ parentId: level, position: [2, 0, 1], size: [0.01, 1, 0.01] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const move = operations.prepareWallMove(store.getState(), wall.id)!
  for (const point of [[10, 0], [10, 3], [2, 3]] as const) expect(move.evaluateMove(point).result.status).toBe('clear')
  expect(move.evaluateMove([2, 0]).result.status).toBe('conflict')
})

test('C7 弧墙切向平移不能越过擦边障碍', /** 两个相邻探测点之间只有短暂的真实弧带穿入 */ () => {
  const { store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 1 })
  const block = createBlockNode({ parentId: level, position: [2.05, 0, -1.1049], size: [0.01, 1, 0.01] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const move = operations.prepareWallMove(store.getState(), wall.id)!
  expect(move.evaluateMove([4, -1]).result.status).toBe('conflict')
})

test('C7 旧文件重叠的墙可以退出原占用', /** 途中不允许再穿入另一件障碍 */ () => {
  const { store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const blocks = [0, 2].map(/** z 分别为旧占用和新障碍 */ (z) =>
    createBlockNode({ parentId: level, position: [2, 0, z], size: [0.25, 1, 0.25] }))
  expect(store.addNodes([wall, ...blocks]).success).toBe(true)
  const move = operations.prepareWallMove(store.getState(), wall.id)!
  expect(move.evaluateMove([2, 1]).result.status).toBe('clear')
  expect(move.evaluateMove([2, 3]).result.status).toBe('conflict')
  expect(move.evaluateMove([2, 0]).result.status).toBe('conflict')
})

test('C7 长薄墙弓高可以超过旧的 32 步范围，不能跳过远处障碍', /** 同一取点反复确认不能推进，精确输入保持原值 */ () => {
  const { store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [20, 0], height: 3, thickness: 0.1 })
  const block = createBlockNode({ parentId: level, position: [10, 0, -6], size: [0.02, 1, 0.02] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const edit = operations.prepareWallCurve(store.getState(), wall.id)!
  for (const z of [-9, -9, -10]) expect(edit.shape.evaluate([10, z]).candidate.curveOffset).toBeCloseTo(5.94, 4)
  expect(edit.shape.numeric.evaluate(6).result.status).toBe('conflict')
  expect(edit.shape.evaluate([10, -4]).candidate.curveOffset).toBe(4)
})

test('菜单自由平移按墙心定位，保持扩展数据，回原位和过期不发布', /** 使用斜墙同时验证切向与法向位移 */ () => {
  const { level, store, registry, operations, selection, upper } = session()
  const wall = {
    ...createWallNode({ parentId: level, start: [0, 0], end: [3, 4], height: 2.7 }),
    finish: 'oak',
  }
  expect(store.addNode(wall).success).toBe(true)
  const snapshot = store.getState()
  const move = operations.prepareWallMove(snapshot, wall.id)!
  expect(move.node.position).toEqual([1.5, 0, 2])
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  const preview = move.evaluateMove([3.75, 1])
  expect(preview.result.status).toBe('clear')
  const expected = { ...wall, start: [2.25, -1], end: [5.25, 3] }
  expect(preview.candidate).toMatchObject(expected)
  expect(move.commit(move.evaluateMove([1.5, 2]).candidate)).toBeNull()
  selection.level = upper
  expect(move.commit(preview.candidate)).not.toBeNull()
  expect(publish).not.toHaveBeenCalled()
  selection.level = level
  expect(move.commit(preview.candidate)).toBeNull()
  expect(store.getState().nodes[wall.id]).toEqual(expected)
  expect(move.commit(move.node)).not.toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  const saved = store.getState()
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(snapshot)
  expect(store.redo()).toBe(true)
  expect(openSceneFile(serializeSceneFile(saved), registry).getState().nodes[wall.id]).toEqual(
    expected,
  )
  stop()
})

test('墙角点吸附同步两端和三维锚点，确认不重复吸附', /** 只对齐 X，保留没有匹配的 Z */ () => {
  const { level, store, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 2.7 })
  const other = createWallNode({ parentId: level, start: [4, 2], end: [6, 2], height: 3 })
  expect(store.addNodes([wall, other]).success).toBe(true)
  const move = operations.prepareWallMove(store.getState(), wall.id)!
  const preview = move.evaluateMove([2.04, 4.23], 'snap')
  expect(preview.candidate.position).toEqual([2, 0, 4.23])
  expect(preview.result).toMatchObject({ status: 'clear', volume: { position: [2, 0, 4.23] } })
  expect(move.commit(preview.candidate)).toBeNull()
  expect(store.getState().nodes[wall.id]).toEqual({ ...wall, start: [0, 4.23], end: [4, 4.23] })
})

test('A3 推墙双侧共享两面墙的预览，确认只发布一次并可重开继续推', /** 邻墙伸长受阻，回拖后按松手位置提交 */ () => {
  const { level, upper, store, registry, operations, selection } = session()
  const a = { ...createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 }), finish: 'oak' }
  const b = { ...createWallNode({ parentId: level, start: [4, 0], end: [4, 3], height: 3 }), label: '邻墙' }
  const block = createBlockNode({ parentId: level, position: [4, 0, -0.5], size: [0.1, 1, 0.1] })
  expect(store.addNodes([a, b, block]).success).toBe(true)
  const before = store.getState()
  const inspect = inspectNode(before.nodes[a.id]!, getSceneLevels(before, registry, level), operations)!
  const drag = inspect.resize!
  const linked = drag.related!.get(b.id)!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 模拟下一帧 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    expect(inspect.wallMove?.disabledReason).toBeTruthy()
    expect(drag.start('A', drag.end, 'resize')).toBe(true)
    drag.cancel()
    expect(drag.startEndpoint('start', drag.end)).toBe(false)
    expect(drag.startCurve(drag.end)).toBe(false)
    expect(linked.getSnapshot().node).toBe(before.nodes[b.id])
    expect(publish).not.toHaveBeenCalled()
    expect(drag.start('B', drag.end, 'move')).toBe(true)
    drag.move(/** 邻墙将穿过 Block */ () => -1)
    vi.advanceTimersByTime(16)
    expect(drag.phase()).toBe('invalid')
    expect(drag.blocker()).toBe(block.id)
    /* C7 主墙外沿先接触障碍，两面墙同时停在第一次接触的边界 */
    expect(drag.getSnapshot().reason).toContain('主墙')
    expect(linked.getSnapshot().node.start).toEqual([4, expect.closeTo(-0.35, 4)])
    expect(drag.getSnapshot().node.end).toBe(linked.getSnapshot().node.start)
    drag.end(-1)
    expect(linked.getSnapshot().node).toBe(before.nodes[b.id])
    expect(drag.getSnapshot().node).toBe(before.nodes[a.id])
    drag.start('A', drag.end, 'move')
    drag.move(/** 取消仍在队列里的预览 */ () => 1)
    drag.cancel()
    vi.advanceTimersByTime(16)
    expect(linked.getSnapshot().node).toBe(before.nodes[b.id])
    expect(operations.commitWallCornerMove(before, a.id, 0)).toBe(false)
    expect(operations.commitWallCornerMove(before, a.id, 3)).toBe(false)
    selection.level = upper
    expect(operations.commitWallCornerMove(before, a.id, 0.5)).toBe(false)
    selection.level = level
    drag.start('A', drag.end, 'move')
    drag.move(/** 与最终松手位置不同 */ () => 0.25)
    vi.advanceTimersByTime(16)
    expect(drag.getSnapshot().node.end).toBe(linked.getSnapshot().node.start)
    expect(linked.getSnapshot().footprint?.outer).toContainEqual([4.1, 0.15])
    expect(publish).not.toHaveBeenCalled()
    drag.end(0.5)
    const after = store.getState()
    expect(after.nodes[a.id]).toEqual({ ...a, start: [0, 0.5], end: [4, 0.5] })
    expect(after.nodes[b.id]).toEqual({ ...b, start: [4, 0.5] })
    expect(after.nodes[block.id]).toBe(before.nodes[block.id])
    expect(operations.commitWallCornerMove(before, a.id, 1)).toBe(false)
    expect(publish).toHaveBeenCalledTimes(1)
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 保留原工作层 */ () => level)
    expect(commands.commitWallCornerMove(restored.getState(), b.id, 0.5)).toBe(true)
    expect(restored.getState().nodes[b.id]).toEqual({ ...b, start: [3.5, 0.5], end: [3.5, 3] })
    expect(restored.getState().nodes[a.id]).toEqual({ ...a, start: [0, 0.5], end: [3.5, 0.5] })
  } finally {
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test.each(['A10-1 开口', 'A10-2 闭环'])('%s 调厚时两端只预览收口，确认只替换主墙并产生一步历史', /** shape 决定是否补对墙，两臂逆序添加 */ (shape) => {
  const { level, store, registry, operations } = session()
  const main = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const sides = [
    createWallNode({ parentId: level, start: [4, 0], end: [4, 3], height: 3 }),
    createWallNode({ parentId: level, start: [0, 3], end: [0, 0], height: 3 }),
  ]
  const back = createWallNode({ parentId: level, start: [4, 3], end: [0, 3], height: 3 })
  const closed = shape === 'A10-2 闭环'
  expect(store.addNodes(closed ? [main, ...sides, back] : [main, ...sides]).success).toBe(true)
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const drag = inspectNode(before.nodes[main.id]!, levels, operations)!.resize!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 模拟下一帧 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    expect(drag.start('B', drag.end, 'resize')).toBe(true)
    drag.move(/** 收至中心线，禁止提交 */ () => 0.1)
    vi.advanceTimersByTime(16)
    expect(drag.phase()).toBe('invalid')
    drag.move(/** 从失效位置回拖至 0.30 m */ () => -0.05)
    vi.advanceTimersByTime(16)
    const previews = sides.map(/** 按 id 读取两侧预览 */ ({ id }) => {
      const preview = drag.related!.get(id)!.getSnapshot()
      expect(preview.node).toEqual(before.nodes[id])
      expect(preview.node).not.toBe(before.nodes[id])
      expect(preview.footprint).not.toEqual(levels.footprints.get(id))
      return preview.footprint
    })
    expect(publish).not.toHaveBeenCalled()
    drag.end(-0.05)
    const after = store.getState()
    expect(after.nodes[main.id]).toEqual({ ...main, thickness: expect.closeTo(0.3, 12) })
    const saved = getSceneLevels(after, registry, level)
    if (closed) {
      expect(after.nodes[back.id]).toBe(before.nodes[back.id])
      expect(saved.footprints.get(back.id)).toEqual(levels.footprints.get(back.id))
    }
    for (const [index, side] of sides.entries()) {
      expect(after.nodes[side.id]).toBe(before.nodes[side.id])
      expect(saved.footprints.get(side.id)).toEqual(previews[index])
    }
    expect(operations.commitWallThickness(before, main.id, 'A', [0, 0.2])).toBe(false)
    expect(publish).toHaveBeenCalledTimes(1)
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 继续在原层编辑 */ () => level)
    expect(commands.commitWallThickness(restored.getState(), main.id, 'A', [0, -0.05])).toBe(true)
    expect(restored.getState().nodes[main.id]!.thickness).toBeCloseTo(0.2, 12)
  } finally {
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('A9 相邻矩形外角联动，两墙共用落点，远端 T 接只更新轮廓', /** 预览与正式文件重开共用原 ID */ () => {
  const { level, registry, store, operations } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 3])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 3], [6, 6])).toBeNull()
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const [top, side, shared] = levels.levelNodes.filter(/** node 为绘制顺序中的墙 */ (node) => node.type === wallDefinition.type)
  if (!top || !side || !shared) throw new Error('缺少矩形边')
  const drag = inspectNode(top, levels, operations)!.resize!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  expect(operations.commitWallJointMove(before, top.id, 'end', [6, 0])).toBe(false)
  expect(operations.commitWallJointMove(before, top.id, 'end', [0, 0])).toBe(false)
  expect(operations.commitWallJointMove(before, shared.id, 'end', [1, 3])).toBe(false)
  expect(publish).not.toHaveBeenCalled()
  expect(drag.start('A', drag.end, 'move')).toBe(true)
  drag.cancel()
  expect(drag.startEndpoint('end', drag.end)).toBe(true)
  drag.setSnapping({ mode: 'grid', step: 0.5 })
  drag.endEndpoint([5.54, 0.46], false)
  const after = store.getState()
  expect(operations.commitWallJointMove(before, top.id, 'end', [5, 0])).toBe(false)
  expect(publish).toHaveBeenCalledTimes(1)
  stop()
  expect(after.nodes[top.id]).toEqual({ ...top, end: [5.5, 0.5] })
  expect(after.nodes[side.id]).toEqual({ ...side, start: [5.5, 0.5] })
  expect(after.nodes[shared.id]).toBe(shared)
  expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
  expectHistoryRoundTrip(store, [before, after])
  const restored = openSceneFile(serializeSceneFile(after), registry)
  const commands = createEditorOperations(restored, registry, /** 保持原工作层 */ () => level)
  const reopened = restored.getState()
  const reverse = inspectNode(reopened.nodes[side.id]!, getSceneLevels(reopened, registry, level), commands)!.resize!
  expect(reverse.startEndpoint('end', reverse.end)).toBe(false)
  expect(reverse.startEndpoint('start', reverse.end)).toBe(true)
  reverse.endEndpoint([6, 0], true)
  expect(restored.getState().nodes).toEqual(before.nodes)
})

test('A9-4 齐平处只推下段，确认时只分配一个 ID，八墙一次发布', /** 外推与内收分别从相同七墙场景开始 */ () => {
  for (const d of [-0.5, 0.5]) {
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    const before = store.getState()
    const levels = getSceneLevels(before, registry, level)
    const walls = levels.levelNodes.filter(/** 本层正式墙 */ (node) => node.type === wallDefinition.type) as WallNode[]
    expect(walls).toHaveLength(7)
    const outer = walls.find(/** CE 左下段 */ (wall) =>
      wall.start[0] === 0 && wall.end[0] === 0 && wall.start[1] === 3,
    )!
    const notify = vi.fn()
    const stop = store.subscribe(notify)
    const mint = vi.spyOn(globalThis.crypto, 'randomUUID')
    try {
      const drag = inspectNode(outer, levels, operations)!.resize!
      expect(drag.start('A', drag.end, 'move')).toBe(true)
      drag.cancel()
      for (const invalid of [0, 0.005, 4])
        expect(operations.commitWallCornerMove(before, outer.id, invalid)).toBe(false)
      expect(mint).not.toHaveBeenCalled()
      expect(notify).not.toHaveBeenCalled()
      expect(operations.commitWallCornerMove(before, outer.id, d)).toBe(true)
      expect(operations.commitWallCornerMove(before, outer.id, d)).toBe(false)
      expect(mint).toHaveBeenCalledTimes(1)
      expect(notify).toHaveBeenCalledTimes(1)
    } finally {
      mint.mockRestore()
      stop()
    }
    const after = store.getState()
    const added = Object.values(after.nodes).filter(/** 仅一段新墙 */ (node) => !before.nodes[node.id])
    expect(added).toHaveLength(1)
    const bridge = wallDefinition.schema.parse(added[0])
    expect(bridge.id).toMatch(/^wall_/)
    expect([bridge.start, bridge.end]).toEqual(expect.arrayContaining([[0, 0], [d, 0]]))
    for (const wall of walls) {
      /** point 只允许 CE、EF 和内收时的 CD 移动原端点 */
      function shift(point: WallNode['start']) {
        if (point[0] !== 0) return point
        if (wall === outer || point[1] === 3 || (d > 0 && wall.start[1] === 0 && wall.end[1] === 0))
          return [d, point[1]]
        return point
      }
      expect(after.nodes[wall.id]).toEqual({ ...wall, start: shift(wall.start), end: shift(wall.end) })
    }
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    expect(restored.getState().nodes).toEqual(after.nodes)
  }
})

test('B8-1 外凸 GH 单独改弯、重开、拉直再跨点内收', /** 从双矩形的齐平七墙开始，接缝预览须与正式墙网逐墙一致 */ () => {
  const { level, registry, store, operations } = session()
  addLegacyRectangle(store, level, [0, -3], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
  const initial = store.getState()
  const walls = getSceneLevels(initial, registry, level).levelNodes.filter(
    /** 只取当前楼层的正式墙 */ (node) => node.type === wallDefinition.type,
  ) as WallNode[]
  const gh = walls.find(/** 原 CE 从下往上存储 */ (wall) =>
    wall.start[0] === 0 && wall.start[1] === 3 && wall.end[0] === 0)!
  expect(operations.commitWallCornerMove(initial, gh.id, -0.5)).toBe(true)
  const before = store.getState()
  const original = getFloorContext(before, registry).footprints
  const gc = Object.keys(before.nodes).find(/** 外推只增加一条连接墙 */ (id) => !initial.nodes[id])!
  const edit = operations.prepareWallCurve(before, gh.id)
  if (!edit) throw new Error('外凸段两端均为双墙角，应可独立改弯')
  expect(edit.shape.neighbors).toHaveLength(2)
  expect(edit.shape.neighbors).toContain(before.nodes[gc])
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  const preview = edit.shape.numeric.evaluate(0.2)
  expect(preview.result.status).toBe('clear')
  expect(publish).not.toHaveBeenCalled()
  expect(edit.commit(preview.candidate)).toBeNull()
  stop()
  expect(publish).toHaveBeenCalledTimes(1)
  const bent = store.getState()
  expect(bent.nodes[gh.id]).toEqual({ ...before.nodes[gh.id], curveOffset: 0.2 })
  expect(Object.keys(bent.nodes)).toEqual(Object.keys(before.nodes))
  const plans = getFloorContext(bent, registry).footprints
  expect(plans.get(gh.id)?.arcBand?.ends).toBeDefined()
  for (const [id, plan] of original) {
    if (id === gh.id) continue
    expect(bent.nodes[id]).toBe(before.nodes[id])
    const side = preview.related?.find(/** 只有 GC 和 HF 重算近端 */ (item) => item.node.id === id)
    expect(plans.get(id)).toEqual(side?.footprint ?? plan)
  }
  expect(operations.commitWallCornerMove(bent, gh.id, 1)).toBe(false)
  expectHistoryRoundTrip(store, [before, bent])
  const restored = openSceneFile(serializeSceneFile(bent), registry)
  const commands = createEditorOperations(restored, registry, /** 仍在原工作层 */ () => level)
  const reopened = restored.getState()
  expect(getFloorContext(reopened, registry).footprints).toEqual(plans)
  const straight = commands.prepareWallCurve(reopened, gh.id)!
  const draft = straight.shape.numeric.evaluate(0)
  expect(draft.result.status).toBe('clear')
  for (const side of draft.related!) expect(side.footprint).toEqual(original.get(side.node.id))
  expect(straight.commit(draft.candidate)).toBeNull()
  const flat = restored.getState()
  expect(getFloorContext(flat, registry).footprints).toEqual(original)
  expect(commands.commitWallCornerMove(flat, gh.id, 1)).toBe(true)
  const inset = restored.getState()
  expect(inset.nodes[gh.id]).toMatchObject({ start: [0.5, 3], end: [0.5, 0] })
  expect(inset.nodes[gc]).toBeUndefined()
  expect(Object.keys(inset.nodes)).toHaveLength(Object.keys(before.nodes).length)
  expectHistoryRoundTrip(restored, [reopened, flat, inset])
  expect(commands.prepareWallCurve(inset, gh.id)).toBeDefined()
})

test.each([-0.75, -0.5])('B9 外凸墙下端 X 为 %s 时改弯、调厚、拉直并回齐', /** x 区分拖斜路径和原位改弯对照 */ (x) => {
  const { level, registry, store, operations } = session()
  addLegacyRectangle(store, level, [0, -3], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
  const initial = store.getState()
  const wall = getSceneLevels(initial, registry, level).levelNodes.find(
    /** 原 CE 从下向上，外推后起点为 H */ (node) => String(node.start) === '0,3' && String(node.end) === '0,0',
  )!
  const steps = [initial]
  const stop = store.subscribe(/** 每次正式发布保留一份快照 */ () => steps.push(store.getState()))
  expect(operations.commitWallCornerMove(initial, wall.id, -0.5)).toBe(true)
  expect(operations.commitWallThickness(store.getState(), wall.id, 0.3)).toBe(true)
  if (x !== -0.5)
    expect(operations.commitWallJointMove(store.getState(), wall.id, 'start', [x, 3])).toBe(true)
  const straight = store.getState()
  /** rise 为目标弓高，按原 ID 核对预览中的接缝及拉直后的正式轮廓 */
  function bend(rise: number) {
    const before = store.getState()
    const edit = createWallCurveValidator(wall.id, before, registry)
    if (edit.status !== 'ready') throw new Error(edit.reason)
    const draft = edit.validate(rise)
    if (draft.status !== 'clear') throw new Error(draft.status)
    expect(operations.commitWallCurve(before, wall.id, rise)).toBe(true)
    const plans = getFloorContext(store.getState(), registry).footprints
    for (const [id, plan] of draft.footprints!) expect(plans.get(id)).toEqual(plan)
  }
  bend(0.2)
  bend(-0.1)
  const bent = store.getState()
  const restored = openSceneFile(serializeSceneFile(bent), registry)
  const commands = createEditorOperations(restored, registry, /** 在原楼层继续调厚 */ () => level)
  expect(commands.commitWallThickness(restored.getState(), wall.id, 0.24)).toBe(true)
  const thickness = createWallThicknessValidator(wall.id, bent, registry)
  if (thickness.status !== 'ready') throw new Error(thickness.reason)
  const preview = thickness.validateValue(0.24)
  if (preview.status !== 'clear') throw new Error(preview.status)
  expect(operations.commitWallThickness(bent, wall.id, 20)).toBe(false)
  expect(store.getState()).toBe(bent)
  expect(operations.commitWallThickness(bent, wall.id, 0.24)).toBe(true)
  const thickened = store.getState()
  const plans = getFloorContext(thickened, registry).footprints
  expect(preview.footprints?.size).toBe(3)
  for (const [id, plan] of preview.footprints!) expect(plans.get(id)).toEqual(plan)
  expect(thickened).toEqual(restored.getState())
  expect(thickened.nodes[wall.id]).toEqual({ ...straight.nodes[wall.id], curveOffset: -0.1, thickness: 0.24 })
  for (const id of Object.keys(straight.nodes))
    if (id !== wall.id) expect(thickened.nodes[id]).toBe(straight.nodes[id])
  bend(0)
  if (x !== -0.5)
    expect(operations.commitWallJointMove(store.getState(), wall.id, 'start', [-0.5, 3])).toBe(true)
  expect(operations.commitWallThickness(store.getState(), wall.id, 0.2)).toBe(true)
  expect(operations.commitWallCornerMove(store.getState(), wall.id, 0.5)).toBe(true)
  stop()
  expect(steps).toHaveLength(x === -0.5 ? 9 : 11)
  expect(store.getState().nodes).toEqual({ ...initial.nodes, [wall.id]: { ...wall, curveOffset: 0 } })
  expectHistoryRoundTrip(store, steps)
})

test('B9 外凸墙改弯后移除近端旧削角，保留远端 T 接', /** 手画尖角 G，短臂 GC 同时带有削角和分支分界点 */ () => {
  const { level, registry, store, operations } = session()
  const a = [0, -3] as const
  const b = [4, -3] as const
  const c = [0, 0] as const
  const d = [4, 0] as const
  const f = [4, 3] as const
  const g = [-16, 0] as const
  const h = [-0.5, 3] as const
  const walls = ([[h, g], [g, c], [a, b], [a, c], [b, d], [c, d], [d, f], [f, h]] as const).map(
    /** 首墙从 H 指向 G，第二面由 G 接到共墙 C */ ([start, end]) =>
      createWallNode({ parentId: level, start, end, height: 3 }),
  )
  expect(store.addNodes(walls).success).toBe(true)
  const before = store.getState()
  const gc = walls[1]!.id
  expect(getFloorContext(before, registry).footprints.get(gc)?.outer).toHaveLength(6)
  const edit = operations.prepareWallCurve(before, walls[0]!.id)!
  const draft = edit.shape.numeric.evaluate(1)
  expect(draft.result.status).toBe('clear')
  expect(edit.commit(draft.candidate)).toBeNull()
  const plans = getFloorContext(store.getState(), registry).footprints
  expect(plans.get(gc)?.outer).toHaveLength(5)
  for (const side of draft.related!) expect(side.footprint).toEqual(plans.get(side.node.id))
})

test('B8-1 齐平与内收段共用 T 接，弯曲、反向、拉直保留三面邻墙身份', /** 旧墙旁用 Rectangle 建立正式分段，选中 CE 或内收后的 GH */ () => {
  for (const inset of [0, 0.5]) {
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    const initial = store.getState()
    const wall = getSceneLevels(initial, registry, level).levelNodes.find(
      /** 原 CE 从左下角指向共墙 */ (node) => node.type === wallDefinition.type &&
        String(node.start) === '0,3' && String(node.end) === '0,0',
    )!
    if (inset) expect(operations.commitWallCornerMove(initial, wall.id, inset)).toBe(true)
    const before = store.getState()
    const steps = [before]
    for (const curveOffset of [0.2, -0.2, 0]) {
      const current = store.getState()
      const edit = operations.prepareWallCurve(current, wall.id)
      if (!edit) throw new Error('一端为 T 点的外墙段应可改弯')
      const draft = edit.shape.numeric.evaluate(curveOffset)
      expect(draft.result.status).toBe('clear')
      expect(draft.related).toHaveLength(3)
      expect(store.getState()).toBe(current)
      const publish = vi.fn()
      const stop = store.subscribe(publish)
      expect(edit.commit(draft.candidate)).toBeNull()
      stop()
      expect(publish).toHaveBeenCalledTimes(1)
      const after = store.getState()
      expect(after.nodes[wall.id]).toEqual({ ...before.nodes[wall.id], curveOffset })
      expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
      for (const id of Object.keys(before.nodes))
        if (id !== wall.id) expect(after.nodes[id]).toBe(before.nodes[id])
      const plans = getFloorContext(after, registry).footprints
      for (const side of draft.related!) expect(side.footprint).toEqual(plans.get(side.node.id))
      const restored = openSceneFile(serializeSceneFile(after), registry)
      expect(restored.getState()).toEqual(after)
      if (curveOffset) {
        const commands = createEditorOperations(restored, registry, /** 在原楼层单独复验端点资格 */ () => level)
        expect(commands.commitWallJointMove(restored.getState(), wall.id, 'end', [inset + 0.1, 0])).toBe(false)
        expect(commands.commitWallJointMove(restored.getState(), wall.id, 'start', [inset + 0.1, 3.1])).toBe(true)
      }
      steps.push(after)
    }
    expect(getFloorContext(store.getState(), registry).footprints).toEqual(getFloorContext(before, registry).footprints)
    expectHistoryRoundTrip(store, steps)
  }
})

test.each([[0, Math.sqrt(5) / 4], [0.2, 0.3295418731803888]])(
  'B8-4 子段弓高 %s 与尾段 %s 共切，恢复等厚仍保留接缝',
  /** first 为首段弓高，second 令直弧或异圆双弧在原接点共切 */ (first, second) => {
    const { registry, store, level, operations } = session()
    const wall = createWallNode({ parentId: level, height: 4, start: [0, 0], end: [4, 0], curveOffset: 1 })
    expect(store.addNode(wall).success).toBe(true)
    expect(operations.commitTwoPointDrawing(wallTool, level, [2, -1], [2, 1])).toBeNull()
    const tail = Object.values(store.getState().nodes).find(/** 新增子弧 */ (node) => node.id !== wall.id && node.curveOffset)!
    expect(operations.commitWallCurve(store.getState(), wall.id, first)).toBe(true)
    expect(operations.commitWallThickness(store.getState(), tail.id, 0.3)).toBe(true)
    expect(operations.commitWallCurve(store.getState(), tail.id, second)).toBe(true)
    expect(operations.commitWallThickness(store.getState(), tail.id, 0.2)).toBe(true)
    const saved = store.getState()
    expect(openSceneFile(serializeSceneFile(saved), registry).getState()).toEqual(saved)
  },
)

test('C6 弧身接入后再切尾段，靠支墙的子弧仍可调厚、改弯和拉直', /** 支墙与远段各自保留正式接缝 */ () => {
  const { registry, store, level, operations } = session()
  const main = createWallNode({ parentId: level, height: 4, start: [0, 0], end: [4, 0], curveOffset: 1 })
  expect(store.addNode(main).success).toBe(true)
  expect(operations.commitTwoPointDrawing(wallTool, level, [2, -1], [2, 1])).toBeNull()
  const before = store.getState()
  const tail = Object.values(before.nodes).find(/** 取朝原终点的半弧 */ (node) => node.id !== main.id && node.curveOffset)!
  const edit = operations.prepareSplit(before, tail.id)!
  expect(edit.commit({ ...edit.node, cuts: [2.5 * Math.atan(0.5)] })).toBeNull()
  const split = store.getState()
  const far = Object.keys(split.nodes).find(/** 新切出的远端 */ (id) => !before.nodes[id])!
  for (const value of [0.3, 0.04, 0]) {
    const ok = value === 0.3 ? operations.commitWallThickness(split, tail.id, value)
      : operations.commitWallCurve(split, tail.id, value)
    expect(ok, String(value)).toBe(true)
    const after = store.getState()
    expect(after.nodes[tail.id]!.arcSectionEnd).toBe('start')
    expect(after.nodes[far]).toBe(split.nodes[far])
    const plans = wallDefinition.buildFloorPlans(Object.values(after.nodes))
    expect(plans.get(tail.id)?.joinedWallIds?.size).toBe(3)
    expect(plans.get(far)?.joinedWallIds).toContain(tail.id)
    expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
    expect(store.undo()).toBe(true)
  }
  /* 恢复等厚后可以保留带标记的一段，反向选择不能删除受保护的接点 */
  expect(operations.commitWallThickness(split, tail.id, 0.3)).toBe(true)
  expect(operations.commitWallThickness(store.getState(), tail.id, 0.2)).toBe(true)
  const restored = store.getState()
  expect(operations.commitWallMerge(restored, [far, tail.id])).toBeTruthy()
  expect(operations.commitWallMerge(restored, [tail.id, far])).toBeNull()
  expect(store.getState().nodes[tail.id]!.arcSectionEnd).toBe('start')
})

test('B8-4 子段均拉直再切首段，原接点只属于切口后段', /** 保留首段原 ID 时不能把弧墙分段端留在新切口 */ () => {
  const { registry, store, level, operations } = session()
  const wall = createWallNode({ parentId: level, height: 4, start: [0, 0], end: [4, 0], curveOffset: 1 })
  expect(store.addNode(wall).success).toBe(true)
  expect(operations.commitTwoPointDrawing(wallTool, level, [2, -1], [2, 1])).toBeNull()
  const tail = Object.values(store.getState().nodes).find(/** 找到第二段 */ (node) => node.id !== wall.id && node.curveOffset)!
  for (const id of [wall.id, tail.id]) expect(operations.commitWallCurve(store.getState(), id, 0)).toBe(true)
  const before = store.getState()
  const split = operations.prepareSplit(before, wall.id)!
  const preview = split.evaluate([1, -0.5], { mode: 'off', step: 0.25 }, 1)
  expect(split.commit(preview.candidate)).toBeNull()
  const after = store.getState()
  const part = Object.values(after.nodes).find(/** 只新增一段 */ (node) => !before.nodes[node.id])!
  expect(after.nodes[wall.id]!.arcSectionEnd).toBeUndefined()
  expect(part.arcSectionEnd).toBe('end')
  expect(operations.commitWallCurve(after, tail.id, 0.2)).toBe(true)
  const plans = wallDefinition.buildFloorPlans(Object.values(store.getState().nodes))
  expect(plans.get(part.id)?.joinedWallIds).toContain(wall.id)
  expect(plans.get(part.id)?.continuations?.get(String(part.start))).toBe(wall.id)
  expect(openSceneFile(serializeSceneFile(store.getState()), registry).getState()).toEqual(store.getState())
})

test.each([0, 1])('B8-4 子段 %i 重开后单独改弯、调厚、拉直并恢复', /** index 依次选原墙首段和新增尾段 */ (index) => {
  const { registry, store, level, operations } = session()
  const wall = createWallNode({ parentId: level, height: 4, start: [-2, 0], end: [2, 0], curveOffset: 1 })
  expect(store.addNode(wall).success).toBe(true)
  const before = store.getState()
  const joint = [-1, 1.5 - Math.sqrt(5.25)] as const
  expect(operations.commitTwoPointDrawing(wallTool, level, joint, [-1, 1])).toBeNull()
  const split = store.getState()
  const arcs = Object.values(split.nodes).filter(/** 按主墙与新增段分别验收 */ (node) => node.curveOffset)
  const target = arcs[index] as WallNode
  const steps = [before, split]
  for (const [action, value] of [
    ['curve', 0.2], ['thickness', 0.3], ['curve', 0], ['thickness', 0.237],
    ['curve', -0.05], ['thickness', 0.2], ['curve', target.curveOffset!],
    ['thickness', 0.3], ['curve', 0],
  ] as const) {
    const current = store.getState()
    const reopened = openSceneFile(serializeSceneFile(current), registry)
    const commands = createEditorOperations(reopened, registry, /** 原工作层 */ () => level)
    const saved = reopened.getState()
    if (action === 'curve') {
      const edit = commands.prepareWallCurve(saved, target.id)
      if (!edit) throw new Error('子段应能继续改弯')
      const draft = edit.shape.numeric.evaluate(value)
      expect(draft.result.status).toBe('clear')
      expect(draft.related).toHaveLength(2)
      expect(edit.commit(draft.candidate)).toBeNull()
      const plans = getFloorContext(reopened.getState(), registry).footprints
      for (const item of draft.related!) expect(item.footprint).toEqual(plans.get(item.node.id))
      expect(operations.commitWallCurve(current, target.id, value)).toBe(true)
    } else {
      expect(commands.commitWallThickness(saved, target.id, value)).toBe(true)
      expect(operations.commitWallThickness(current, target.id, value)).toBe(true)
    }
    const after = store.getState()
    expect(after).toEqual(reopened.getState())
    expect(after.nodes[target.id]).toMatchObject({ start: target.start, end: target.end,
      [action === 'curve' ? 'curveOffset' : 'thickness']: value })
    for (const id of Object.keys(current.nodes))
      if (id !== target.id) expect(after.nodes[id]).toBe(current.nodes[id])
    steps.push(after)
  }
  expectHistoryRoundTrip(store, steps)
})

test.each(['2d', '3d'] as const)('B8-4 Wall 在 %s 从弧身起笔或落笔，按弧长吸附并一次发布', /** view 指定真实墙面命中的来源 */ (view) => {
  const { registry, store, level, operations } = session()
  const wall = createWallNode({ parentId: level, height: 4, start: [-2, 0], end: [2, 0], curveOffset: 1 })
  expect(store.addNode(wall).success).toBe(true)
  const before = store.getState()
  const { levelNodes, footprints, nodesByLevel } = getSceneLevels(before, registry, level)
  const context = { registry, height: 4, footprints, nodesByLevel }
  const targets = collectWallSnapTargets(levelNodes, level, footprints, context)
  const validate = createWallPolygonValidator(levelNodes, level, context)
  const cursor = createDrawToolCursor(0.25)
  cursor.setTargets(targets.endpoints, undefined, targets.bodies)
  const measure = Object.assign(
    /** point 与真实弧顶重合时优先命中弧长中点 */ (point: readonly [number, number]) =>
      ({ pixels: Math.hypot(point[0], point[1] + 1) * 100, depth: 1 }),
    { pickSurface: /** 未到墙面 */ () => null },
  )
  cursor.onMove([0, 0], view, measure)
  expect(cursor.store.getState().midpoint?.point).toEqual([0, -1])
  const surface = Object.assign(
    /** 非中点通过真实表面拾取 */ () => ({ pixels: Infinity, depth: 1 }),
    { pickSurface: /** 同一真实弧带上的墙面点 */ () => ({ nodeId: wall.id, point: [-1, -0.8] as const }) },
  )
  cursor.onMove([0, 0], view, surface)
  const snapped = cursor.store.getState().point!
  const angle = Math.atan2(2, 1.5) - 1.25 / 2.5
  expect(snapped[0]).toBeCloseTo(-2.5 * Math.sin(angle), 10)
  expect(snapped[1]).toBeCloseTo(1.5 - 2.5 * Math.cos(angle), 10)
  const from = view === '2d' ? snapped : [0, 1] as const
  const to = view === '2d' ? [-1, 1] as const : [0, -1] as const
  const preview = validate([from], to, 'line')
  if (preview.kind !== 'close' || !('outlines' in preview)) throw new Error(preview.kind)
  expect(preview.outlines[0]).toHaveLength(5)
  expect(store.getState()).toBe(before)
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  expect(operations.commitTwoPointDrawing(wallTool, level, from, to)).toBeNull()
  stop()
  expect(publish).toHaveBeenCalledTimes(1)
  const after = store.getState()
  const saved = getSceneLevels(after, registry, level)
  expect(saved.levelNodes).toHaveLength(3)
  const arm = saved.levelNodes.find(/** 唯一新增的直臂 */ (node) => !node.curveOffset)!
  expect(saved.footprints.get(arm.id)?.outer).toEqual(preview.outlines[0])
  expect(after.nodes[wall.id]!.start).toEqual(wall.start)
  expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
  expectHistoryRoundTrip(store, [before, after])
})

test('B8-4 导入弧墙 ID 与临时墙名撞名时仍可接到对面直墙', /** 同一操作需要同时拆开直墙和弧墙 */ () => {
  const { store, registry, level, operations } = session()
  const host = { ...createWallNode({ parentId: level, start: [-2, 0], end: [2, 0], height: 4, curveOffset: 1 }), id: 'draft_0' }
  const line = createWallNode({ parentId: level, start: [-1, 1], end: [1, 1], height: 4 })
  expect(store.addNodes([host, line]).success).toBe(true)
  const before = store.getState()
  const { levelNodes, nodesByLevel, footprints } = getSceneLevels(before, registry, level)
  const validate = createWallPolygonValidator(levelNodes, level, { registry, height: 4, footprints, nodesByLevel })
  const result = validate([[0, -1]], [0, 1], 'line')
  expect(result).toMatchObject({ kind: 'close', outlines: [expect.any(Array)] })
  expect(operations.commitTwoPointDrawing(wallTool, level, [0, -1], [0, 1])).toBeNull()
  const after = store.getState()
  expect(getSceneLevels(after, registry, level).levelNodes).toHaveLength(5)
  expect(after.nodes[host.id]!.end).toEqual([0, -1])
  expectHistoryRoundTrip(store, [before, after])
})

test('B8-4 空弦不切，穿弧、相切、近端和落点新增障碍均不能发布', /** 确认时重新读取当前工作层 */ () => {
  const { store, level, operations, registry } = session()
  const host = createWallNode({ parentId: level, height: 4, start: [-2, 0], end: [2, 0], curveOffset: 1 })
  expect(store.addNode(host).success).toBe(true)
  const before = store.getState()
  const { levelNodes, nodesByLevel, footprints } = getSceneLevels(before, registry, level)
  const validate = createWallPolygonValidator(levelNodes, level, { registry, height: 4, footprints, nodesByLevel })
  expect(validate([[0, 1]], [0, 0], 'line')).toMatchObject({ kind: 'close', splits: [] })
  expect(validate([[0, 1]], [0, -1], 'polygon').kind).toBe('invalid')
  for (const [from, to] of [
    [[0, 1], [0, -2]], [[0, -1], [1, -1]], [[0, -1], [4, 1]],
    [[0, 1], [2, 0]], [[0, 1], [1.999, 1.5 - Math.sqrt(6.25 - 1.999 ** 2)]],
  ] as const) {
    expect(validate([from], to, 'line').kind).toBe('invalid')
    expect(operations.commitTwoPointDrawing(wallTool, level, from, to)).toBeTruthy()
    expect(store.getState()).toBe(before)
  }
  expect(validate([[0, 1]], [0, -1], 'line').kind).toBe('close')
  expect(store.addNode(createBlockNode({ parentId: level, position: [0, 0, 0] })).success).toBe(true)
  const blocked = store.getState()
  expect(operations.commitTwoPointDrawing(wallTool, level, [0, 1], [0, -1])).toBeTruthy()
  expect(store.getState()).toBe(blocked)
})

test.each([-0.5, 0.5])('B8-3 错台 %s m 的短段独立改弯、调厚、拉直与回齐保护', /** offset 控制外凸 GC 或内收 CG */ (offset) => {
  const { level, registry, store, operations } = session()
  addLegacyRectangle(store, level, [0, -3], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
  const initial = store.getState()
  const side = getSceneLevels(initial, registry, level).levelNodes.find(
    /** 下方左墙由底端指向共墙 */ (node) => String(node.start) === '0,3' && String(node.end) === '0,0',
  )!
  expect(operations.commitWallCornerMove(initial, side.id, offset)).toBe(true)
  const stepped = store.getState()
  const id = Object.keys(stepped.nodes).find(/** 新增的半米连接段 */ (key) => !initial.nodes[key])!
  const steps = [stepped]
  for (const rise of [0.05, -0.05]) {
    const before = store.getState()
    const edit = operations.prepareWallCurve(before, id)
    if (!edit) throw new Error('半米短连接段应能改弯')
    for (const invalid of [0.5, -0.5]) {
      expect(edit.shape.numeric.evaluate(invalid).result.status).toBe('invalid')
      expect(operations.commitWallCurve(before, id, invalid)).toBe(false)
    }
    const draft = edit.shape.numeric.evaluate(rise)
    expect(draft.result.status).toBe('clear')
    expect(draft.related).toHaveLength(3)
    expect(store.getState()).toBe(before)
    expect(edit.commit(draft.candidate)).toBeNull()
    const after = store.getState()
    steps.push(after)
    expect(after.nodes[id]).toEqual({ ...before.nodes[id], curveOffset: rise })
    const plans = getFloorContext(after, registry).footprints
    for (const neighbor of draft.related!) {
      expect(neighbor.footprint).toEqual(plans.get(neighbor.node.id))
      expect(after.nodes[neighbor.node.id]).toBe(before.nodes[neighbor.node.id])
    }
    const reopened = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(reopened, registry, /** 恢复工作层 */ () => level)
    const saved = reopened.getState()
    for (const distance of [-offset, -2 * offset])
      expect(commands.commitWallCornerMove(saved, side.id, distance)).toBe(false)
    expect(reopened.getState()).toBe(saved)
    expect(reopened.undo()).toBe(false)
    expect(operations.commitWallThickness(after, id, 0.3)).toBe(true)
    const thick = store.getState()
    expect(thick.nodes[id]).toEqual({ ...after.nodes[id], thickness: 0.3 })
    expect(openSceneFile(serializeSceneFile(thick), registry).getState()).toEqual(thick)
    steps.push(thick)
    if (rise > 0) {
      expect(operations.commitWallThickness(thick, id, 0.2)).toBe(true)
      steps.push(store.getState())
    }
  }
  expect(operations.commitWallCurve(store.getState(), id, 0)).toBe(true)
  steps.push(store.getState())
  expect(operations.commitWallCornerMove(store.getState(), side.id, -offset)).toBe(false)
  expect(operations.commitWallThickness(store.getState(), id, 0.2)).toBe(true)
  steps.push(store.getState())
  expect(operations.commitWallCornerMove(store.getState(), side.id, -offset)).toBe(true)
  expect(store.getState().nodes).toEqual(initial.nodes)
  expectHistoryRoundTrip(store, [...steps, store.getState()])
})

test.each([null, [0, 0], [8, 0], [4, -3], [4, 3]])(
  'B8-2 共墙双向改弯、调厚、联动推移与拉直，四格外端 %j',
  /** tip 依次指向四格中心的四条正式分段，空值为双矩形 */ (tip) => {
    const grid = !!tip
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    if (grid)
      for (const z of [-3, 0])
        expect(operations.commitTwoPointDrawing(rectangleTool, level, [4, z], [8, z + 3])).toBeNull()
    const before = store.getState()
    const walls = getSceneLevels(before, registry, level).levelNodes.filter(
      /** 仅比较本层正式墙 */ (node) => node.type === wallDefinition.type,
    ) as WallNode[]
    expect(walls).toHaveLength(grid ? 12 : 7)
    const wall = walls.find(/** 任意存储方向的共墙 */ (node) =>
      [node.start, node.end].some(/** 一端在中央 */ (point) => String(point) === '4,0') &&
      [node.start, node.end].some(/** 另一端在外墙 */ (point) => String(point) === String(tip ?? [0, 0])))!
    const axis = wall.start[0] === wall.end[0] ? 0 : 1
    const steps = [before]
    expect(operations.commitWallThickness(before, wall.id, 0.3)).toBe(true)
    steps.push(store.getState())
    for (const offset of [0.5, -0.5, 0]) {
      const current = store.getState()
      const edit = operations.prepareWallCurve(current, wall.id)
      expect(edit).toBeTruthy()
      const draft = edit!.shape.numeric.evaluate(offset)
      expect(draft.result.status).toBe('clear')
      expect(draft.related).toHaveLength(grid ? 5 : 4)
      expect(edit!.commit(draft.candidate)).toBeNull()
      const after = store.getState()
      steps.push(after)
      const plans = getFloorContext(after, registry).footprints
      for (const side of draft.related!) expect(side.footprint).toEqual(plans.get(side.node.id))
      expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
      for (const side of walls) if (side !== wall) expect(after.nodes[side.id]).toBe(current.nodes[side.id])
      if (offset !== -0.5) continue
      expect(operations.commitWallThickness(after, wall.id, 0.24)).toBe(true)
      steps.push(store.getState())
      expect(operations.commitWallJointMove(store.getState(), wall.id, 'start', [1, 1])).toBe(false)
      for (const distance of [0.5, -1, 0.5]) {
        const original = store.getState()
        expect(operations.commitWallCornerMove(original, wall.id, distance)).toBe(true)
        const moved = store.getState()
        steps.push(moved)
        expect(moved.nodes[wall.id]).toMatchObject({ curveOffset: -0.5, thickness: 0.24 })
        const delta = Math.sign(axis ? wall.end[0] - wall.start[0] : wall.start[1] - wall.end[1]) * distance
        for (const side of walls) {
          for (const key of ['start', 'end'] as const) {
            const expected = [...(original.nodes[side.id] as WallNode)[key]]
            if (side[key][axis] === wall.start[axis]) expected[axis] = expected[axis]! + delta
            expect(moved.nodes[side.id]![key]).toEqual(expected)
          }
        }
        expect(openSceneFile(serializeSceneFile(moved), registry).getState()).toEqual(moved)
      }
    }
    expect(Object.keys(store.getState().nodes)).toEqual(Object.keys(before.nodes))
    expect(operations.commitWallCornerMove(store.getState(), wall.id, 0.5)).toBe(true)
    expectHistoryRoundTrip(store, [...steps, store.getState()])
  },
)

test.each([-1, 1])('B8-2 共墙两侧拒绝撞物和零净空，方向 %d', /** sign 指向需要检查的房间 */ (sign) => {
  const { level, store, operations } = session()
  addLegacyRectangle(store, level, [0, -1], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 1])).toBeNull()
  const before = store.getState()
  const wall = Object.values(before.nodes).find(/** 两侧共用的完整墙段 */ (node) =>
    node.type === wallDefinition.type && (node as WallNode).start[1] === 0 && (node as WallNode).end[1] === 0) as WallNode
  const offset = sign * Math.sign(wall.start[0] - wall.end[0])
  expect(operations.commitWallCurve(before, wall.id, offset * 0.8)).toBe(false)
  expect(store.getState()).toBe(before)
  expect(operations.commitWallCurve(before, wall.id, offset * 0.4)).toBe(true)
  const bent = store.getState()
  expect(operations.commitWallCornerMove(bent, wall.id, -offset * 0.4)).toBe(false)
  expect(operations.commitWallThickness(bent, wall.id, 1)).toBe(false)
  expect(store.getState()).toBe(bent)
  const block = createBlockNode({ parentId: level, position: [2, 0, sign * 0.7], size: [0.1, 1, 0.1] })
  expect(store.addNodes([block]).success).toBe(true)
  const blocked = store.getState()
  expect(operations.commitWallCurve(blocked, wall.id, offset * 0.6)).toBe(false)
  expect(operations.commitWallCornerMove(blocked, wall.id, -offset * 0.2)).toBe(false)
  expect(operations.commitWallThickness(blocked, wall.id, 0.6)).toBe(false)
  expect(store.getState()).toBe(blocked)
  expect(operations.commitWallCornerMove(blocked, wall.id, offset * 0.1)).toBe(true)
})

test('B8-1 下方局部弧墙不锁住上方 AB 的对称调厚', /** 对照截图的外凸状态，以及齐平和内收时的正式 T 点 */ () => {
  for (const offset of [-0.5, 0, 0.5]) {
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    const initial = store.getState()
    const walls = getSceneLevels(initial, registry, level).levelNodes.filter(
      /** 只取当前楼层的墙 */ (node) => node.type === wallDefinition.type,
    ) as WallNode[]
    const top = walls.find(/** 上方水平外墙 */ (node) => node.start[1] === -3 && node.end[1] === -3)!
    const lower = walls.find(/** 下方左侧段 */ (node) => String(node.start) === '0,3' && String(node.end) === '0,0')!
    if (offset) expect(operations.commitWallCornerMove(initial, lower.id, offset)).toBe(true)
    if (offset > 0) {
      const bridge = Object.keys(store.getState().nodes).find(/** 只加厚内收新增的 CG */ (id) => !initial.nodes[id])!
      expect(operations.commitWallThickness(store.getState(), bridge, 0.3)).toBe(true)
    }
    expect(operations.commitWallCurve(store.getState(), lower.id, 0.4)).toBe(true)
    if (offset >= 0)
      expect(operations.commitWallJointMove(store.getState(), lower.id, 'start', [offset + 0.1, 3.1])).toBe(true)
    const bent = store.getState()
    const levels = getSceneLevels(bent, registry, level)
    const edit = inspectNode(bent.nodes[top.id]!, levels, operations)!.resize!
    edit.startNumber()
    edit.updateNumber('0.30')
    expect(edit.getSnapshot().node.thickness).toBe(0.3)
    edit.updateNumber('0.30', true)
    const after = store.getState()
    expect(after.nodes[top.id]).toEqual({ ...top, thickness: 0.3 })
    for (const id of Object.keys(bent.nodes)) if (id !== top.id) expect(after.nodes[id]).toBe(bent.nodes[id])
    expect(getFloorContext(after, registry).footprints.get(lower.id)).toEqual(levels.footprints.get(lower.id))
    expectHistoryRoundTrip(store, [bent, after])
  }
})

test('B8-1 原短臂没有形成完整 T 接时不开放弯曲', /** 内收 0.15 m 不足以容纳 0.20 m 厚的连接墙接缝 */ () => {
  const { level, store, operations } = session()
  const points = [[0, -3], [4, -3], [0, 0], [4, 0], [0.15, 0], [0.15, 3], [4, 3]] as const
  const walls = [[0, 1], [0, 2], [1, 3], [2, 4], [4, 3], [4, 5], [5, 6], [3, 6]].map(
    /** i、j 为两端索引 */ ([i, j]) => createWallNode({ parentId: level, height: 3, start: points[i!]!, end: points[j!]! }),
  )
  expect(store.addNodes(walls).success).toBe(true)
  expect(operations.prepareWallCurve(store.getState(), walls[5]!.id)).toBeUndefined()
})

test('A9-5 从两侧错台重开后回齐或跨点，仅最终落点进入历史', /** 用 A9-4 生成短墙，重开后不依赖上次手势 */ () => {
  for (const offset of [-0.5, 0.5]) {
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    const initial = store.getState()
    const walls = getSceneLevels(initial, registry, level).levelNodes.filter(
      /** 本层正式墙 */ (node) => node.type === wallDefinition.type,
    ) as WallNode[]
    const side = walls.find(/** CE 的原始方向为从 E 到 C */ (wall) =>
      wall.start[0] === 0 && wall.start[1] === 3 && wall.end[0] === 0,
    )!
    expect(operations.commitWallCornerMove(initial, side.id, offset)).toBe(true)
    const stepped = store.getState()
    const oldId = Object.keys(stepped.nodes).find(/** 仅 A9-4 增加的连接墙 */ (id) => !initial.nodes[id])!
    for (const target of [0, -offset]) {
      const restored = openSceneFile(serializeSceneFile(stepped), registry)
      const commands = createEditorOperations(restored, registry, /** 保持工作层 */ () => level)
      const before = restored.getState()
      const notify = vi.fn()
      const stop = restored.subscribe(notify)
      const mint = vi.spyOn(globalThis.crypto, 'randomUUID')
      try {
        const drag = inspectNode(before.nodes[side.id]!, getSceneLevels(before, registry, level), commands)!.resize!
        drag.setSnapping({ mode: 'lines', step: 0.5 })
        expect(drag.start('A', drag.end, 'move')).toBe(true)
        drag.end(target - offset + (target === 0 ? 0.03 : 0))
        expect(notify).toHaveBeenCalledTimes(1)
        expect(mint).toHaveBeenCalledTimes(target === 0 ? 0 : 1)
      } finally {
        stop()
        mint.mockRestore()
      }
      const after = restored.getState()
      expect(after.nodes[oldId]).toBeUndefined()
      if (target === 0) expect(after.nodes).toEqual(initial.nodes)
      else {
        const added = Object.values(after.nodes).filter(/** 跨点只给另一侧新墙分配身份 */ (node) => !before.nodes[node.id])
        expect(added).toHaveLength(1)
        const bridge = wallDefinition.schema.parse(added[0])
        expect([bridge.start, bridge.end]).toEqual(expect.arrayContaining([[0, 0], [target, 0]]))
        expect(after.nodes[side.id]).toEqual({ ...side, start: [target, 3], end: [target, 0] })
        expect(commands.commitWallCornerMove(after, side.id, -target)).toBe(true)
        expect(restored.getState().nodes).toEqual(initial.nodes)
        expect(restored.undo()).toBe(true)
      }
      expect(restored.undo()).toBe(true)
      expect(restored.getState()).toBe(before)
      expect(restored.redo()).toBe(true)
      expect(restored.getState()).toBe(after)
    }
    expect(store.updateNode(oldId, { finish: 'oak' })).toBe(true)
    const protectedStore = openSceneFile(serializeSceneFile(store.getState()), registry)
    const commands = createEditorOperations(protectedStore, registry, /** 保持工作层 */ () => level)
    const before = protectedStore.getState()
    for (const d of [-offset, -2 * offset]) expect(commands.commitWallCornerMove(before, side.id, d)).toBe(false)
    expect(protectedStore.getState()).toBe(before)
    expect(protectedStore.undo()).toBe(false)
    expect(protectedStore.updateNode(oldId, { thickness: 0.25 })).toBe(true)
    const thick = protectedStore.getState()
    const inspected = inspectNode(thick.nodes[side.id]!, getSceneLevels(thick, registry, level), commands)
    expect(inspected?.wallMove?.disabledReason).toContain(oldId)
    expect(commands.commitWallCornerMove(thick, side.id, -offset)).toBe(false)
    expect(protectedStore.getState()).toBe(thick)
  }
})

test('A9-2 矩形工具绘制错台后复用短墙，重开可反推', /** 从外凸半米的独立场景分别向两侧推移 */ () => {
  for (const distance of [-0.5, 0.25]) {
    const { level, registry, store, operations } = session()
    const draw = operations.commitTwoPointDrawing
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(draw(rectangleTool, level, [-0.5, 0], [4, 3])).toBeNull()
    const before = store.getState()
    const walls = getSceneLevels(before, registry, level).levelNodes.filter(
      /** 只取正式墙 */ (node) => node.type === wallDefinition.type,
    ) as WallNode[]
    expect(walls).toHaveLength(8)
    const outer = walls.find(/** GH 两端均在外凸位置 */ (wall) => wall.start[0] === -0.5 && wall.end[0] === -0.5)!
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    for (const d of [0.49, 0.51]) expect(operations.commitWallCornerMove(before, outer.id, d)).toBe(false)
    expect(store.getState()).toBe(before)
    expect(operations.commitWallCornerMove(before, outer.id, distance)).toBe(true)
    expect(publish).toHaveBeenCalledTimes(1)
    stop()
    const after = store.getState()
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    /** point 只有 G、H 随主墙移动 */
    function shifted(point: WallNode['start']) {
      return point[0] === -0.5 ? [point[0] + distance, point[1]] : point
    }
    for (const wall of walls)
      expect(after.nodes[wall.id]).toEqual({ ...wall, start: shifted(wall.start), end: shifted(wall.end) })
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 保持原楼层 */ () => level)
    expect(commands.commitWallCornerMove(restored.getState(), outer.id, -distance)).toBe(true)
    expect(restored.getState().nodes).toEqual(before.nodes)
  }
})

test('A9-1 上下外墙分别推移只发布三墙，撤销重做保持七个 ID', /** 每次从齐平双矩形开始 */ () => {
  for (const z of [-3, 3]) {
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    const before = store.getState()
    const walls = getSceneLevels(before, registry, level).levelNodes.filter(
      /** 仅统计正式墙 */ (node) => node.type === wallDefinition.type,
    ) as WallNode[]
    expect(walls).toHaveLength(7)
    const outer = walls.find(/** 按外边位置选择 */ (wall) => wall.start[1] === z && wall.end[1] === z)!
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(operations.commitWallCornerMove(before, outer.id, 2.8)).toBe(false)
    expect(operations.commitWallCornerMove(before, outer.id, 0.5)).toBe(true)
    expect(publish).toHaveBeenCalledTimes(1)
    stop()
    const after = store.getState()
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    for (const wall of walls) {
      /** point 仅在外边上时向共墙收进半米 */
      function shifted(point: WallNode['start']) {
        return point[1] === z ? [point[0], z - Math.sign(z) * 0.5] : point
      }
      expect(after.nodes[wall.id]).toEqual({ ...wall, start: shifted(wall.start), end: shifted(wall.end) })
    }
    expectHistoryRoundTrip(store, [before, after])
  }
})

test('A4 矩形推边共用两端预览，对边不写入且三墙只发布一次', /** 失败、取消、历史、重开和过期操作 */ () => {
  const { level, registry, store, operations } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 4])
  const block = createBlockNode({ parentId: level, position: [0, 0, -0.5], size: [0.1, 1, 0.1] })
  expect(store.addNode(block).success).toBe(true)
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const walls = levels.levelNodes.filter(/** node 为本层墙 */ (node) => node.type === wallDefinition.type)
  const [main, right, opposite, left] = walls
  if (!main || !right || !opposite || !left) throw new Error('未生成四面墙')
  const drag = inspectNode(main, levels, operations)!.resize!
  const linked = drag.related!
  /* 对边仅在拖角时刷新收口，推墙时仍取原正式节点 */
  expect([...linked.keys()]).toEqual([left.id, right.id, opposite.id])
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 模拟下一帧 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    drag.start('B', drag.end, 'move')
    drag.move(/** 起点侧受阻 */ () => -1)
    vi.advanceTimersByTime(16)
    expect(drag.blocker()).toBe(block.id)
    drag.end(-1)
    expect(store.getState()).toBe(before)
    drag.start('A', drag.end, 'move')
    drag.move(/** 同一帧读取两端 */ () => 1)
    vi.advanceTimersByTime(16)
    expect(linked.get(left.id)!.getSnapshot().node.end).toBe(drag.getSnapshot().node.start)
    expect(linked.get(right.id)!.getSnapshot().node.start).toBe(drag.getSnapshot().node.end)
    expect(linked.get(opposite.id)!.getSnapshot().node).toBe(opposite)
    drag.cancel()
    expect(linked.get(left.id)!.getSnapshot().node).toBe(left)
    expect(linked.get(right.id)!.getSnapshot().node).toBe(right)
    expect(publish).not.toHaveBeenCalled()
    drag.start('A', drag.end, 'move')
    drag.end(1)
    const after = store.getState()
    expect(after.nodes[main.id]).toEqual({ ...main, start: [0, 1], end: [6, 1] })
    expect(after.nodes[left.id]).toEqual({ ...left, end: [0, 1] })
    expect(after.nodes[right.id]).toEqual({ ...right, start: [6, 1] })
    expect(after.nodes[opposite.id]).toBe(opposite)
    expect(getFloorContext(after, registry).footprints.get(opposite.id)).toEqual(levels.footprints.get(opposite.id))
    expect(operations.commitWallCornerMove(before, main.id, 2)).toBe(false)
    expect(publish).toHaveBeenCalledTimes(1)
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 恢复工作层 */ () => level)
    expect(commands.commitWallCornerMove(restored.getState(), opposite.id, 0.5)).toBe(true)
    expect(restored.getState().nodes[main.id]).toEqual(after.nodes[main.id])
    expect(restored.getState().nodes[left.id]?.start).toEqual([0, 3.5])
    expect(restored.getState().nodes[right.id]?.end).toEqual([6, 3.5])
  } finally {
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('A5 三角形推边一次发布，重开后沿原斜率推回', /** 使用多边形工具生成正式墙网，越过顶点不写入 */ () => {
  const { level, registry, store, operations } = session()
  const triangle = [[0, 0], [6, 0], [3, 4]] as const
  expect(operations.commitPolygon(level, triangle, triangle[0])).toBeNull()
  const before = store.getState()
  const walls = getSceneLevels(before, registry, level).levelNodes.filter(
    /** node 只取正式墙 */ (node) => node.type === wallDefinition.type,
  )
  const [main, right, left] = walls
  if (!main || !right || !left) throw new Error('未生成三面墙')
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  expect(operations.commitWallCornerMove(before, main.id, 4.1)).toBe(false)
  expect(store.getState()).toBe(before)
  expect(operations.commitWallCornerMove(before, main.id, 0.5)).toBe(true)
  expect(publish).toHaveBeenCalledTimes(1)
  stop()
  const after = store.getState()
  expect(after.nodes[main.id]).toEqual({ ...main, start: [0.375, 0.5], end: [5.625, 0.5] })
  expect(after.nodes[right.id]).toEqual({ ...right, start: [5.625, 0.5] })
  expect(after.nodes[left.id]).toEqual({ ...left, end: [0.375, 0.5] })
  expectHistoryRoundTrip(store, [before, after])
  const restored = openSceneFile(serializeSceneFile(after), registry)
  const commands = createEditorOperations(restored, registry, /** 恢复工作层 */ () => level)
  expect(commands.commitWallCornerMove(restored.getState(), main.id, -0.5)).toBe(true)
  for (const wall of walls) expect(restored.getState().nodes[wall.id]).toEqual(wall)
})

test('A6 绘墙拆分后推 T/X 接，原 ID 跟随起点区间，重开后可推另一轴', /** 两次绘制后的分段数量和方向在推墙期间保持不变 */ () => {
  for (const from of [0, -2]) {
    const { level, registry, store, operations } = session()
    const draw = operations.commitTwoPointDrawing
    expect(draw(wallTool, level, [0, 0], [8, 0])).toBeNull()
    const original = Object.values(store.getState().nodes).find(
      /** node 取第一面贯通墙 */ (node) => node.type === wallDefinition.type,
    )!
    expect(draw(wallTool, level, [4, from], [4, 3])).toBeNull()
    const before = store.getState()
    const walls = getSceneLevels(before, registry, level).levelNodes
      .filter(/** node 只统计正式分段 */ (node) => node.type === wallDefinition.type)
      .map(/** node 按原方向检查两端 */ (node) => wallDefinition.schema.parse(node))
    expect(walls).toHaveLength(from ? 4 : 3)
    expect(before.nodes[original.id]).toMatchObject({ start: [0, 0], end: [4, 0] })
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(operations.commitWallCornerMove(before, original.id, 3.1)).toBe(false)
    expect(store.getState()).toBe(before)
    expect(operations.commitWallCornerMove(before, original.id, 0.5)).toBe(true)
    expect(publish).toHaveBeenCalledTimes(1)
    stop()
    const after = store.getState()
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    for (const wall of walls) {
      for (const key of ['start', 'end'] as const) {
        const [x, z] = wall[key]
        expect(after.nodes[wall.id]?.[key]).toEqual([x, z === 0 ? 0.5 : z])
      }
    }
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 恢复工作层 */ () => level)
    const arm = walls.find(/** wall 取正向竖墙 */ (wall) => wall.end[1] === 3)!
    expect(commands.commitWallCornerMove(restored.getState(), arm.id, 1)).toBe(true)
    expect(restored.getState().nodes[original.id]).toMatchObject({ start: [0, 0.5], end: [3, 0.5] })
  }
})

test('A10-3 T/X 调厚只发布选中段，所有邻墙保留原引用，重开可续编', /** 从正式绘制产生的分段和未拆 X 两种文档开始 */ () => {
  for (const shape of ['T', 'X', '贯通']) {
    const { level, registry, store, operations } = session()
    const height = getSceneLevels(store.getState(), registry, level).levelHeight!
    const main = createWallNode({ parentId: level, start: [0, 0], end: [8, 0], height })
    expect(store.addNode(main).success).toBe(true)
    if (shape === '贯通') {
      expect(store.addNode(createWallNode({ parentId: level, start: [4, -2], end: [4, 3], height })).success).toBe(true)
    } else {
      expect(operations.commitTwoPointDrawing(wallTool, level, [4, shape === 'T' ? 0 : -2], [4, 3])).toBeNull()
    }
    const before = store.getState()
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(operations.commitWallThickness(before, main.id, 'A', [0, 4])).toBe(false)
    expect(operations.commitWallThickness(before, main.id, 'A', [0, 0.05])).toBe(true)
    const after = store.getState()
    expect(publish).toHaveBeenCalledTimes(1)
    stop()
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    for (const [id, original] of Object.entries(before.nodes)) {
      if (id === main.id) expect(after.nodes[id]).toEqual({ ...original, thickness: expect.closeTo(0.3, 12) })
      else expect(after.nodes[id]).toBe(original)
    }
    expect(after.nodes[main.id]!.end).toEqual([shape === '贯通' ? 8 : 4, 0])
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 原工作层 */ () => level)
    expect(commands.commitWallThickness(restored.getState(), main.id, 'B', [0, 0.05])).toBe(true)
    expect(restored.getState().nodes[main.id]!.thickness).toBeCloseTo(0.2, 12)
  }
})

test('A6 未拆贯通墙仅接缝更新，提交保留原节点引用', /** 即使节点不动，预览仍要传递新的接角轮廓 */ () => {
  const { level, registry, store, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const host = createWallNode({ parentId: level, start: [4, -2], end: [4, 3], height: 3 })
  expect(store.addNodes([wall, host]).success).toBe(true)
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const drag = inspectNode(before.nodes[wall.id]!, levels, operations)!.resize!
  const linked = drag.related!.get(host.id)!
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 模拟预览帧 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    drag.start('A', drag.end, 'move')
    drag.move(/** 接点上移半米 */ () => 0.5)
    vi.advanceTimersByTime(16)
    const draft = linked.getSnapshot()
    expect(draft.node).not.toBe(before.nodes[host.id])
    expect(draft.footprint).not.toEqual(levels.footprints.get(host.id))
    expect(store.getState()).toBe(before)
    drag.end(0.5)
    const after = store.getState()
    expect(after.nodes[host.id]).toBe(before.nodes[host.id])
    expect(getFloorContext(after, registry).footprints.get(host.id)).toEqual(draft.footprint)
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('A10-4 局部共墙和四格逐段调厚，接缝按 ID 预览，对边与同轴余段不改厚', /** 包含左侧分界高低不同的四格 */ () => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 在下一帧刷新手柄 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    for (const divide of [0, 2, 3]) {
      const { level, registry, store, operations } = session()
      addLegacyRectangle(store, level, [0, 0], [4, divide || 3])
      const rooms = divide
        ? [[0, divide, 4, 6], [4, 0, 8, 3], [4, 3, 8, 6]]
        : [[4, 1, 8, 2]]
      for (const [x, z, u, v] of rooms)
        expect(operations.commitTwoPointDrawing(rectangleTool, level, [x!, z!], [u!, v!])).toBeNull()
      const before = store.getState()
      const levels = getSceneLevels(before, registry, level)
      const walls = levels.levelNodes.filter(/** node 只取正式墙 */ (node) => node.type === wallDefinition.type)
      expect(walls).toHaveLength(divide ? (divide === 3 ? 12 : 13) : 9)
      for (const node of walls) {
        const drag = inspectNode(node, levels, operations)!.resize!
        expect(drag.start('A', drag.end, 'resize')).toBe(true)
        drag.move(/** 法向外拉 5 cm */ () => 0.05)
        vi.advanceTimersByTime(16)
        expect(drag.phase()).toBe('dragging')
        const previews = new Map<string, unknown>()
        for (const side of walls) {
          const preview = (node === side ? drag : drag.related?.get(side.id))?.getSnapshot()
          if (preview) expect(preview.node.id).toBe(side.id)
          previews.set(side.id, preview?.footprint ?? levels.footprints.get(side.id))
        }
        expect(store.getState()).toBe(before)
        drag.end(0.05)
        const after = store.getState()
        const saved = getSceneLevels(after, registry, level)
        expect(after.nodes[node.id]).toEqual({ ...node, thickness: expect.closeTo(0.3, 12) })
        for (const side of walls) {
          if (side.id !== node.id) expect(after.nodes[side.id]).toBe(before.nodes[side.id])
          expect(saved.footprints.get(side.id)).toEqual(previews.get(side.id))
        }
        expect(store.undo()).toBe(true)
        expect(store.getState()).toBe(before)
      }
    }
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('A10-4 内外错台调厚后重开，保护短段直到恢复原厚', /** offset 指定 CE 推出或推入半米 */ () => {
  for (const offset of [-0.5, 0.5]) {
    const { level, registry, store, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [4, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
    const initial = store.getState()
    const side = getSceneLevels(initial, registry, level).levelNodes.find(
      /** node 定位从 E 到 C 的左下段 */ (node) => String(node.start) === '0,3' && String(node.end) === '0,0',
    )!
    expect(operations.commitWallCornerMove(initial, side.id, offset)).toBe(true)
    const stepped = store.getState()
    const id = Object.keys(stepped.nodes).find(/** 只新增一面短墙 */ (key) => !initial.nodes[key])!
    const short = wallDefinition.schema.parse(stepped.nodes[id])
    const delta = 0.05 * Math.sign(short.end[0] - short.start[0])
    expect(operations.commitWallThickness(stepped, id, 'A', [0, delta])).toBe(true)
    const edited = store.getState()
    expect(edited.nodes[id]!.thickness).toBeCloseTo(0.3, 12)
    expectHistoryRoundTrip(store, [initial, stepped, edited])
    const restored = openSceneFile(serializeSceneFile(edited), registry)
    const commands = createEditorOperations(restored, registry, /** 重开保留原工作层 */ () => level)
    const before = restored.getState()
    for (const distance of [-offset, -2 * offset])
      expect(commands.commitWallCornerMove(before, side.id, distance)).toBe(false)
    expect(restored.getState()).toBe(before)
    expect(restored.undo()).toBe(false)
    expect(commands.commitWallThickness(before, id, 'B', [0, delta])).toBe(true)
    const compatible = restored.getState()
    expect(commands.commitWallCornerMove(compatible, side.id, -offset)).toBe(true)
    expect(restored.getState().nodes).toEqual(initial.nodes)
    expect(restored.undo()).toBe(true)
    expect(restored.getState()).toBe(compatible)
  }
})

test('A10-5 异厚矩形连续调厚、推墙、拖角、减薄和再推，历史和重开保留原墙', /** 反转存储方向并旋转整组 */ () => {
  for (const reverse of [false, true]) {
    const { store, registry, level, operations } = session()
    const sign = reverse ? -1 : 1
    /** x、z 是矩形局部坐标，反向样例同时用三四五三角形旋转 */
    function point(x: number, z: number): [number, number] {
      return reverse ? [13 + 0.8 * x - 0.6 * z, 17 + 0.6 * x + 0.8 * z] : [x, z]
    }
    const points = [point(0, 0), point(6, 0), point(6, 4), point(0, 4)]
    const walls = points.map(/** start 和 i 指定各墙原始端序与饰面 */ (start, i) => {
      const end = points[(i + 1) % 4]!
      return {
        ...createWallNode({ parentId: level, start: reverse ? end : start, end: reverse ? start : end,
          thickness: [0.2, 0.15, 0.3, 0.2][i]!, height: 2.7 }),
        finish: { material: 'oak', face: i }, extra: { key: i },
      }
    })
    expect(store.addNodes(walls).success).toBe(true)
    const target = walls[0]!
    const history = [store.getState()]
    const stop = store.subscribe(/** 每次正式发布收集一次完整快照 */ () => history.push(store.getState()))
    /** distance 从最新中心线量取，反向存储时抓取另一面 */
    function resize(distance: number) {
      const snapshot = store.getState()
      const { normal } = inspectNode(snapshot.nodes[target.id]!, getSceneLevels(snapshot, registry, level), operations)!.wallMove!.selection
      return operations.commitWallThickness(snapshot, target.id, reverse ? 'B' : 'A',
        [normal[0] * sign * distance, normal[1] * sign * distance])
    }
    expect(resize(0.05)).toBe(true)
    expect(operations.commitWallCornerMove(store.getState(), target.id, sign * 0.5)).toBe(true)
    expect(operations.commitWallJointMove(store.getState(), target.id, reverse ? 'start' : 'end', point(6, 0.75))).toBe(true)
    const tilted = store.getState()
    expect(tilted.nodes[target.id]!.thickness).toBeCloseTo(0.3, 12)
    expect(resize(-0.075)).toBe(true)
    expect(store.getState().nodes[target.id]).toEqual({ ...tilted.nodes[target.id], thickness: expect.closeTo(0.15, 12) })
    expect(operations.commitWallCornerMove(store.getState(), target.id, sign * 0.25)).toBe(true)
    stop()
    expect(history).toHaveLength(6)
    for (const wall of walls) {
      expect(store.getState().nodes[wall.id]).toMatchObject({
        height: wall.height, finish: wall.finish, extra: wall.extra,
        thickness: expect.closeTo(wall === target ? 0.15 : wall.thickness, 12),
      })
    }
    expectHistoryRoundTrip(store, history)
    const restored = openSceneFile(serializeSceneFile(store.getState()), registry)
    const commands = createEditorOperations(restored, registry, /** 保留原工作层 */ () => level)
    expect(commands.commitWallCornerMove(restored.getState(), target.id, -sign * 0.25)).toBe(true)
    const saved = wallDefinition.schema.parse(restored.getState().nodes[target.id])
    for (const key of ['start', 'end'] as const) {
      const expected = wallDefinition.schema.parse(tilted.nodes[target.id])[key]
      expect(saved[key][0]).toBeCloseTo(expected[0], 10)
      expect(saved[key][1]).toBeCloseTo(expected[1], 10)
    }
  }
})

test('A10-5 局部外墙改厚拖角后可恢复并回齐，跨点只替换旧短段', /** CE 改为斜墙后按新法向减薄 */ () => {
  const { level, registry, store, operations } = session()
  addLegacyRectangle(store, level, [0, -3], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
  const initial = store.getState()
  const side = getSceneLevels(initial, registry, level).levelNodes.find(
    /** node 是从 E 指向 C 的下段 */ (node) => String(node.start) === '0,3' && String(node.end) === '0,0',
  )!
  const steps = [initial]
  const stop = store.subscribe(/** 每次确认只应发布一次 */ () => steps.push(store.getState()))
  expect(operations.commitWallCornerMove(initial, side.id, -0.5)).toBe(true)
  const bridge = Object.keys(store.getState().nodes).find(/** id 是新增的 GC */ (id) => !initial.nodes[id])!
  expect(operations.commitWallThickness(store.getState(), side.id, 'B', [-0.05, 0])).toBe(true)
  expect(operations.commitWallJointMove(store.getState(), side.id, 'start', [-0.75, 3])).toBe(true)
  const tilted = store.getState()
  const scale = -0.03 / Math.hypot(3, 0.25)
  expect(operations.commitWallThickness(tilted, side.id, 'A', [3 * scale, 0.25 * scale])).toBe(true)
  expect(store.getState().nodes[side.id]).toEqual({ ...tilted.nodes[side.id], thickness: expect.closeTo(0.24, 12) })
  expect(operations.commitWallJointMove(store.getState(), side.id, 'start', [-0.5, 3])).toBe(true)
  const stepped = store.getState()
  expect(operations.commitWallCornerMove(stepped, side.id, 1)).toBe(true)
  const crossed = store.getState()
  expect(crossed.nodes[bridge]).toBeUndefined()
  expect(crossed.nodes[side.id]).toMatchObject({ thickness: expect.closeTo(0.24, 12), start: [0.5, 3], end: [0.5, 0] })
  expect(operations.commitWallThickness(crossed, bridge, 'A', [0, 0.05])).toBe(false)
  expect(operations.commitWallThickness(crossed, side.id, 'A', [-0.02, 0])).toBe(true)
  expect(operations.commitWallCornerMove(store.getState(), side.id, -0.5)).toBe(true)
  stop()
  expect(steps).toHaveLength(9)
  expect(store.getState().nodes).toEqual({ ...initial.nodes, [side.id]: { ...side, thickness: expect.closeTo(0.2, 12) } })
  expectHistoryRoundTrip(store, steps)
})

test('A10-6 共享墙输入原文和双侧预览，等值、非法、取消与过期确认零发布', /** 从共墙当前快照进入数值编辑 */ () => {
  const { level, upper, store, registry, operations, selection } = session()
  addLegacyRectangle(store, level, [0, -3], [4, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [4, 3])).toBeNull()
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const wall = levels.levelNodes.find(/** node 的中心线对应两个矩形共用的 CD */ (node) =>
    node.type === wallDefinition.type && wallDefinition.schema.parse(node).start[1] === 0 &&
      wallDefinition.schema.parse(node).end[1] === 0)!
  const edit = inspectNode(wall, levels, operations)!.resize!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  edit.startNumber()
  expect(edit.getSnapshot().numericText).toBe('0.2')
  expect(edit.start('A', edit.end, 'resize')).toBe(false)
  for (const text of ['', ' ', 'NaN', '1e309', '1e-999', '0x12', '0', '-1', '9']) {
    edit.updateNumber(text, true)
    expect(edit.phase()).toBe('invalid')
    expect(edit.getSnapshot().numericText).toBe(text)
  }
  edit.updateNumber('0.200', true)
  expect(edit.phase()).toBe('idle')
  edit.startNumber()
  edit.updateNumber('0.237')
  expect(edit.getSnapshot().node.thickness).toBe(0.237)
  edit.cancel()
  expect(edit.getSnapshot().node).toBe(wall)
  selection.level = upper
  expect(operations.commitWallThickness(before, wall.id, 0.237)).toBe(false)
  selection.level = level
  edit.startNumber()
  edit.updateNumber('0.237')
  const previews = new Map([...edit.related!].map(/** id 指向两侧四面相接的墙 */ ([id, source]) =>
    [id, source.getSnapshot().footprint] as const))
  expect(previews.size).toBe(4)
  expect(publish).not.toHaveBeenCalled()
  edit.updateNumber('0.237', true)
  const after = store.getState()
  expect(after.nodes[wall.id]).toEqual({ ...wall, thickness: 0.237 })
  for (const [id, footprint] of previews) {
    expect(after.nodes[id]).toBe(before.nodes[id])
    expect(getFloorContext(after, registry).footprints.get(id)).toEqual(footprint)
  }
  expect(operations.commitWallThickness(before, wall.id, 0.3)).toBe(false)
  expect(publish).toHaveBeenCalledTimes(1)
  stop()
  expectHistoryRoundTrip(store, [before, after])
  const restored = openSceneFile(serializeSceneFile(after), registry)
  expect(restored.getState().nodes[wall.id]!.thickness).toBe(0.237)
})

test('A7 整边和局部共墙一次提交，重开反推保留各区间 ID 和固定对边', /** 复用矩形工具的拆分与接角，原首段持有扩展字段 */ () => {
  for (const inset of [0, 1]) {
    const { level, registry, store, operations } = session()
    const draw = operations.commitTwoPointDrawing
    addLegacyRectangle(store, level, [0, 0], [4, 3])
    const original = Object.values(store.getState().nodes).find(
      /** node 是第一间矩形的右边 */ (node) => {
        if (node.type !== wallDefinition.type) return false
        const { start, end } = wallDefinition.schema.parse(node)
        return start[0] === 4 && end[0] === 4
      },
    )!
    expect(store.updateNode(original.id, { finish: 'oak' })).toBe(true)
    expect(draw(rectangleTool, level, [4, inset], [8, 3 - inset])).toBeNull()
    const before = store.getState()
    const levels = getSceneLevels(before, registry, level)
    const walls = levels.levelNodes
      .filter(/** node 只取本层墙 */ (node) => node.type === wallDefinition.type)
      .map(/** node 按正式存储方向读取区间 */ (node) => wallDefinition.schema.parse(node))
    expect(walls).toHaveLength(inset ? 9 : 7)
    const shared = walls.find(/** wall 的两个端点限定实际共用段 */ (wall) =>
      wall.start[0] === 4 && wall.end[0] === 4 && wall.start[1] === inset,
    )!
    expect(shared.end).toEqual([4, 3 - inset])
    expect(shared.id === original.id).toBe(!inset)
    const drag = inspectNode(before.nodes[shared.id]!, levels, operations)!.resize!
    /* 局部共墙端点沿竖轴滑动时，右侧支墙转向，右对边也须接收收口预览 */
    expect(drag.related?.size).toBe(walls.length - (inset ? 2 : 3))
    const right = walls.find(/** 仅局部共墙拖角时需要这面固定墙 */ (wall) => wall.start[0] === 8 && wall.end[0] === 8)!
    expect(drag.related?.has(right.id)).toBe(!!inset)
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(operations.commitWallCornerMove(before, shared.id, 4)).toBe(false)
    expect(store.getState()).toBe(before)
    expect(operations.commitWallCornerMove(before, shared.id, 0.5)).toBe(true)
    expect(operations.commitWallCornerMove(before, shared.id, -0.5)).toBe(false)
    expect(publish).toHaveBeenCalledTimes(1)
    stop()
    const after = store.getState()
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    expect(after.nodes[original.id]).toMatchObject({ start: [3.5, 0], end: [3.5, inset || 3], finish: 'oak' })
    for (const wall of walls) {
      if (wall.start[0] !== 4 && wall.end[0] !== 4)
        expect(after.nodes[wall.id]).toBe(before.nodes[wall.id])
      for (const key of ['start', 'end'] as const) {
        const [x, z] = wall[key]
        expect(after.nodes[wall.id]?.[key]).toEqual([x === 4 ? 3.5 : x, z])
      }
    }
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 重开后按原层复核 */ () => level)
    expect(commands.commitWallCornerMove(restored.getState(), shared.id, -0.5)).toBe(true)
    expect(restored.getState().nodes).toEqual(before.nodes)
  }
})

test.each([3, 2])('A7 四格左侧分界在 %d m 时各共用段均可推动整条轴', /** split 决定两侧分界对齐或错开 */ (split) => {
  const { level, store, operations } = session()
  for (const x of [0, 4]) {
    const z = x === 0 ? split : 3
    if (x === 0) addLegacyRectangle(store, level, [0, 0], [4, z])
    else expect(operations.commitTwoPointDrawing(rectangleTool, level, [x, 0], [x + 4, z])).toBeNull()
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [x, z], [x + 4, 6])).toBeNull()
  }
  const before = store.getState()
  const walls = Object.values(before.nodes)
    .filter(/** node 只统计正式墙 */ (node) => node.type === wallDefinition.type)
    .map(/** node 保留原轴方向 */ (node) => wallDefinition.schema.parse(node))
  expect(walls).toHaveLength(split === 3 ? 12 : 13)
  const shared = walls.filter(/** wall 是中轴上的共用段 */ (wall) => wall.start[0] === 4 && wall.end[0] === 4)
  expect(shared).toHaveLength(split === 3 ? 2 : 3)
  for (const part of shared) {
    const distance = part.start[1] < part.end[1] ? 0.5 : -0.5
    expect(operations.commitWallCornerMove(before, part.id, distance)).toBe(true)
    const after = store.getState()
    for (const wall of walls) {
      for (const key of ['start', 'end'] as const) {
        const [x, z] = wall[key]
        expect(after.nodes[wall.id]?.[key]).toEqual([x === 4 ? 3.5 : x, z])
      }
    }
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(before)
  }
})

test('推墙只发布一次，过期、回原位、切层和取消不写入', /** 两端共用同一位移，撤销恢复原墙 */ () => {
  const { level, store, registry, operations, selection, upper } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 2.7 })
  expect(store.addNode(wall).success).toBe(true)
  const snapshot = store.getState()
  const source = snapshot.nodes[wall.id]!
  const drag = inspectNode(source, getSceneLevels(snapshot, registry, level), operations)!.resize!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  drag.start('A', drag.end, 'move')
  drag.end(0)
  drag.start('B', drag.end, 'move')
  drag.cancel()
  drag.end(-2)
  selection.level = upper
  expect(operations.commitWallMove(snapshot, wall.id, 1)).toBe(false)
  selection.level = level
  expect(publish).not.toHaveBeenCalled()
  drag.start('B', drag.end, 'move')
  drag.end(-1)
  const saved = store.getState()
  expect(saved.nodes[wall.id]).toEqual({ ...source, start: [0, -1], end: [4, -1] })
  expect(operations.commitWallMove(snapshot, wall.id, 1)).toBe(false)
  expect(publish).toHaveBeenCalledTimes(1)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(snapshot)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(saved)
  expect(openSceneFile(serializeSceneFile(saved), registry).getState().nodes[wall.id]).toEqual(
    saved.nodes[wall.id],
  )
  stop()
})

test('单端点每帧只计算最后一次输入，自由拖动仍检查冲突，取消不写文档', /** 使用正式墙和同层邻墙 */ () => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'requestAnimationFrame',
    /** callback 由测试时钟驱动 */ (callback: () => void) => setTimeout(callback, 16),
  )
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    const { level, store, registry, operations } = session()
    const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 2.7 })
    const neighbor = createWallNode({ parentId: level, start: [6, 0], end: [8, 0], height: 3 })
    expect(store.addNodes([wall, neighbor]).success).toBe(true)
    const snapshot = store.getState()
    const history = store.getHistoryState()
    const levels = getSceneLevels(snapshot, registry, level)
    const drag = inspectNode(snapshot.nodes[wall.id]!, levels, operations)!.resize!
    drag.setSnapping({ mode: 'grid', step: 0.25 })
    expect(drag.startEndpoint('end', drag.end)).toBe(true)
    expect(drag.start('A', vi.fn())).toBe(false)
    const skipped = vi.fn()
    drag.moveEndpoint(skipped, false)
    drag.moveEndpoint(/** 网格落点只改变终点 */ () => [5.21, 0.04], false)
    vi.advanceTimersByTime(16)
    expect(skipped).not.toHaveBeenCalled()
    expect(drag.getSnapshot().node).toEqual({ ...wall, end: [5.25, 0] })
    drag.setSnapping({ mode: 'lines', step: 0.25 })
    drag.moveEndpoint(/** 邻墙角点的 X 对齐不改变起点 */ () => [5.96, 1], false)
    vi.advanceTimersByTime(16)
    expect(drag.getSnapshot().node).toEqual({ ...wall, end: [6, 1] })
    drag.setSnapping({ mode: 'off', step: 0.25 })
    vi.advanceTimersByTime(16)
    expect(drag.getSnapshot().node).toEqual({ ...wall, end: [5.96, 1] })
    drag.moveEndpoint(/** 自由落点穿入邻墙 */ () => [6.03, 0], true)
    vi.advanceTimersByTime(16)
    expect(drag.blocker()).toBe(neighbor.id)
    const limited = drag.getSnapshot().node as WallNode
    expect(limited.end[1]).toBeCloseTo(0.20059, 4)
    expect(checkFloorPlacement(limited, snapshot, registry, { movingNodeId: wall.id }).status).toBe('clear')
    drag.moveEndpoint(/** 回拖到合法位置 */ () => [5, 1], false)
    vi.advanceTimersByTime(16)
    expect(drag.phase()).toBe('dragging')
    expect(drag.blocker()).toBeUndefined()
    drag.moveEndpoint(skipped, false)
    drag.end()
    vi.advanceTimersByTime(16)
    expect(skipped).not.toHaveBeenCalled()
    expect(drag.getSnapshot().node).toBe(snapshot.nodes[wall.id])
    expect(store.getState()).toBe(snapshot)
    expect(store.getHistoryState()).toBe(history)
    drag.startEndpoint('end', drag.end)
    drag.moveEndpoint(skipped, false)
    drag.endEndpoint([6.03, 0], true)
    expect(store.getState()).toBe(snapshot)
    drag.startEndpoint('end', drag.end)
    drag.moveEndpoint(skipped, false)
    drag.endEndpoint([5.11, 1.01], true)
    vi.advanceTimersByTime(16)
    expect(skipped).not.toHaveBeenCalled()
    expect(store.getState().nodes[wall.id]).toEqual({ ...wall, end: [5.11, 1.01] })
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(snapshot)
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('墙属性标题跨层连续编号，接角、弯曲和文件往返不改变编号', /** 其他构件不占用墙号 */ () => {
  const { store, registry, level, upper, operations } = session()
  const first = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const second = createWallNode({ parentId: upper, start: [0, 0], end: [4, 0], height: 3 })
  const third = createWallNode({ parentId: level, start: [4, 0], end: [4, 3], height: 3 })
  const block = createBlockNode({ parentId: level, position: [-3, 0, 1] })
  expect(store.addNodes([first, block, second]).success).toBe(true)
  /** snapshot 只提供已提交的墙体顺序，wall 指定查看的构件与楼层 */
  function title(snapshot: SceneSnapshot, wall: typeof first) {
    const levels = getSceneLevels(snapshot, registry, wall.parentId)
    return inspectNode(snapshot.nodes[wall.id]!, levels, operations)?.title
  }
  expect(title(store.getState(), first)).toBe('Wall 1')
  expect(title(store.getState(), second)).toBe('Wall 2')
  expect(store.addNodes([third]).success).toBe(true)
  expect(store.updateNode(second.id, { curveOffset: 0.5 })).toBe(true)
  const saved = store.getState()
  const reopened = openSceneFile(serializeSceneFile(saved), registry).getState()
  for (const snapshot of [saved, reopened]) {
    expect(title(snapshot, first)).toBe('Wall 1')
    expect(title(snapshot, second)).toBe('Wall 2')
    expect(title(snapshot, third)).toBe('Wall 3')
  }
})

test('弯曲只改弓高，拖回拉直和反向弯曲各记一步', /** 斜墙保留高度、两端、ID 和扩展字段 */ () => {
  const { store, registry, level, upper, selection, operations } = session()
  const wall = {
    ...createWallNode({ parentId: level, start: [-1, 1], end: [2, 5], height: 2.8 }),
    material: '砖墙',
  }
  expect(store.addNodes([wall]).success).toBe(true)
  const before = store.getState()
  const validator = createWallCurveValidator(wall.id, before, registry)
  if (validator.status !== 'ready') throw new Error(validator.reason)
  expect(validator.offsetAtDistance(-3)).toBe(2.5)
  expect(validator.offsetAtDistance(0.02)).toBe(0)
  expect(validator.validate(-2.51).status).toBe('invalid')
  expect(validator.validate(0.001).status).toBe('clear')
  const commit = operations.commitWallCurve
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  selection.level = upper
  expect(commit(before, wall.id, 0.5)).toBe(false)
  selection.level = level
  expect(commit(before, wall.id, 0)).toBe(false)
  expect(commit(before, wall.id, NaN)).toBe(false)
  expect(publish).not.toHaveBeenCalled()
  expect(commit(before, wall.id, 0.5)).toBe(true)
  const bent = store.getState()
  expect(bent.nodes[wall.id]).toEqual({ ...wall, curveOffset: 0.5 })
  expect(commit(before, wall.id, 0.75)).toBe(false)
  const reverse = createWallCurveValidator(wall.id, bent, registry)
  if (reverse.status !== 'ready') throw new Error(reverse.reason)
  expect(reverse.offsetAtDistance(0)).toBe(0.5)
  expect(reverse.offsetAtDistance(0.49)).toBe(0)
  expect(commit(bent, wall.id, reverse.offsetAtDistance(1))).toBe(true)
  const reversed = store.getState()
  expect(reversed.nodes[wall.id]).toEqual({ ...wall, curveOffset: -0.5 })
  expect(commit(reversed, wall.id, 0)).toBe(true)
  const straight = store.getState()
  expect(straight.nodes[wall.id]).toEqual({ ...wall, curveOffset: 0 })
  expect(publish).toHaveBeenCalledTimes(3)
  stop()
  expectHistoryRoundTrip(store, [before, bent, reversed, straight])
})

test('浅弧沿弦拖动的投影残差不触发拉直', /** 垂直弦的屏幕纯切向位移仍有余弦尾差 */ () => {
  const { store, registry, level, operations } = session()
  const wall = createWallNode({
    parentId: level, start: [0, 0], end: [0, 4], height: 3, curveOffset: 0.001,
  })
  expect(store.addNodes([wall]).success).toBe(true)
  const before = store.getState()
  const validator = createWallCurveValidator(wall.id, before, registry)
  if (validator.status !== 'ready') throw new Error(validator.reason)
  const offset = validator.offsetAtDistance(20 * Math.cos(Math.PI / 2) / 36)
  expect(offset).toBe(wall.curveOffset)
  expect(operations.commitWallCurve(before, wall.id, offset)).toBe(false)
  expect(store.getState()).toBe(before)
})

test('弧身碰撞和空弦拉直冲突不发布，B2 等高 L 接允许弯曲', /** 障碍在手势开始后出现时旧快照不得提交 */ () => {
  const { store, registry, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [-2, 0], end: [2, 0], height: 3 })
  const block = createBlockNode({ parentId: level, position: [0, 0, -1], size: [0.3, 1, 0.3] })
  expect(store.addNodes([wall]).success).toBe(true)
  const before = store.getState()
  const commit = operations.commitWallCurve
  expect(store.addNodes([block]).success).toBe(true)
  const blocked = store.getState()
  const validator = createWallCurveValidator(wall.id, blocked, registry)
  if (validator.status !== 'ready') throw new Error(validator.reason)
  expect(validator.validate(1)).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(commit(before, wall.id, 1)).toBe(false)
  expect(commit(blocked, wall.id, 1)).toBe(false)
  expect(store.getState()).toBe(blocked)
  expect(commit(blocked, wall.id, -1)).toBe(true)
  expect(store.updateNode(block.id, { position: [0, 0, 0] })).toBe(true)
  const arc = store.getState()
  expect(commit(arc, wall.id, 0)).toBe(false)
  expect(store.getState()).toBe(arc)
  const first = createWallNode({ parentId: level, start: [3, 0], end: [5, 0], height: 3 })
  const next = createWallNode({ parentId: level, start: [5, 0], end: [5, 2], height: 3 })
  expect(store.addNodes([first, next]).success).toBe(true)
  const joined = store.getState()
  expect(commit(joined, first.id, 1)).toBe(false)
  expect(store.getState()).toBe(joined)
  expect(commit(joined, first.id, 0.5)).toBe(true)
  const curved = store.getState()
  const plans = getFloorContext(curved, registry).footprints
  expect(plans.get(first.id)?.arcBand?.ends).toBeDefined()
  expect(curved.nodes[next.id]).toBe(joined.nodes[next.id])
  expectHistoryRoundTrip(store, [joined, curved])
})

test('B2 双端接角预览、提交和重开共用两侧接缝，空弦留空', /** 交换两臂方向与节点顺序 */ () => {
  for (const offset of [0.5, -0.5]) {
    const { level, store, registry, operations } = session()
    const main = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
    const left = createWallNode({ ...main, start: [0, 0], end: [0, 3] })
    const right = createWallNode({ ...main, start: [4, 3], end: [4, 0] })
    const back = createWallNode({ ...main, start: [0, 3], end: [4, 3] })
    expect(store.addNodes([right, back, main, left]).success).toBe(true)
    const before = store.getState()
    const edit = operations.prepareWallCurve(before, main.id)!
    const preview = edit.shape.numeric.evaluate(offset)
    expect(preview.result.status).toBe('clear')
    expect(store.getState()).toBe(before)
    expect(edit.commit(preview.candidate)).toBeNull()
    const after = store.getState()
    const reopened = openSceneFile(serializeSceneFile(after), registry).getState()
    expect(reopened).toEqual(after)
    const plans = getFloorContext(reopened, registry).footprints
    const arc = plans.get(main.id)!
    expect(arc.arcBand?.ends).toBeDefined()
    expect(after.nodes[main.id]).toEqual({ ...main, curveOffset: offset })
    for (const side of [left, right, back]) expect(after.nodes[side.id]).toBe(before.nodes[side.id])
    expect(plans.get(back.id)?.outer).toEqual(getFloorContext(before, registry).footprints.get(back.id)?.outer)
    const half = arc.outer.length / 2
    expect(plans.get(left.id)!.outer[0]).toBe(arc.outer.at(-1))
    expect(plans.get(left.id)!.outer[3]).toBe(arc.outer[0])
    expect(plans.get(right.id)!.outer[1]).toBe(arc.outer[half])
    expect(plans.get(right.id)!.outer[2]).toBe(arc.outer[half - 1])
    /** x、z 为楼层点，从墙顶上方核对拾取，同时在相同坐标尝试摆放小型 Block */
    function check(x: number, z: number, occupied: boolean) {
      expect(intersectArcBand(arc.arcBand!, 3, [x, 4, z], [0, -1, 0])).toBe(occupied ? 1 : null)
      const block = createBlockNode({ parentId: level, position: [x, 0, z], size: [0.001, 1, 0.001] })
      expect(checkFloorPlacement(block, reopened, registry).status).toBe(occupied ? 'conflict' : 'clear')
    }
    check(2, -offset, true)
    check(2, 0, false)
    if (offset > 0) {
      const levels = getSceneLevels(after, registry, level)
      for (const wall of [main, left, right, back]) {
        const inspector = inspectNode(after.nodes[wall.id]!, levels, operations)!
        expect(inspector.wallMove?.splitDisabledReason).toBeUndefined()
        const split = operations.prepareSplit(after, wall.id)!
        expect(split.evaluate([2, 0], { mode: 'off', step: 0.5 }, 2).result.status).toBe('clear')
        expect(inspector.wallMove?.curveDisabledReason).toBeUndefined()
        expect(inspector.resize).toBeDefined()
        if (wall.id === back.id) {
          expect(operations.prepareWallCurve(after, back.id)!.shape.numeric.evaluate(0.2).result.status).toBe('clear')
          expect(inspector.resize!.startEndpoint('start', inspector.resize!.end)).toBe(false)
          expect(inspector.resize!.startEndpoint('end', inspector.resize!.end)).toBe(false)
        }
      }
      const draw = createWallPolygonValidator(Object.values(after.nodes), level, {
        registry, height: 3, footprints: levels.footprints,
      })
      expect(draw([[0, 1]], [-1, 1], 'line').kind).toBe('invalid')
      expect(draw([[0, 3]], [-1, 3], 'line').kind).toBe('invalid')
      expect(draw([[2, 3]], [2, 4], 'line').kind).toBe('invalid')
      expect(draw([[2, 0]], [2, 1], 'line').kind).toBe('close')
      check(4.07, -0.063, true)
      check(-0.07, -0.063, true)
      check(4.07, -0.1, false)
      expect(intersectArcBand(arc.arcBand!, 3, [3.93, 4, 0.06], [0, -1, 0])).toBeNull()
    }
    expect(operations.commitWallCurve(before, main.id, offset)).toBe(false)
    expectHistoryRoundTrip(store, [before, after])
  }
})

test('B3-3 逐面改弯直到四弧闭环，邻墙预览、历史与重开一致', /** 第二面反向存储，第三面同时连接弧墙和直墙 */ () => {
  const { level, store, registry, operations } = session()
  const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const b = createWallNode({ ...a, start: [4, 3], end: a.end, thickness: 0.3 })
  /* 第一面弧的 ID 排在第二面之前，预览不能把当前选中墙当作墙组标识 */
  a.id = 'wall_a'
  b.id = 'wall_b'
  const c = createWallNode({ ...a, start: b.start, end: [0, 3] })
  const d = createWallNode({ ...a, start: c.end, end: a.start })
  expect(store.addNodes([c, a, d, b]).success).toBe(true)
  const steps = [store.getState()]
  for (const [wall, offset] of [[a, 0.5], [b, -0.25], [c, -0.15], [d, 0.2]] as const) {
    const before = store.getState()
    const inspector = inspectNode(before.nodes[wall.id]!, getSceneLevels(before, registry, level), operations)!
    expect(inspector.wallMove?.curveDisabledReason).toBeUndefined()
    expect(inspector.editor).toBeDefined()
    const edit = operations.prepareWallCurve(before, wall.id)!
    const preview = edit.shape.numeric.evaluate(offset)
    expect(preview.result.status).toBe('clear')
    expect(store.getState()).toBe(before)
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(edit.commit(preview.candidate)).toBeNull()
    stop()
    expect(publish).toHaveBeenCalledTimes(1)
    const after = store.getState()
    steps.push(after)
    expect(after.nodes[wall.id]).toEqual({ ...wall, curveOffset: offset })
    const plans = getFloorContext(after, registry).footprints
    expect(preview.related).toHaveLength(2)
    for (const side of preview.related!) {
      expect(after.nodes[side.node.id]).toBe(before.nodes[side.node.id])
      expect(side.footprint).toEqual(plans.get(side.node.id))
    }
    expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
  }
  expectHistoryRoundTrip(store, steps)
})

test('B3-3 双弧 L 接拦截二次穿插和接缝撞物', /** 数值输入保持原值，失败时不能新增历史 */ () => {
  for (const blocked of [true, false]) {
    const { level, store, registry, operations } = session()
    const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: blocked ? 0.5 : -1 })
    const b = createWallNode({ parentId: level, start: a.end, end: [4, 4], height: 3 })
    const block = createBlockNode({ parentId: level, position: [4.11, 0, -0.05], size: [0.002, 1, 0.002] })
    expect(store.addNodes(blocked ? [a, b, block] : [a, b]).success).toBe(true)
    const before = store.getState()
    const edit = operations.prepareWallCurve(before, b.id)!
    if (blocked) expect(checkFloorPlacement(block, before, registry, { movingNodeId: block.id }).status).toBe('clear')
    const offset = blocked ? -0.5 : -1.5
    const preview = edit.shape.numeric.evaluate(offset)
    expect(preview.result).toMatchObject({ status: 'conflict', nodeId: blocked ? block.id : a.id })
    expect(operations.commitWallCurve(before, b.id, offset)).toBe(false)
    expect(store.getState()).toBe(before)
  }
})

test('B3-3 新弧端与外墙平贴时预览和提交一起拒绝', /** 第三面墙沿候选弧末端切向续接，只有端盖接触 */ () => {
  const { level, store, registry, operations } = session()
  const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 0.5 })
  const b = createWallNode({ parentId: level, start: a.end, end: [4, 4], height: 3 })
  const start: WallNode['start'] = [4 + 1.5 / 17, 4 + 0.8 / 17]
  const c = createWallNode({
    parentId: level, start, end: [start[0] - 8 / 17, start[1] + 15 / 17], height: 3, thickness: 0.04,
  })
  expect(store.addNodes([a, b, c]).success).toBe(true)
  const before = store.getState()
  expect(checkFloorPlacement(c, before, registry, { movingNodeId: c.id }).status).toBe('clear')
  const edit = operations.prepareWallCurve(before, b.id)!
  expect(edit.shape.numeric.evaluate(0.5).result).toMatchObject({ status: 'conflict', nodeId: c.id })
  expect(operations.commitWallCurve(before, b.id, 0.5)).toBe(false)
  expect(store.getState()).toBe(before)
})

test('B4 已有弧墙连续反向改弯与拉直，保留端点、邻墙和逐步历史', /** 依次验证双弧 L 接、相对双弧与四弧闭环 */ () => {
  for (const offsets of [[0.25, 0.2], [0.25, 0, 0.2, 0], [0.25, 0.2, -0.1, 0.15]]) {
    const { level, store, registry, operations } = session()
    const points = [[0, 0], [4, 0], [4, 4], [0, 4]] as const
    const walls = offsets.map(
      /** index 沿矩形原墙序生成各边，前两面单独组成 L 接 */
      (curveOffset, index) => createWallNode({
        parentId: level, start: points[index]!, end: points[(index + 1) % 4]!, height: 3, curveOffset,
      }),
    )
    expect(store.addNodes(walls).success).toBe(true)
    const steps = [store.getState()]
    /** wall 为本次选中墙，value 直接输入，不套用指针近弦吸附 */
    function change(wall: WallNode, value: number) {
      const before = store.getState()
      const edit = operations.prepareWallCurve(before, wall.id)
      if (!edit) throw new Error('多弧组中的原弧墙应允许再次编辑')
      const preview = edit.shape.numeric.evaluate(value)
      expect(preview.result.status).toBe('clear')
      expect(preview.candidate.curveOffset).toBe(value)
      expect(store.getState()).toBe(before)
      expect(edit.commit(preview.candidate)).toBeNull()
      const after = store.getState()
      expect(after.nodes[wall.id]).toEqual({ ...wall, curveOffset: value })
      const plans = getFloorContext(after, registry).footprints
      for (const other of walls)
        if (other !== wall) expect(after.nodes[other.id]).toBe(before.nodes[other.id])
      for (const side of preview.related!) expect(side.footprint).toEqual(plans.get(side.node.id))
      expect(!!plans.get(wall.id)?.arcBand).toBe(value !== 0)
      expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
      steps.push(after)
    }
    for (const value of [0.5, -0.5, 0.001, -0.001, 0]) change(walls[0]!, value)
    for (const other of walls.slice(1)) if (other.curveOffset) change(other, 0)
    const straight = store.getState()
    const inspector = inspectNode(straight.nodes[walls[0]!.id]!, getSceneLevels(straight, registry, level), operations)!
    expect(inspector.wallMove?.splitDisabledReason).toBeUndefined()
    expect(inspector.resize).toBeDefined()
    expectHistoryRoundTrip(store, steps)
  }
})

test('B4 双弧拉直前重查空弦上的障碍和新增接点', /** 指针和精确输入都不能覆盖后来放到原弦上的构件 */ () => {
  for (const kind of ['block', 'wall']) {
    const { level, store, operations } = session()
    const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 0.5 })
    const b = createWallNode({ ...a, start: a.end, end: [4, 4], curveOffset: 0.2 })
    expect(store.addNodes([a, b]).success).toBe(true)
    const old = store.getState()
    const obstacle = kind === 'block'
      ? createBlockNode({ parentId: level, position: [2, 0, 0], size: [0.1, 1, 0.1] })
      : createWallNode({ parentId: level, start: [2, 0], end: [2, 1], height: 3 })
    expect(store.addNode(obstacle).success).toBe(true)
    const before = store.getState()
    expect(operations.commitWallCurve(old, a.id, 0)).toBe(false)
    const edit = operations.prepareWallCurve(before, a.id)!
    expect(edit.shape.numeric.evaluate(0).result.status).toBe(kind === 'block' ? 'conflict' : 'invalid')
    expect(edit.shape.evaluate([2, 0]).candidate.curveOffset).toBeGreaterThan(0)
    expect(operations.commitWallCurve(before, a.id, 0)).toBe(false)
    expect(store.getState()).toBe(before)
  }
})

test('B5 直弧、弧弧公共角一次发布两墙，斜接重开后可从邻墙拖回', /** 异厚邻墙反向存储，固定对边只更新轮廓 */ () => {
  for (const offsets of [[0.5, 0, 0, 0], [0.5, -0.2, 0, 0], [0.5, -0.2, 0.25, 0.15]]) {
    const { level, store, registry, operations } = session()
    const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: offsets[0] })
    const b = createWallNode({ ...a, start: [4, 3], end: a.end, thickness: 0.3, curveOffset: offsets[1] })
    const c = createWallNode({ ...a, start: b.start, end: [0, 3], curveOffset: offsets[2] })
    const d = createWallNode({ ...a, start: c.end, end: a.start, curveOffset: offsets[3] })
    expect(store.addNodes([c, b, d, a]).success).toBe(true)
    const before = store.getState()
    const levels = getSceneLevels(before, registry, level)
    const drag = inspectNode(before.nodes[a.id]!, levels, operations)!.resize!
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(drag.startEndpoint('end', drag.end)).toBe(true)
    drag.cancel()
    expect(operations.commitWallJointMove(before, a.id, 'end', [0.5, 0])).toBe(false)
    expect(publish).not.toHaveBeenCalled()
    expect(drag.startEndpoint('end', drag.end)).toBe(true)
    drag.setSnapping({ mode: 'grid', step: 0.5 })
    drag.endEndpoint([4.47, 0.46], false)
    stop()
    expect(publish).toHaveBeenCalledTimes(1)
    const after = store.getState()
    expect(after.nodes[a.id]).toEqual({ ...a, end: [4.5, 0.5] })
    expect(after.nodes[b.id]).toEqual({ ...b, end: [4.5, 0.5] })
    const plans = getFloorContext(after, registry).footprints
    for (const fixed of [c, d]) {
      expect(after.nodes[fixed.id]).toBe(before.nodes[fixed.id])
      expect(plans.get(fixed.id)?.outer).not.toEqual(levels.footprints.get(fixed.id)?.outer)
    }
    expect(operations.commitWallJointMove(before, a.id, 'end', a.end)).toBe(false)
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const reopened = restored.getState()
    const commands = createEditorOperations(restored, registry, /** 保持原楼层 */ () => level)
    expect(getFloorContext(reopened, registry).footprints).toEqual(plans)
    expect(commands.prepareWallCurve(reopened, a.id)!.shape.numeric.evaluate(0.3).result.status).toBe('clear')
    expect(commands.commitWallJointMove(reopened, b.id, 'end', a.end)).toBe(true)
    expect(restored.getState()).toEqual(before)
  }
})

test('B5 斜接重开后再次改弯不能穿回直邻墙', /** 公共角收口可解，但远离接缝处的弧带已经进入直墙 */ () => {
  const { level, registry, store, operations } = session()
  const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 0.5 })
  const b = createWallNode({ parentId: level, start: a.end, end: [4, 3], height: 3, thickness: 0.3 })
  expect(store.addNodes([a, b]).success).toBe(true)
  expect(operations.commitWallJointMove(store.getState(), a.id, 'end', [5.5, -3])).toBe(true)
  const restored = openSceneFile(serializeSceneFile(store.getState()), registry)
  const before = restored.getState()
  const commands = createEditorOperations(restored, registry, /** 仍在原楼层续编 */ () => level)
  const preview = commands.prepareWallCurve(before, a.id)!.shape.numeric.evaluate(-2.5)
  expect(preview.result).toMatchObject({ status: 'conflict', nodeId: b.id })
  expect(commands.commitWallCurve(before, a.id, -2.5)).toBe(false)
  expect(restored.getState()).toBe(before)
})

test('B6 斜接闭环依次调厚弧墙、直邻墙和相邻弧，整组预览与重开一致', /** 每次确认只替换选中墙，固定对边不参与写入 */ () => {
  const { level, store, registry, operations } = session()
  const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 0.5 })
  const b = createWallNode({ ...a, start: [4, 3], end: a.end, curveOffset: -0.25 })
  const c = createWallNode({ ...a, start: b.start, end: [0, 3], curveOffset: 0.15 })
  const d = createWallNode({ ...a, start: c.end, end: a.start, curveOffset: 0 })
  expect(store.addNodes([c, a, d, b]).success).toBe(true)
  expect(operations.commitWallJointMove(store.getState(), a.id, 'end', [4.5, 0.5])).toBe(true)
  const steps = [store.getState()]
  for (const [target, value] of [[a, 0.3], [d, 0.237], [b, 0.15], [c, 0.25]] as const) {
    const before = store.getState()
    const levels = getSceneLevels(before, registry, level)
    const edit = inspectNode(before.nodes[target.id]!, levels, operations)!.resize!
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    edit.startNumber()
    edit.updateNumber('10', true)
    expect(edit.phase()).toBe('invalid')
    edit.cancel()
    expect(edit.getSnapshot().node).toBe(before.nodes[target.id])
    edit.startNumber()
    edit.updateNumber(String(value))
    const preview = edit.getSnapshot()
    const neighbors = [...edit.related!.values()].map(/** side 的快照只读，不改变正式节点 */ (side) => side.getSnapshot())
    expect(publish).not.toHaveBeenCalled()
    edit.updateNumber(String(value), true)
    stop()
    expect(publish).toHaveBeenCalledTimes(1)
    const after = store.getState()
    const plans = getFloorContext(after, registry).footprints
    expect(after.nodes[target.id]).toEqual({ ...before.nodes[target.id], thickness: value })
    expect(preview).toMatchObject({ footprint: plans.get(target.id) })
    for (const side of neighbors) {
      expect(after.nodes[side.node.id]).toBe(before.nodes[side.node.id])
      expect(side.footprint ?? levels.footprints.get(side.node.id)).toEqual(plans.get(side.node.id))
    }
    expect(operations.commitWallThickness(before, target.id, 0.4)).toBe(false)
    expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
    steps.push(after)
  }
  expectHistoryRoundTrip(store, steps)
})

test('B7 弧墙推移两端等距，邻墙固定远端，重开后可再次改弯', /** 单弧矩形、多弧矩形均核对一次发布和对墙身份 */ () => {
  for (const neighborOffset of [0, -0.2]) {
    const { store, registry, level, operations } = session()
    const a = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 0.5 })
    const b = createWallNode({ ...a, start: [4, 3], end: a.end, curveOffset: neighborOffset, thickness: 0.3 })
    const c = createWallNode({ ...a, start: b.start, end: [0, 3], curveOffset: 0 })
    const d = createWallNode({ ...a, start: a.start, end: c.end, curveOffset: 0 })
    expect(store.addNodes([b, c, a, d]).success).toBe(true)
    const before = store.getState()
    const levels = getSceneLevels(before, registry, level)
    const drag = inspectNode(before.nodes[a.id]!, levels, operations)!.resize!
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    expect(drag.start('A', drag.end, 'move')).toBe(true)
    drag.cancel()
    expect(operations.commitWallCornerMove(before, a.id, 3)).toBe(false)
    expect(publish).not.toHaveBeenCalled()
    expect(drag.start('A', drag.end, 'move')).toBe(true)
    drag.end(0.5)
    stop()
    expect(publish).toHaveBeenCalledTimes(1)
    const after = store.getState()
    expect(after.nodes[a.id]).toEqual({ ...a, start: [0, 0.5], end: [4, 0.5] })
    expect(after.nodes[b.id]).toEqual({ ...b, end: [4, 0.5] })
    expect(after.nodes[d.id]).toEqual({ ...d, start: [0, 0.5] })
    expect(after.nodes[c.id]).toBe(before.nodes[c.id])
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    const back = getFloorContext(after, registry).footprints.get(c.id)
    if (neighborOffset) expect(back).not.toEqual(levels.footprints.get(c.id))
    else expect(back).toEqual(levels.footprints.get(c.id))
    expect(operations.commitWallCornerMove(before, a.id, -0.5)).toBe(false)
    expectHistoryRoundTrip(store, [before, after])
    const reopened = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(reopened, registry, /** 保留原楼层 */ () => level)
    expect(commands.commitWallCurve(reopened.getState(), a.id, -0.25)).toBe(true)
    expect(commands.commitWallCornerMove(reopened.getState(), a.id, -0.5)).toBe(true)
    expect(reopened.getState().nodes).toEqual({ ...before.nodes, [a.id]: { ...a, curveOffset: -0.25 } })
  }
})

test('B2 接角墙组的挂载限制在加载和增量提交中一致', /** 墙引用不变时新增子节点也要重新检查 */ () => {
  const { level, store, registry } = session()
  registry.register({ type: 'fixture', schema: BaseNodeSchema })
  const main = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3, curveOffset: 0.5 })
  const left = createWallNode({ parentId: level, start: [0, 0], end: [0, 3], height: 3 })
  const right = createWallNode({ ...left, start: [4, 0], end: [4, 3] })
  const back = createWallNode({ ...left, start: left.end, end: right.end })
  const walls = [main, left, right, back]
  expect(store.addNodes(walls).success).toBe(true)
  const before = store.getState()
  for (const wall of walls) {
    const child = { id: 'child', parentId: wall.id, type: 'fixture' }
    expect(store.addNode(child).success).toBe(false)
    const file = { ...before, nodes: { ...before.nodes, child } }
    expect(/** 不迁移尚无曲线定位规则的挂载 */ () => openSceneFile(JSON.stringify(file), registry)).toThrow()
    expect(store.getState()).toBe(before)
  }
})

test('B2 拒绝接角撞物、退化净空和不支持的文件接型', /** 对墙过近和非法挂接均不得发布半组 */ () => {
  const { level, store, registry, operations } = session()
  const main = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const left = createWallNode({ ...main, start: [0, 0], end: [0, 0.7] })
  const right = createWallNode({ ...main, start: [4, 0], end: [4, 0.7] })
  const back = createWallNode({ ...main, start: left.end, end: right.end })
  const block = createBlockNode({ parentId: level, position: [2, 0, -0.5], size: [0.1, 1, 0.1] })
  expect(store.addNodes([left, main, right, back, block]).success).toBe(true)
  const before = store.getState()
  for (const value of [0.5, -0.5, 2, 2.01, NaN]) {
    expect(operations.commitWallCurve(before, main.id, value)).toBe(false)
    expect(store.getState()).toBe(before)
  }
  const file = JSON.parse(serializeSceneFile(before))
  file.nodes[main.id].curveOffset = -0.5
  expect(/** 接角后不能耗尽矩形净空 */ () => openSceneFile(JSON.stringify(file), registry)).toThrow()
  file.nodes[main.id].curveOffset = 0.25
  file.nodes[left.id].height = 2
  expect(/** 异高接角 */ () => openSceneFile(JSON.stringify(file), registry)).toThrow()
  expect(operations.commitWallCurve(before, main.id, 0.25)).toBe(true)
})

test('A9-6 反向墙单切与多刀等分复用首段 ID，一次确认只发布一步历史', /** 从独立的六米墙验证有向距离和文件往返 */ () => {
  for (const count of [1, 2, 12, 32]) {
    const { store, level, operations, registry } = session()
    const wall = { ...createWallNode({ parentId: level, start: [6, 0], end: [0, 0], height: 3, thickness: 0.3 }),
      label: '原墙', finish: { material: 'oak' } }
    expect(store.addNode(wall).success).toBe(true)
    const before = store.getState()
    const edit = operations.prepareSplit(before, wall.id)!
    const publish = vi.fn()
    const stop = store.subscribe(publish)
    const mint = vi.spyOn(globalThis.crypto, 'randomUUID')
    try {
      const preview = edit.evaluate([4.12, 0.08], { mode: 'grid', step: 0.5 }, count)
      expect(preview.result.status).toBe('clear')
      expect(preview.candidate.cuts).toHaveLength(count)
      expect(mint).not.toHaveBeenCalled()
      expect(store.getState()).toBe(before)
      expect(edit.commit(preview.candidate)).toBeNull()
      expect(edit.commit(preview.candidate)).not.toBeNull()
      expect(mint).toHaveBeenCalledTimes(count)
      expect(publish).toHaveBeenCalledTimes(1)
    } finally {
      mint.mockRestore()
      stop()
    }
    const after = store.getState()
    const parts = Object.values(after.nodes).filter(/** 本次拆出的全部墙 */ (node) => node.type === wall.type)
    expect(parts).toHaveLength(count + 1)
    expect(parts[0]).toMatchObject({ id: wall.id, label: '原墙', start: [6, 0] })
    for (const [i, part] of parts.entries()) {
      expect(part).toMatchObject({ parentId: level, height: 3, thickness: 0.3, finish: wall.finish })
      if (i) {
        expect(part.start).toEqual(parts[i - 1]!.end)
        expect(part.label).toBeUndefined()
      }
      const end = wallDefinition.schema.parse(part).end
      expect(end[0]).toBeCloseTo(count === 1 && i === 0 ? 4 : 6 - 6 * (i + 1) / (count + 1))
    }
    expectHistoryRoundTrip(store, [before, after])
    expect(openSceneFile(serializeSceneFile(after), registry).getState().nodes).toEqual(after.nodes)
  }
})

test.each([1, -1, 2])('C6 弓高 %s 的弧墙按真实弧长等分，重开后从中段合并', /** offset 覆盖正反向弯曲及半圆 */ (offset) => {
  const { store, level, operations, registry } = session()
  const wall = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [4, 0], curveOffset: offset })
  expect(store.addNodes([{ ...wall, finish: 'oak' }]).success).toBe(true)
  const before = store.getState()
  const split = operations.prepareSplit(before, wall.id)!
  expect(split).toBeDefined()
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  const length = Math.abs(offset) === 2 ? 2 * Math.PI : 10 * Math.atan(0.5)
  const draft = split.evaluate([2, -offset], { mode: 'off', step: 0.5 }, 2)
  expect(draft.result.status).toBe('clear')
  expect(draft.candidate.cuts[0]).toBeCloseTo(length / 3, 10)
  expect(split.commit({ ...draft.candidate, cuts: [0.04] })).toBeTruthy()
  expect(publish).not.toHaveBeenCalled()
  expect(split.commit(draft.candidate)).toBeNull()
  const divided = store.getState()
  const ids = Object.keys(divided.nodes).filter(/** 新段按原墙方向依次生成 */ (id) => !before.nodes[id])
  expect(ids).toHaveLength(2)
  expect(divided.nodes[wall.id]).toMatchObject({ start: wall.start, finish: 'oak' })
  expect(divided.nodes[ids[1]!]).toMatchObject({ end: wall.end, finish: 'oak' })
  expect(split.commit(draft.candidate)).toBeTruthy()
  expect(publish).toHaveBeenCalledTimes(1)
  stop()
  expectHistoryRoundTrip(store, [before, divided])
  const reopened = openSceneFile(serializeSceneFile(divided), registry)
  const commands = createEditorOperations(reopened, registry, /** 重开后保持原工作层 */ () => level)
  const loaded = reopened.getState()
  const order = [ids[0]!, wall.id, ids[1]!]
  expect(commands.commitWallMerge(loaded, order)).toBeNull()
  const merged = reopened.getState()
  expect(merged.nodes[ids[0]!]).toMatchObject({ start: wall.start, end: wall.end, finish: 'oak' })
  expect(merged.nodes[ids[0]!]!.curveOffset).toBeCloseTo(offset, 10)
  expect(commands.prepareSplit(merged, ids[0]!)).toBeDefined()
  expectHistoryRoundTrip(reopened, [loaded, merged])
})

test('C6 闭环弧墙三等分后，直臂和对墙仍可调厚', /** 分别验证三面直墙，原子弧身份与弓高不变 */ () => {
  const { store, level, operations } = session()
  const corners = [[0, 0], [4, 0], [4, 4], [0, 4]] as const
  const walls = corners.map(/** start 指向下一个矩形顶点，第一条边外弯 */ (start, i) =>
    createWallNode({ parentId: level, height: 3, start, end: corners[(i + 1) % 4]!, curveOffset: i ? 0 : 0.4 }))
  expect(store.addNodes(walls).success).toBe(true)
  const split = operations.prepareSplit(store.getState(), walls[0]!.id)!
  const draft = split.evaluate([2, -0.4], { mode: 'off', step: 0.5 }, 2)
  expect(split.commit(draft.candidate)).toBeNull()
  const divided = store.getState()
  for (const wall of walls.slice(1)) {
    expect(operations.commitWallThickness(divided, wall.id, 0.3), String(wall.start)).toBe(true)
    for (const node of Object.values(divided.nodes))
      if (node.id !== wall.id) expect(store.getState().nodes[node.id]).toBe(node)
    expect(store.undo()).toBe(true)
  }
})

test('C6 子弧可以独立调厚、改弯和拉直，修改后禁止误合并', /** 选靠端部的一段，远端仍有两个接点 */ () => {
  const { store, level, operations, registry } = session()
  const wall = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [4, 0], curveOffset: 1 })
  expect(store.addNodes([wall]).success).toBe(true)
  const before = store.getState()
  const split = operations.prepareSplit(before, wall.id)!
  expect(split.commit({ ...split.node, cuts: [1, 2, 3] })).toBeNull()
  const divided = store.getState()
  const ids = Object.keys(divided.nodes).filter(/** 保留额外三段的独立身份 */ (id) => !before.nodes[id])
  for (const action of ['厚度', '弓高', '拉直']) {
    const changed = action === '厚度' ? operations.commitWallThickness(divided, wall.id, 0.3)
      : operations.commitWallCurve(divided, wall.id, action === '拉直' ? 0 : 0.08)
    expect(changed, action).toBe(true)
    const edited = store.getState()
    for (const id of ids) expect(edited.nodes[id]).toBe(divided.nodes[id])
    expect(operations.commitWallMerge(edited, [wall.id, ...ids])).toBeTruthy()
    expect(store.getState()).toBe(edited)
    expect(openSceneFile(serializeSceneFile(edited), registry).getState()).toEqual(edited)
    expect(store.undo()).toBe(true)
  }
  expect(operations.commitWallMerge(divided, [wall.id, ...ids])).toBeNull()
})

test.each([true, false])('C6 分支三角形的斜边允许垂直切缝与复原，墙身接入 %s', /** body 区分贯通墙与两个正式端点 */ (body) => {
  const { store, level, operations } = session()
  /** id 标记正式墙，start、end 为局部轴端 */
  function edge(id: string, start: WallNode['start'], end: WallNode['end']) {
    return { ...createWallNode({ parentId: level, height: 3, start, end }), id }
  }
  const sides = body ? [edge('AD', [0, 0], [4.5, 6])] : [edge('AC', [0, 0], [3, 4]), edge('CD', [3, 4], [4.5, 6])]
  expect(store.addNodes([...sides, edge('AB', [0, 0], [6, 0]), edge('CB', [3, 4], [6, 0])]).success).toBe(true)
  const before = store.getState()
  const split = operations.prepareSplit(before, 'CB')!
  expect(split.commit({ ...split.node, cuts: [2.5] })).toBeNull()
  const divided = store.getState()
  expect(divided.nodes.CB!.end).toEqual([4.5, 2])
  const other = Object.keys(divided.nodes).find(/** 原墙之外只有一个新增 ID */ (id) => !before.nodes[id])!
  expect(operations.commitWallMerge(divided, [other, 'CB'])).toBeNull()
  const merged = store.getState()
  expect(merged.nodes[other]).toEqual({ ...before.nodes.CB, id: other })
  for (const side of sides) expect(merged.nodes[side.id]).toBe(before.nodes[side.id])
  expectHistoryRoundTrip(store, [before, divided, merged])
})

test('C6 直弧相接的两臂都能切割，保留邻墙并可合并', /** 两侧分别从原墙开始，按实际命中点取中点 */ () => {
  for (const curved of [true, false]) {
    const { store, level, operations } = session()
    const arc = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [4, 0], curveOffset: 0.4 })
    const line = createWallNode({ parentId: level, height: 3, start: [4, 0], end: [4, 4] })
    expect(store.addNodes([arc, line]).success).toBe(true)
    const before = store.getState()
    const [wall, peer] = curved ? [arc, line] as const : [line, arc] as const
    const edit = operations.prepareSplit(before, wall.id)!
    expect(edit).toBeDefined()
    const draft = edit.evaluate(curved ? [2, -0.4] : [4, 2], { mode: 'off', step: 0.5 }, 1)
    expect(draft.result.status).toBe('clear')
    expect(edit.commit(draft.candidate)).toBeNull()
    const divided = store.getState()
    const id = Object.keys(divided.nodes).find(/** 按文档差集取得后半段 */ (key) => !before.nodes[key])!
    expect(divided.nodes[peer.id]).toBe(before.nodes[peer.id])
    expect(operations.commitWallMerge(divided, [wall.id, id])).toBeNull()
    expectHistoryRoundTrip(store, [before, divided, store.getState()])
  }
})

test('A9-7c 乱序合并保留首选墙，重开后仍能切割、合并和推移', /** 走实际菜单命令与正式文件入口 */ () => {
  const { store, level, operations, registry } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 3])
  const wall = Object.values(store.getState().nodes).find(
    /** 选择矩形上方整条横墙 */ (node) =>
      node.type === wallDefinition.type &&
      (node as WallNode).start[1] === 0 && (node as WallNode).end[1] === 0,
  ) as WallNode
  expect(store.updateNode(wall.id, { finish: { material: 'oak' } })).toBe(true)
  const original = store.getState()
  const split = operations.prepareSplit(original, wall.id)!
  expect(split.commit({ ...split.node, cuts: [1, 2, 4, 5] })).toBeNull()
  const divided = store.getState()
  const ids = Object.keys(divided.nodes).filter(/** 四个新增段按有向距离排列 */ (id) => !original.nodes[id])
  const keep = ids[1]!
  const order = [keep, ids[3]!, wall.id, ids[0]!, ids[2]!]
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  expect(operations.commitWallMerge(divided, order)).toBeNull()
  const merged = store.getState()
  expect(merged.nodes[keep]).toEqual({ ...original.nodes[wall.id], id: keep })
  for (const id of order.slice(1)) expect(merged.nodes[id]).toBeUndefined()
  for (const [id, node] of Object.entries(original.nodes))
    if (id !== wall.id) expect(merged.nodes[id]).toBe(node)
  expect(operations.commitWallMerge(divided, order)).not.toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  stop()
  expectHistoryRoundTrip(store, [original, divided, merged])

  const reopened = openSceneFile(serializeSceneFile(store.getState()), registry)
  const commands = createEditorOperations(reopened, registry, /** 继续编辑原工作层 */ () => level)
  const loaded = reopened.getState()
  expect(loaded).toEqual(merged)
  expect(reopened.getHistoryState().canUndo).toBe(false)
  const again = commands.prepareSplit(loaded, keep)!
  expect(again.commit({ ...again.node, cuts: [3] })).toBeNull()
  const two = reopened.getState()
  const other = Object.keys(two.nodes).find(/** 定位新切出的墙段 */ (id) => !loaded.nodes[id])!
  expect(commands.commitWallMerge(two, [keep, other])).toBeNull()
  const restored = reopened.getState()
  expect(restored).toEqual(loaded)
  expect(commands.commitWallCornerMove(restored, keep, 0.5)).toBe(true)
  expectHistoryRoundTrip(reopened, [loaded, two, restored, reopened.getState()])
})

test('A9-7c 过期快照、切层和受保护墙段拒绝整组提交', /** 无效操作不改变文档、历史或重做分支 */ () => {
  const { store, operations, level, upper, selection } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [6, 0], height: 3 })
  expect(store.addNode(wall).success).toBe(true)
  const split = operations.prepareSplit(store.getState(), wall.id)!
  expect(split.commit({ ...split.node, cuts: [2, 4] })).toBeNull()
  const before = store.getState()
  const ids = Object.keys(before.nodes).filter(/** 取同一次拆分的正式墙 ID */ (id) =>
    before.nodes[id]?.type === wall.type,
  )
  expect(store.updateNode(ids[2]!, { label: '保留' })).toBe(true)
  const protectedScene = store.getState()
  const history = store.getHistoryState()
  expect(operations.commitWallMerge(before, ids)).not.toBeNull()
  expect(operations.commitWallMerge(protectedScene, ids)).toContain('独立属性')
  expect(store.getState()).toBe(protectedScene)
  expect(store.getHistoryState()).toEqual(history)
  expect(store.undo()).toBe(true)
  selection.level = upper
  expect(operations.commitWallMerge(before, ids)).not.toBeNull()
  selection.level = level
  expect(operations.commitWallMerge(before, [ids[0]!, ids[2]!])).not.toBeNull()
  expect(store.getState()).toBe(before)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(protectedScene)
})

test('A9-6a 双矩形任一边单切后，其余六面墙仍可推移', /** 横墙、竖墙和共墙使用同一组原始 ID */ () => {
  const { store, level, operations, registry } = session()
  addLegacyRectangle(store, level, [0, -3], [6, 0])
  expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [6, 3])).toBeNull()
  const original = store.getState()
  const walls = getSceneLevels(original, registry, level).levelNodes.filter(
    /** 本层七面正式墙 */ (node) => node.type === wallDefinition.type,
  ) as WallNode[]
  expect(walls).toHaveLength(7)
  for (const target of walls) {
    const split = operations.prepareSplit(original, target.id)!
    const middle = Math.hypot(target.end[0] - target.start[0], target.end[1] - target.start[1]) / 2
    expect(split.commit({ ...split.node, cuts: [middle] })).toBeNull()
    const before = store.getState()
    for (const wall of walls) {
      if (wall === target) continue
      for (const d of [-0.25, 0.25]) {
        expect(operations.commitWallCornerMove(before, wall.id, d), `${target.start}→${target.end} 切后推 ${wall.start}→${wall.end}`).toBe(true)
        expect(operations.commitWallCornerMove(store.getState(), wall.id, -d)).toBe(true)
        expect(store.getState().nodes).toEqual(before.nodes)
        store.undo()
        store.undo()
      }
    }
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(original)
  }
})

test('A9-6a、A9-6b、A9-6c 底边等分后逐墙推移，切点与历史身份不变', /** 从截图对应双矩形切割并重开，逐墙独立验收 */ () => {
  for (const count of [1, 10]) {
    const { store, registry, level, operations } = session()
    addLegacyRectangle(store, level, [0, -3], [5.5, 0])
    expect(operations.commitTwoPointDrawing(rectangleTool, level, [0, 0], [5.5, 2])).toBeNull()
    const initial = store.getState()
    const walls = getSceneLevels(initial, registry, level).levelNodes.filter(
      /** 仅检查本层正式墙 */ (node) => node.type === wallDefinition.type,
    ) as WallNode[]
    const bottom = walls.find(/** 底边与共墙平行 */ (wall) => wall.start[1] === 2 && wall.end[1] === 2)!
    const split = operations.prepareSplit(initial, bottom.id)!
    expect(split.commit(split.evaluate([2.75, 2], { mode: 'off', step: 0.5 }, count).candidate)).toBeNull()
    const reopened = openSceneFile(serializeSceneFile(store.getState()), registry)
    const commands = createEditorOperations(reopened, registry, /** 按原工作层提交 */ () => level)
    const before = reopened.getState()
    const pieces = Object.values(before.nodes).filter(
      /** 原底边和新段都保留各自的 ID */ (node) => node.id === bottom.id || !initial.nodes[node.id],
    ) as WallNode[]
    expect(pieces).toHaveLength(count + 1)
    for (const wall of walls) {
      if (wall === bottom) continue
      for (const d of [-0.25, 0.25]) {
        expect(commands.commitWallCornerMove(before, wall.id, d), JSON.stringify(wall)).toBe(true)
        const after = reopened.getState()
        for (const piece of pieces) {
          const next = after.nodes[piece.id] as WallNode
          for (const key of ['start', 'end'] as const) {
            const x = piece[key][0]
            if (x > 0 && x < 5.5) expect(next[key]).toEqual(piece[key])
          }
        }
        expect(commands.commitWallCornerMove(after, wall.id, -d)).toBe(true)
        expect(reopened.getState().nodes).toEqual(before.nodes)
        expect(reopened.undo()).toBe(true)
        expect(reopened.undo()).toBe(true)
        expect(reopened.getState()).toBe(before)
        expect(reopened.redo()).toBe(true)
        expect(reopened.getState()).toBe(after)
        reopened.undo()
      }
    }
    /* A9-6c 每个中段从同一份重开快照双向推，只有主墙写回，两个原切点保持不变 */
    for (const part of pieces.slice(1, -1)) {
      for (const d of [-0.5, 0.5]) {
        const notify = vi.fn()
        const stop = reopened.subscribe(notify)
        expect(commands.commitWallCornerMove(before, part.id, d)).toBe(true)
        stop()
        expect(notify).toHaveBeenCalledTimes(1)
        const after = reopened.getState()
        const added = Object.values(after.nodes).filter(/** 只查新增连接墙 */ (node) => !before.nodes[node.id])
        expect(added).toHaveLength(2)
        const start = [part.start[0], 2 - d]
        const end = [part.end[0], 2 - d]
        expect(after.nodes[part.id]).toEqual({ ...part, start, end })
        expect(added).toEqual(expect.arrayContaining([
          expect.objectContaining({ start: part.start, end: start }),
          expect.objectContaining({ start: end, end: part.end }),
        ]))
        for (const node of Object.values(before.nodes))
          if (node.id !== part.id) expect(after.nodes[node.id]).toBe(node)
        expect(openSceneFile(serializeSceneFile(after), registry).getState().nodes).toEqual(after.nodes)
        expect(reopened.undo()).toBe(true)
        expect(reopened.getState()).toBe(before)
        expect(reopened.redo()).toBe(true)
        expect(reopened.getState()).toBe(after)
        reopened.undo()
      }
    }
    for (const part of [pieces[0]!, pieces.at(-1)!]) {
      const first = part === pieces[0]
      const cut = first ? part.end : part.start
      const corner = first ? part.start : part.end
      const side = walls.find(/** 只伸缩与选中段共用外角的竖墙 */ (wall) =>
        wall.start[0] === corner[0] && wall.end[0] === corner[0] && Math.max(wall.start[1], wall.end[1]) === 2,
      )!
      for (const d of [-0.5, 0.5]) {
        const notify = vi.fn()
        const stop = reopened.subscribe(notify)
        expect(commands.commitWallCornerMove(before, part.id, d)).toBe(true)
        stop()
        expect(notify).toHaveBeenCalledTimes(1)
        const after = reopened.getState()
        const added = Object.values(after.nodes).filter(/** 每次只补一段 */ (node) => !before.nodes[node.id])
        expect(added).toHaveLength(1)
        const bridge = wallDefinition.schema.parse(added[0])
        expect([bridge.start, bridge.end]).toEqual(expect.arrayContaining([cut, [cut[0], 2 - d]]))
        expect(after.nodes[part.id]).toEqual({ ...part, start: [part.start[0], 2 - d], end: [part.end[0], 2 - d] })
        expect(after.nodes[side.id]).toEqual({ ...side, [first ? 'end' : 'start']: [corner[0], 2 - d] })
        for (const node of Object.values(before.nodes)) {
          if (node.id !== part.id && node.id !== side.id) expect(after.nodes[node.id]).toBe(node)
        }
        expect(openSceneFile(serializeSceneFile(after), registry).getState().nodes).toEqual(after.nodes)
        expect(reopened.undo()).toBe(true)
        expect(reopened.getState()).toBe(before)
        expect(reopened.redo()).toBe(true)
        expect(reopened.getState()).toBe(after)
        reopened.undo()
      }
    }
    const left = walls.find(/** 取下方左侧直墙，从下向上存储 */ (wall) =>
      wall.start[0] === 0 && wall.start[1] === 2 && wall.end[0] === 0,
    )!
    expect(commands.commitWallCornerMove(before, left.id, 5.5 / (count + 1))).toBe(false)
    expect(reopened.getState()).toBe(before)
  }
})

test('A9-6d 首尾与中段重开后同侧伸缩、回齐、跨点和反向恢复', /** 两个方向都从切成三段的矩形独立生成错台 */ () => {
  const { store, registry, level, operations } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 3])
  const initial = store.getState()
  const wall = Object.values(initial.nodes).find(/** 第一面墙沿 X 正向 */ (node) => node.type === wallDefinition.type)!
  const split = operations.prepareSplit(initial, wall.id)!
  expect(split.commit({ ...split.node, cuts: [2, 4] })).toBeNull()
  const flat = store.getState()
  for (const part of Object.values(flat.nodes).filter(/** 三个原段 */ (node) => node === flat.nodes[wall.id] || !initial.nodes[node.id])) {
    for (const d of [-0.5, 0.5]) {
      expect(operations.commitWallCornerMove(flat, part.id, d)).toBe(true)
      const restored = openSceneFile(serializeSceneFile(store.getState()), registry)
      const commands = createEditorOperations(restored, registry, /** 原工作层 */ () => level)
      const before = restored.getState()
      const old = Object.keys(before.nodes).filter(/** 只取补墙 */ (id) => !flat.nodes[id])
      for (const target of [d / 2, 0, -d]) {
        const publish = vi.fn()
        const stop = restored.subscribe(publish)
        expect(commands.commitWallCornerMove(before, part.id, target - d)).toBe(true)
        stop()
        expect(publish).toHaveBeenCalledTimes(1)
        const after = restored.getState()
        if (!target) expect(after.nodes).toEqual(flat.nodes)
        else {
          expect(Object.keys(after.nodes)).toHaveLength(Object.keys(before.nodes).length)
          for (const id of old) expect(!!after.nodes[id]).toBe(target === d / 2)
          expect(wallDefinition.schema.parse(after.nodes[part.id]).start[1]).toBe(target)
          expect(commands.commitWallCornerMove(after, part.id, -target)).toBe(true)
          expect(restored.getState().nodes).toEqual(flat.nodes)
          restored.undo()
        }
        expect(restored.undo()).toBe(true)
        expect(restored.getState()).toBe(before)
        expect(restored.redo()).toBe(true)
        expect(restored.getState()).toBe(after)
        restored.undo()
      }
      expect(restored.updateNode(old.at(-1)!, { finish: 'oak' })).toBe(true)
      const protectedState = restored.getState()
      for (const distance of [-d, -2 * d])
        expect(commands.commitWallCornerMove(protectedState, part.id, distance)).toBe(false)
      expect(restored.getState()).toBe(protectedState)
      store.undo()
    }
  }
})

test('A9-6 切点重复、过短、越界或截短接角时零写入', /** 同一矩形边允许中部等分 */ () => {
  const { store, level, operations } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 3])
  const before = store.getState()
  const wall = Object.values(before.nodes).find(/** 取第一面墙 */ (node) => node.type === wallDefinition.type)!
  const edit = operations.prepareSplit(before, wall.id)!
  for (const cuts of [[], [0], [0.049], [0.1], [1, 1], [2, 1], [5.99], [NaN], [7]]) {
    expect(edit.commit({ ...edit.node, cuts })).not.toBeNull()
    expect(store.getState()).toBe(before)
  }
  const middle = edit.evaluate([3.04, 0], { mode: 'lines', step: 0.5 }, 1)
  expect(middle.candidate.cuts).toEqual([3])
  expect(edit.commit(middle.candidate)).toBeNull()
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(before)
})

test.each([
  [6, 0, 7, 0, 0.05, false],
  [3, 3, 3, 4, 0.1, false],
  [3, 3, 3, 4, 1, true],
])('A9-6 C6 三角形在 (%s, %s) 接续墙时禁止切缝偏离预览', /** 续墙可位于目标端或对角，distance 指定切点，clear 表示净长足够 */ (x, z, u, v, distance, clear) => {
  const { store, level, operations } = session()
  const walls = [[0, 0, 6, 0], [0, 0, 3, 3], [3, 3, 6, 0], [x, z, u, v]] as const
  const nodes = walls.map(/** 每条边使用同高直墙 */ ([x, z, u, v]) =>
    createWallNode({ parentId: level, start: [x, z], end: [u, v], height: 3 }),
  )
  expect(store.addNodes(nodes).success).toBe(true)
  const before = store.getState()
  const edit = operations.prepareSplit(before, nodes[0]!.id)!
  expect(edit.commit({ ...edit.node, cuts: [distance] }) === null).toBe(clear)
  if (clear) expect(store.getState().nodes[nodes[0]!.id]!.end).toEqual([distance, 0])
  else expect(store.getState()).toBe(before)
})

test('B2 弧度菜单越界停在可提交边界，回移、再次改弯和拉直保持原身份', /** 矩形深度 0.7 m，内弯净空在 0.5 m 耗尽 */ () => {
  const { store, level, operations } = session()
  addLegacyRectangle(store, level, [0, 0], [4, 0.7])
  const before = store.getState()
  const wall = Object.values(before.nodes).find(/** 首段沿 X 轴正向 */ (node) => node.type === wallDefinition.type)!
  const edit = operations.prepareWallCurve(before, wall.id)!
  expect(edit.shape.evaluate([2, 0.3]).candidate.curveOffset).toBe(-0.3)
  const limit = edit.shape.evaluate([2, 1])
  expect(limit.result.status).toBe('clear')
  expect(limit.candidate.curveOffset).toBeGreaterThan(-0.5)
  expect(limit.candidate.curveOffset).toBeLessThan(-0.4999)
  expect(edit.shape.evaluate([3, 4]).candidate.curveOffset).toBe(limit.candidate.curveOffset)
  expect(edit.shape.evaluate([2, 0.25]).candidate.curveOffset).toBe(-0.25)
  expect(edit.shape.numeric.evaluate(-1).result.status).toBe('invalid')
  expect(store.getState()).toBe(before)
  expect(edit.commit(limit.candidate)).toBeNull()
  const bent = store.getState()
  expect(bent.nodes[wall.id]!.curveOffset).toBe(limit.candidate.curveOffset)
  const again = operations.prepareWallCurve(bent, wall.id)!
  expect(again.commit(again.shape.evaluate([2, -0.25]).candidate)).toBeNull()
  const reversed = store.getState()
  expect(reversed.nodes[wall.id]!.curveOffset).toBe(0.25)
  const straighten = operations.prepareWallCurve(reversed, wall.id)!
  expect(straighten.commit(straighten.shape.evaluate([2, 0]).candidate)).toBeNull()
  expect(store.getState().nodes[wall.id]!.curveOffset).toBe(0)
  expectHistoryRoundTrip(store, [before, bent, reversed, store.getState()])
})

test('弧度菜单按真实弦投影，碰撞限位、反向和再次拉直保留身份', /** 两个视口传入相同的楼层坐标 */ () => {
  const { store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  const block = createBlockNode({ parentId: level, position: [2, 0, -1], size: [0.3, 1, 0.3] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const before = store.getState()
  const edit = operations.prepareWallCurve(before, wall.id)!
  const stopped = edit.shape.evaluate([3, -1])
  expect(stopped.result.status).toBe('clear')
  expect(stopped.candidate.curveOffset).toBeCloseTo(0.75, 4)
  const jump = operations.prepareWallCurve(before, wall.id)!
  expect(jump.shape.evaluate([2, -1.5]).candidate.curveOffset).toBeCloseTo(0.75, 4)
  expect(jump.shape.evaluate([2, -0.5]).candidate.curveOffset).toBe(0.5)
  expect(jump.shape.evaluate([2, -1.5]).candidate.curveOffset).toBeCloseTo(0.75, 4)
  expect(edit.shape.numeric.evaluate(1).result.status).toBe('conflict')
  const preview = edit.shape.evaluate([0, 0.5])
  expect(preview.candidate.curveOffset).toBe(-0.5)
  expect(store.getState()).toBe(before)
  expect(edit.commit(preview.candidate)).toBeNull()
  const bent = store.getState()
  expect(bent.nodes[wall.id]).toEqual({ ...wall, curveOffset: -0.5 })
  expect(edit.commit(preview.candidate)).not.toBeNull()
  const straighten = operations.prepareWallCurve(bent, wall.id)!
  expect(straighten.commit(straighten.shape.evaluate([2, 0]).candidate)).toBeNull()
  const after = store.getState()
  expect(after.nodes[wall.id]).toEqual({ ...wall, curveOffset: 0 })
  expectHistoryRoundTrip(store, [before, bent, after])
})

test('菜单快速跨越长薄墙的弓高范围时不能跳过近处障碍', /** 20 m 弦长的半圆范围远大于障碍宽度 */ () => {
  const { store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [20, 0], height: 3, thickness: 0.1 })
  const block = createBlockNode({ parentId: level, position: [10, 0, -1.1], size: [0.1, 1, 0.1] })
  expect(store.addNodes([wall, block]).success).toBe(true)
  const edit = operations.prepareWallCurve(store.getState(), wall.id)!
  const preview = edit.shape.evaluate([10, -10])
  expect(preview.candidate.curveOffset).toBeCloseTo(1, 4)
  const click = edit.shape.evaluate([10, -10])
  expect(click.candidate.curveOffset).toBe(preview.candidate.curveOffset)
  expect(edit.commit(click.candidate)).toBeNull()
})

test('精确弓高绕过回直吸附，文件重开后拉直仍检查空弦占用', /** 数值编辑与取点共用提交和历史 */ () => {
  const { registry, store, level, operations } = session()
  const wall = createWallNode({ parentId: level, start: [0, 0], end: [4, 0], height: 3 })
  expect(store.addNodes([wall]).success).toBe(true)
  const steps = [store.getState()]
  for (const value of [0.001, -0.5]) {
    const edit = operations.prepareWallCurve(store.getState(), wall.id)!
    expect(edit.shape.numeric.evaluate(2.01).result.status).toBe('invalid')
    const preview = edit.shape.numeric.evaluate(value)
    expect(preview.candidate.curveOffset).toBe(value)
    expect(edit.commit(preview.candidate)).toBeNull()
    steps.push(store.getState())
  }
  expectHistoryRoundTrip(store, steps)
  const reopened = openSceneFile(serializeSceneFile(store.getState()), registry)
  const commands = createEditorOperations(reopened, registry, /** 保持原楼层 */ () => level)
  const block = createBlockNode({ parentId: level, position: [2, 0, 0], size: [0.2, 1, 0.2] })
  expect(reopened.addNodes([block]).success).toBe(true)
  const before = reopened.getState()
  const edit = commands.prepareWallCurve(before, wall.id)!
  expect(edit.shape.numeric.initial).toBe(-0.5)
  const blocked = edit.shape.numeric.evaluate(0)
  expect(blocked.result.status).toBe('conflict')
  expect(edit.commit(blocked.candidate)).not.toBeNull()
  expect(reopened.getState()).toBe(before)
  expect(edit.commit(edit.shape.numeric.evaluate(-0.75).candidate)).toBeNull()
  expect(reopened.getState().nodes[wall.id]).toEqual({ ...wall, curveOffset: -0.75 })
})

test('独立弧墙保留两种平移、调厚和端点编辑，移动锚点取弧中点', /** 弓高和原节点扩展字段始终保留 */ () => {
  const { store, registry, level, operations } = session()
  const arc = {
    ...createWallNode({ parentId: level, start: [-2, 0], end: [2, 0], height: 3, curveOffset: 1 }),
    label: '弧墙',
  }
  expect(store.addNodes([arc]).success).toBe(true)
  const before = store.getState()
  const move = operations.prepareWallMove(before, arc.id)!
  expect(move.node.position).toEqual([0, 0, -1])
  const preview = move.evaluateMove([1, -1])
  expect(preview.result.status).toBe('clear')
  expect(move.commit(preview.candidate)).toBeNull()
  const moved = store.getState()
  expect(moved.nodes[arc.id]).toEqual({ ...arc, start: [-1, 0], end: [3, 0] })
  expect(operations.commitWallMove(moved, arc.id, 1)).toBe(true)
  const pushed = store.getState()
  expect(pushed.nodes[arc.id]).toEqual({ ...arc, start: [-1, 1], end: [3, 1] })
  expect(operations.commitWallThickness(pushed, arc.id, 'A', [0, 0.1])).toBe(true)
  const thick = store.getState()
  expect(operations.commitWallEndpoint(thick, arc.id, 'end', [0, 1])).toBe(false)
  expect(store.getState()).toBe(thick)
  expect(operations.commitWallEndpoint(thick, arc.id, 'end', [4, 1])).toBe(true)
  const after = store.getState()
  expect(after.nodes[arc.id]).toEqual({ ...arc, start: [-1, 1], end: [4, 1], thickness: 0.4 })
  expect(openSceneFile(serializeSceneFile(after), registry).getState()).toEqual(after)
  expectHistoryRoundTrip(store, [before, moved, pushed, thick, after])
})

test('混合墙网只拆直墙，接入弧墙不发布，穿过空弦保留原弧', /** 使用正式节点派生半圆 */ () => {
  const { store, level, operations, registry } = session()
  const arc = createWallNode({ parentId: level, height: 3, start: [-2, 0], end: [2, 0], curveOffset: 2 })
  const line = createWallNode({ parentId: level, height: 3, start: [0, 2], end: [0, 1] })
  const host = createWallNode({ parentId: level, height: 3, start: [-1, -0.5], end: [1, -0.5] })
  const near = createWallNode({ parentId: level, height: 3, start: [2.25, 1], end: [2.25, 0] })
  const low = createWallNode({ parentId: level, height: 0.5e-6, start: [-3, 1], end: [-3, 0] })
  expect(store.addNodes([arc, line, host, near, low]).success).toBe(true)
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const curve = levels.footprints.get(arc.id)
  expect(curve?.arcBand).toBeDefined()
  const inspection = inspectNode(before.nodes[arc.id]!, levels, operations)
  expect(inspection?.title).toBe('Wall 1')
  expect(inspection?.wallMove?.disabledReason).toBeUndefined()
  expect(operations.prepareWallMove(before, arc.id)).toBeDefined()
  expect(operations.commitWallEndpoint(before, arc.id, 'end', [1, -0.5], true)).toBe(false)
  expect(operations.commitWallEndpoint(before, line.id, 'end', [0, -2], true)).toBe(false)
  expect(operations.commitWallMove(before, near.id, [2.05, 0.5])).toBe(false)
  expect(operations.commitWallMove(before, low.id, [0, -2])).toBe(false)
  expect(operations.commitWallThickness(before, near.id, 'A', [0.1, 0])).toBe(false)
  expect(operations.commitTwoPointDrawing(wallTool, level, [0, -1], [0, -3])).toContain('弧墙')
  expect(store.getState()).toBe(before)
  expect(operations.commitWallEndpoint(before, line.id, 'end', [0, -0.5], true)).toBe(true)
  const after = store.getState()
  expect(Object.keys(after.nodes)).toHaveLength(Object.keys(before.nodes).length + 1)
  expect(after.nodes[arc.id]).toBe(before.nodes[arc.id])
  expect(after.nodes[host.id]).toMatchObject({ end: [0, -0.5] })
  expect(after.nodes[line.id]).toMatchObject({ end: [0, -0.5] })
  const plans = getFloorContext(after, registry).footprints
  expect(plans.get(arc.id)).toBe(curve)
  expect(plans.get(line.id)).toEqual(expect.objectContaining({ joinedWallIds: expect.any(Set) }))
  expectHistoryRoundTrip(store, [before, after])
})

test('端点接入墙身一次发布，旧墙尺寸、固定端身份和分段经历史与 JSON 往返不变', /** 使用非网格端点和不同厚度 */ () => {
  const { level, store, registry, operations, selection, upper } = session()
  const wall = {
    ...createWallNode({
      parentId: level,
      start: [0, 0],
      end: [4.13, 0],
      height: 2.7,
      thickness: 0.36,
    }),
    finish: 'oak',
  }
  const host = createWallNode({
    parentId: level,
    start: [6, -2],
    end: [6, 2],
    height: 2.7,
    thickness: 0.15,
  })
  expect(store.addNodes([wall, host]).success).toBe(true)
  const snapshot = store.getState()
  const drag = inspectNode(
    snapshot.nodes[wall.id]!,
    getSceneLevels(snapshot, registry, level),
    operations,
  )!.resize!
  const publish = vi.fn()
  const stop = store.subscribe(publish)
  drag.startEndpoint('end', drag.end)
  drag.endEndpoint(wall.end, false)
  expect(operations.commitWallEndpoint(snapshot, wall.id, 'end', wall.start)).toBe(false)
  expect(operations.commitWallEndpoint(snapshot, wall.id, 'end', [6, 1.995], true)).toBe(false)
  selection.level = upper
  expect(operations.commitWallEndpoint(snapshot, wall.id, 'end', host.start, true)).toBe(false)
  selection.level = level
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitWallEndpoint(snapshot, wall.id, 'end', [6, 0], true)).toBe(true)
  expect(operations.commitWallEndpoint(snapshot, wall.id, 'end', [5, 0])).toBe(false)
  expect(publish).toHaveBeenCalledTimes(1)
  const saved = store.getState()
  expect(saved.nodes[wall.id]).toEqual({ ...wall, end: [6, 0] })
  expect(saved.nodes[host.id]).toEqual({ ...host, end: [6, 0] })
  const additions = Object.values(saved.nodes).filter(
    /** 仅取拆分产生的新段 */ (node) => !snapshot.nodes[node.id],
  )
  expect(additions).toMatchObject([{ start: [6, 0], end: [6, 2], height: 2.7, thickness: 0.15 }])
  expect(openSceneFile(serializeSceneFile(saved), registry).getState().nodes).toEqual(saved.nodes)
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(snapshot)
  expect(store.redo()).toBe(true)
  expect(store.getState()).toBe(saved)
  stop()
})

test('拖起点跨墙接入时原 ID 跟随固定端，整组按原厚度复核和撤销', /** 中途墙与目标墙都要分段 */ () => {
  const { level, store, operations } = session()
  const wall = createWallNode({
    parentId: level,
    start: [4, 0],
    end: [5, 0],
    height: 3,
    thickness: 0.4,
  })
  const middle = createWallNode({ parentId: level, start: [3, -2], end: [3, 2], height: 3 })
  const host = createWallNode({ parentId: level, start: [0, -2], end: [0, 2], height: 3 })
  expect(store.addNodes([wall, middle, host]).success).toBe(true)
  const snapshot = store.getState()
  const obstacle = createBlockNode({ parentId: level, position: [1.5, 0, 0.65] })
  expect(store.addNode(obstacle).success).toBe(true)
  const blocked = store.getState()
  expect(operations.commitWallEndpoint(blocked, wall.id, 'start', [0, 0], true)).toBe(false)
  expect(store.getState()).toBe(blocked)
  expect(store.undo()).toBe(true)
  expect(operations.commitWallEndpoint(snapshot, wall.id, 'start', [0, 0], true)).toBe(true)
  const saved = store.getState()
  expect(saved.nodes[wall.id]).toEqual({ ...wall, start: [3, 0] })
  expect(saved.nodes[middle.id]).toEqual({ ...middle, end: [3, 0] })
  expect(saved.nodes[host.id]).toEqual({ ...host, end: [0, 0] })
  const additions = Object.values(saved.nodes).filter(
    /** 只取新增的三段 */ (node) => !snapshot.nodes[node.id],
  )
  expect(additions).toHaveLength(3)
  expect(additions).toContainEqual(
    expect.objectContaining({ start: [0, 0], end: [3, 0], thickness: 0.4 }),
  )
  expect(store.undo()).toBe(true)
  expect(store.getState()).toBe(snapshot)
})

test('墙厚两侧共用同帧最终候选，取消无写入，松手只提交一次并支持历史和文件往返', /** 使用正式快照和宿主显示注册 */ () => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'requestAnimationFrame',
    /** callback 由测试时钟驱动 */ (callback: () => void) => setTimeout(callback, 16),
  )
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    const { level, store, registry, operations } = session()
    const wall = createWallNode({ parentId: level, start: [0, 0], end: [3, 4], height: 2.7 })
    const neighbor = createWallNode({
      parentId: level,
      start: [0.2, -0.15],
      end: [3.2, 3.85],
      height: 3,
    })
    expect(store.addNodes([wall, neighbor]).success).toBe(true)
    const snapshot = store.getState()
    const source = snapshot.nodes[wall.id]!
    const resize = inspectNode(source, getSceneLevels(snapshot, registry, level), operations)!
      .resize!
    const history = store.getHistoryState()
    const published = vi.fn()
    const stop = store.subscribe(published)
    expect(resize.start('B', resize.end)).toBe(true)
    expect(resize.start('A', vi.fn())).toBe(false)
    const plan = vi.fn(resize.getSnapshot)
    const scene = vi.fn(resize.getSnapshot)
    const offPlan = resize.subscribe(plan)
    const offScene = resize.subscribe(scene)
    const measure = vi.fn(/** i 为本帧输入序号 */ (i: number) => -i / 100)
    for (let i = 1; i <= 6; i++) resize.move(/** 延迟投影 */ () => measure(i))
    expect(resize.getSnapshot().node).toBe(source)
    vi.advanceTimersByTime(16)
    expect(measure).toHaveBeenCalledExactlyOnceWith(6)
    expect(plan).toHaveBeenCalledTimes(1)
    expect(scene).toHaveBeenCalledTimes(1)
    expect(plan.mock.results[0]!.value).toBe(scene.mock.results[0]!.value)
    expect(resize.getSnapshot()).toMatchObject({
      face: 'B',
      reason: expect.stringContaining('与同层构件重叠'),
      conflictId: neighbor.id,
      node: { id: wall.id, thickness: expect.closeTo(0.30, 4) },
    })
    resize.move(/** 回到贴面位置 */ () => -0.05)
    vi.advanceTimersByTime(16)
    expect(resize.phase()).toBe('dragging')
    expect(resize.blocker()).toBeUndefined()
    expect(resize.getSnapshot().node.thickness).toBeCloseTo(0.3)
    resize.move(/** 视角不可解 */ () => null)
    vi.advanceTimersByTime(16)
    expect(resize.phase()).toBe('invalid')
    expect(resize.getSnapshot().node).toBe(source)
    resize.move(/** 取消时尚未消费的测量 */ () => -0.4)
    resize.cancel()
    vi.advanceTimersByTime(16)
    expect(resize.getSnapshot().node).toBe(source)
    expect(resize.phase()).toBe('idle')
    expect(store.getState()).toBe(snapshot)
    expect(store.getHistoryState()).toBe(history)
    expect(published).not.toHaveBeenCalled()
    offScene()
    offPlan()
    resize.end(-0.05)
    for (const distance of [0, -0.06, 0.2, null]) {
      resize.start('B', resize.end)
      resize.end(distance)
    }
    expect(published).not.toHaveBeenCalled()
    expect(store.getHistoryState()).toBe(history)
    resize.start('B', resize.end)
    resize.move(/** 待绘制帧与最终释放点不同 */ () => -0.06)
    resize.end(-0.05)
    vi.advanceTimersByTime(16)
    expect(published).toHaveBeenCalledTimes(1)
    const saved = store.getState()
    expect(saved.nodes[wall.id]).toEqual({ ...source, thickness: expect.closeTo(0.3, 10) })
    resize.start('A', resize.end)
    resize.end(0.01)
    expect(published).toHaveBeenCalledTimes(1)
    expect(store.undo()).toBe(true)
    expect(store.getState()).toBe(snapshot)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(saved)
    const reopened = openSceneFile(serializeSceneFile(saved), registry)
    expect(reopened.getState().nodes[wall.id]).toEqual(saved.nodes[wall.id])
    stop()
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

/** 模拟同一帧的连续测量。两个视口和提示都只读取最后一次测量，取消和卸载不会刷新旧手势 */
test('网格预览合并同帧的侧向位移，切换手势和取消订阅时丢弃待绘制测量', () => {
  vi.useFakeTimers()
  /** Node 测试环境没有动画帧，使用可控时钟在 16 ms 后调用一次回调 */
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    const drag = { pointerId: 1, constraint: 'x' as const, cancel: vi.fn() }
    let current: MeshState | null = {
      nodeId: 'block',
      mode: 'face',
      tool: 'transform',
      selected: 'side-1',
      hover: null,
      snapping: { mode: 'off', step: 0.5 },
      drag,
    }
    type Listener = (next: MeshState | null, previous: MeshState | null) => void
    const listeners = new Set<Listener>()
    const input = {
      /** 读取同步写入工具会话的最新位移 */
      getState: () => current,
      /** notify 模拟外部 Store 发布 */
      subscribe(notify: Listener) {
        listeners.add(notify)
        /** 卸载后不再接收测量 */
        return () => listeners.delete(notify)
      },
    }
    const display = vi.fn(/** state 是当前帧实际展示的测量 */ (state: MeshState) => state)
    const preview = createMeshPreviewSource(input, display)!
    const read = vi.fn(/** 多个订阅者共享候选 */ () => preview.getSnapshot())
    const stopPlan = preview.subscribe(read)
    const stopScene = preview.subscribe(read)
    display.mockClear()
    /** dx 是同一次手势中相对起点的累计位移 */
    function move(dx: number) {
      const previous = current
      current = { ...current!, delta: { local: [dx, 0, 0], distance: dx } }
      for (const notify of listeners) notify(current, previous)
    }
    for (let i = 1; i <= 16; i++) move(i)
    expect(preview.getSnapshot().delta).toBeUndefined()
    expect(display).not.toHaveBeenCalled()
    vi.advanceTimersByTime(16)
    expect(display).toHaveBeenCalledExactlyOnceWith(current)
    expect(read).toHaveBeenCalledTimes(2)
    stopPlan()
    move(17)
    vi.advanceTimersByTime(16)
    expect(display).toHaveBeenCalledTimes(2)
    move(18)
    current = { ...current, drag: { ...drag } }
    vi.advanceTimersByTime(16)
    expect(display).toHaveBeenCalledTimes(2)
    current = { ...current, drag }
    move(19)
    stopScene()
    expect(listeners.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

/** 同一档位的连续指针移动复用预览，切换自由模式或进入无效投影时必须刷新 */
test('网格旋转与缩放只复用同一手势内相同的吸附结果', () => {
  for (const constraint of ['rotate-y', 'scale-x'] as const) {
    const delta: MeshState['delta'] =
      constraint === 'rotate-y'
        ? { axis: 'y', angle: Math.PI / 12 }
        : { factor: 1.5, factors: [1.5, 1, 1] }
    let current: MeshState = {
      nodeId: 'block',
      mode: 'face',
      tool: 'transform',
      selected: 'top',
      hover: null,
      snapping: { mode: 'grid', step: 0.5 },
      drag: { pointerId: 1, constraint, cancel: vi.fn() },
      delta,
    }
    const preview = createMeshPreviewSource(
      { subscribe: vi.fn(), getState: /** 读取手柄当前输入 */ () => current },
      /** 保留输入引用以区分是否重新派生了显示 */ (state) => state,
    )!
    const first = preview.getSnapshot()
    current = { ...current, delta: structuredClone(delta) }
    expect(preview.getSnapshot()).toBe(first)
    current = { ...current, free: true }
    expect(preview.getSnapshot()).toBe(current)
    current = { ...current, delta: null }
    expect(preview.getSnapshot().delta).toBeNull()
  }
})

/* 同层竖向隔离及异层重叠均允许，邻居变化后必须对同一候选重新判定 */
test('顶面改高复核最新高度区间，取消和切层不能沿用候选', () => {
  const { store, level, upper, selection, operations } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  const above = createBlockNode({ parentId: level, position: [0, 2.5, 0] })
  expect(store.addNodes([block, above, createBlockNode({ parentId: upper })]).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const result = translateBlockComponents(
    source,
    { nodeId: block.id, mode: 'face', selected: 'top' },
    [0, 0.5, 0],
  )
  const clear = operations.previewMeshTranslation(source, result)
  expect(clear.reason).toBeNull()
  expect(blockDefinition.floorplan(clear.candidate!)).toEqual(blockDefinition.floorplan(source))
  expect(blockDefinition.getFloorPlacementVolume(clear.candidate!)).toMatchObject({
    size: [2, 2.5, 2],
  })
  store.updateNode(above.id, { position: [0, 2.49, 0] })
  const conflict = operations.previewMeshTranslation(source, result)
  expect(conflict.candidate).toBe(clear.candidate)
  expect(conflict.reason).toContain('重叠')
  selection.level = upper
  expect(operations.previewMeshTranslation(source, result).candidate).toBeUndefined()
  selection.level = level
  store.updateNode(block.id, { position: [1, 0, 0] })
  expect(operations.previewMeshTranslation(source, result)).toEqual({
    reason: '构件已变化，请重新拖动',
  })
})

/* 真实接角墙参与占用，接触容差内允许，穿入必须给出原因 */
test('侧面预览与正式接角墙共用碰撞容差', () => {
  const { store, registry, level, operations } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  const wall = createWallNode({ parentId: level, start: [2.1, -2], end: [2.1, 2], height: 3 })
  const corner = createWallNode({ parentId: level, start: [2.1, 2], end: [4, 2], height: 3 })
  expect(store.addNodes([block, wall, corner]).success).toBe(true)
  const snapshot = store.getState()
  expect(getFloorContext(snapshot, registry).footprints.has(wall.id)).toBe(true)
  const source = snapshot.nodes[block.id] as BlockNode
  /* dx 从按下时的 X 正侧面向墙体移动 */
  function preview(dx: number) {
    const result = translateBlockComponents(
      source,
      { nodeId: block.id, mode: 'face', selected: 'side-1' },
      [dx, 0, 0],
    )
    return operations.previewMeshTranslation(source, result)
  }
  expect(preview(1).reason).toBeNull()
  expect(preview(1 + CONTACT_TOLERANCE / 2).reason).toBeNull()
  expect(preview(1 + CONTACT_TOLERANCE * 2).reason).toContain('重叠')
  expect(store.getState()).toBe(snapshot)
})

/* 默认场景首层的按下参考面 */
const baseReference = { origin: [0, 0, 0], rotation: 0 } as const

/** 整件旋转和后续局部变换必须分别撤销，预览和失败不截断重做分支 */
test('旋转 Block 后分别平移、旋转和缩放面，恢复各步朝向、拓扑与占用', () => {
  for (const action of ['平移', '旋转', '缩放']) {
    const { operations, store, registry, level } = session()
    const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
    const empty = store.getState()
    expect(operations.commitNewNode(block)).toBeNull()
    const placed = store.getState()
    const target = getFloorMoveTarget(placed.nodes[block.id], registry)!
    expect(operations.commitBlockRotation(target, Math.PI / 6)).toBeNull()
    const rotated = store.getState()
    const source = rotated.nodes[block.id] as BlockNode
    expect(source.rotation).toBeCloseTo(Math.PI / 6)
    const face = { nodeId: block.id, mode: 'face' as const, selected: 'side-2' }
    const angle = { axis: 'y' as const, angle: Math.PI / 12 }
    const top = { ...face, selected: 'top' }
    if (action === '平移') {
      expect(operations.commitBlockTranslation(baseReference, source, face, [0, 0, 1])).toBeNull()
    } else if (action === '旋转') {
      expect(operations.commitComponentRotation(baseReference, source, face, angle)).toBeNull()
    } else {
      expect(operations.commitBlockScale(baseReference, source, top, [0.5, 1, 1])).toBeNull()
    }
    const edited = store.getState()
    const changed = edited.nodes[block.id] as BlockNode
    expect(changed.rotation).toBe(source.rotation)
    expect(changed.topology.vertices).not.toEqual(source.topology.vertices)
    expect(changed.topology.faces).toEqual(source.topology.faces)
    expectHistoryRoundTrip(store, [empty, placed, rotated, edited])
    expect(store.undo()).toBe(true)
    const status = store.getHistoryState()
    const preview = translateBlockComponents(source, face, [0, 0, 0.5])
    expect(operations.previewMeshTranslation(source, preview).candidate).toBeDefined()
    expect(operations.commitBlockScale(baseReference, source, top, [1, 1, 1])).toBeNull()
    expect(operations.commitBlockScale(baseReference, source, top, [0, 1, 1])).toBeTruthy()
    expect(store.getHistoryState()).toBe(status)
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(edited)
    expect(blockDefinition.getFloorPlacementVolume(changed)).not.toEqual(
      blockDefinition.getFloorPlacementVolume(source),
    )
  }
})

/** 场地拖动确认与构件操作共享顺序，旧手势不能覆盖已提交的轮廓 */
test('场地修改与 Block 放置可按相反顺序逐步撤销', () => {
  const { store, registry, level, operations } = session()
  const initial = store.getState()
  const site = siteDefinition.schema.parse(initial.nodes[initial.rootNodeIds[0]!])
  const editor = createEditorOperations(store, registry, /** 当前楼层 */ () => level, site.id)
  const boundary = site.boundary!
  const moved = boundary.map(/** 平移每个角点 */ ([x, z]) => [x + 1, z] as const)
  expect(editor.commitSiteBoundary(moved, boundary)).toBe(true)
  const shifted = store.getState()
  expect(shifted.nodes[site.id]?.boundary).toEqual(moved)
  expect(editor.commitSiteBoundary(boundary, boundary)).toBe(false)
  expect(operations.commitNewNode(createBlockNode({ parentId: level }))).toBeNull()
  expectHistoryRoundTrip(store, [initial, shifted, store.getState()])
})

/* 在 level 构造高 2 m 的棱台，bottom、top 为端面半宽，rotation 为楼层内朝向 */
function frustum(level: string, bottom: number, top: number, rotation = 0) {
  const block = createBlockNode({ parentId: level, size: [2, 2, 2], rotation })
  for (const { position } of block.topology.vertices) {
    const factor = position[1] === 0 ? bottom : top
    position[0] *= factor
    position[2] *= factor
  }
  return block
}

/* 正式发布、完整文档复验与重开均以原面环为准，坏顶点不会替换快照 */
test('棱台重开后可按原面 ID 提交，非共面候选在加载和写入时均拒绝', () => {
  const { store, registry, operations, level } = session()
  const block = frustum(level, 1, 0.5, Math.PI / 5)
  expect(operations.commitNewNode(block)).toBeNull()
  const saved = JSON.parse(JSON.stringify(store.getState()))
  const reopened = createSceneStore(migrateBoxNodes(saved), registry)
  const source = reopened.getState().nodes[block.id] as BlockNode
  expect(source).toEqual(block)
  const face = { nodeId: block.id, mode: 'face' as const, selected: 'top' }
  expect(resolveBlockSelection(source, face)?.anchor).toEqual([0, 2, 0])
  const editor = createEditorOperations(reopened, registry, /* 继续使用原楼层 */ () => level)
  expect(editor.commitBlockTranslation(baseReference, source, face, [0, 0.5, 0])).toBeNull()
  const snapshot = reopened.getState()
  const result = snapshot.nodes[block.id] as BlockNode
  expect(resolveBlockSelection(result, face)?.anchor).toEqual([0, 2.5, 0])
  expect(result.topology.faces).toEqual(block.topology.faces)
  saved.nodes[block.id].topology.vertices[1].position[1] += 0.2
  expect(validateSceneDocument(saved, registry).success).toBe(false)
  expect(() => createSceneStore(saved, registry)).toThrow()
  expect(reopened.updateNode(block.id, { topology: saved.nodes[block.id].topology })).toBe(false)
  expect(reopened.getState()).toBe(snapshot)
})

/* 倒棱台上宽下窄，墙沿局部 Z 穿过悬挑，双向查询必须以墙高决定冲突 */
test('旋转后的墙和倒棱台双向精判，异层和低墙放行', () => {
  for (const [height, otherLevel, expected] of [
    [0.2, false, 'clear'],
    [1.9, false, 'conflict'],
    [1.9, true, 'clear'],
  ] as const) {
    const { registry, store, level, upper } = session()
    const angle = Math.PI / 5
    const block = frustum(level, 0.5, 1, angle)
    block.position = [3, 0, 5]
    /* z 为墙端点相对构件局部原点的纵向距离 */
    function endpoint(z: number): [number, number] {
      return [
        3 + 0.85 * Math.cos(angle) + z * Math.sin(angle),
        5 - 0.85 * Math.sin(angle) + z * Math.cos(angle),
      ]
    }
    const wall = createWallNode({
      parentId: otherLevel ? upper : level,
      start: endpoint(-2),
      end: endpoint(2),
      height,
      thickness: 0.1,
    })
    expect(store.addNodes([block, wall]).success).toBe(true)
    for (const node of [block, wall]) {
      expect(
        checkFloorPlacement(node, store.getState(), registry, { movingNodeId: node.id }).status,
      ).toBe(expected)
    }
  }
})

/* 侧面正向旋转碰到新邻居，反向保持合法，整圈和过期操作均不发布 */
test('组件旋转按释放时占用复核，重开保留原组件和整体朝向', () => {
  const { store, registry, operations, level, selection, upper } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'side-2' }
  const forward = { axis: 'y' as const, angle: Math.PI / 12 }
  const reverse = { ...forward, angle: -forward.angle }
  const preview = rotateBlockComponents(source, face, forward)
  expect(operations.previewMeshTranslation(source, preview).reason).toBeNull()
  const neighbor = createBlockNode({
    parentId: level,
    position: [-0.8, 0, 1.15],
    size: [0.1, 1, 0.1],
  })
  expect(store.addNode(neighbor).success).toBe(true)
  const snapshot = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)
  expect(operations.previewMeshTranslation(source, preview)).toMatchObject({
    candidate: { id: block.id },
    reason: expect.stringContaining('重叠'),
  })
  expect(operations.commitComponentRotation(baseReference, source, face, forward)).toContain('重叠')
  expect(
    operations.commitComponentRotation(baseReference, source, face, {
      ...forward,
      angle: 120 * (Math.PI / 12),
    }),
  ).toContain('穿插')
  expect(
    operations.commitComponentRotation(
      baseReference,
      source,
      { ...face, selected: 'top' },
      forward,
    ),
  ).toContain('不共面')
  selection.level = upper
  expect(operations.commitComponentRotation(baseReference, source, face, reverse)).toContain('楼层')
  selection.level = level
  expect(store.getState()).toBe(snapshot)
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitComponentRotation(baseReference, source, face, reverse)).toBeNull()
  expect(operations.commitComponentRotation(baseReference, source, face, reverse)).toContain(
    '已变化',
  )
  expect(publish).toHaveBeenCalledTimes(1)
  const reopened = createSceneStore(JSON.parse(JSON.stringify(store.getState())), registry)
  const restored = reopened.getState().nodes[block.id] as BlockNode
  expect(restored.rotation).toBe(source.rotation)
  expect(restored.topology.faces).toEqual(source.topology.faces)
  expect(restored.topology.vertices[4]!.position[2]).toBeCloseTo(1 - Math.sin(reverse.angle))
  expect(resolveBlockSelection(restored, face)?.anchor[2]).toBeCloseTo(1)
})

/* 顶面向外放大时只与高处探针碰撞，松手须重新校验源、楼层与最新占用 */
test('组件缩放冲突、过期或无变化均不发布，成功一次后可重开继续选面', () => {
  const { store, registry, operations, level, selection, upper } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  const larger = [1.5, 1, 1] as const
  const preview = scaleBlockComponents(source, face, larger)
  expect(operations.previewMeshTranslation(source, preview).reason).toBeNull()
  const neighbor = createBlockNode({
    parentId: level,
    position: [1.3, 1.8, 0],
    size: [0.1, 0.1, 0.1],
  })
  expect(store.addNode(neighbor).success).toBe(true)
  const snapshot = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)
  expect(operations.previewMeshTranslation(source, preview)).toMatchObject({
    candidate: { id: block.id },
    reason: expect.stringContaining('重叠'),
  })
  expect(operations.commitBlockScale(baseReference, source, face, larger)).toContain('重叠')
  expect(operations.commitBlockScale(baseReference, source, face, [1, 1, 1])).toBeNull()
  expect(operations.commitBlockScale(baseReference, source, face, [0, 1, 1])).toContain('不能压平')
  selection.level = upper
  expect(operations.commitBlockScale(baseReference, source, face, [0.5, 1, 1])).toContain('楼层')
  selection.level = level
  expect(store.getState()).toBe(snapshot)
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitBlockScale(baseReference, source, face, [0.5, 1, 1])).toBeNull()
  expect(operations.commitBlockScale(baseReference, source, face, larger)).toContain('已变化')
  expect(publish).toHaveBeenCalledTimes(1)
  const reopened = createSceneStore(JSON.parse(JSON.stringify(store.getState())), registry)
  const restored = reopened.getState().nodes[block.id] as BlockNode
  expect(resolveBlockSelection(restored, face)?.anchor).toEqual([0, 2, 0])
  expect(restored.topology.vertices[1]!.position).toEqual([-0.5, 2, -1])
  expect(restored.topology.faces).toEqual(source.topology.faces)
})

/* 上方参照物提供两个吸附坐标，侧方小构件只在棱台完成对齐以后发生冲突 */
test('吸附平移全部凸体顶点和投影，排除原件并复核最终占用', () => {
  const { operations, store, level } = session()
  const block = frustum(level, 1, 0.5)
  const reference = createBlockNode({ parentId: level, position: [1.55, 4, 1.54] })
  const obstacle = createBlockNode({
    parentId: level,
    position: [0.82, 1, 0],
    size: [0.1, 0.2, 0.1],
  })
  expect(store.addNodes([block, reference, obstacle]).success).toBe(true)
  expect(operations.validatePlacement(block, block.id).status).toBe('clear')
  const result = operations.validatePlacement(block, block.id, 'snap')
  expect(result).toMatchObject({ status: 'conflict', nodeId: obstacle.id, approximate: false })
  if (!('volume' in result && 'convex' in result.volume)) throw new Error('缺少凸体占用')
  const [dx, dz] = result.alignment!.offset
  expect(dx).toBeCloseTo(0.05)
  expect(dz).toBeCloseTo(0.04)
  const moved = blockDefinition.getFloorPlacementVolume({ ...block, position: [dx, 0, dz] })
  expect(result.volume).toEqual(moved)
  expect(block.topology.vertices[0]!.position).toEqual([-1, 0, -1])
})

/* 高处邻居只与斜柱上部相交，拖回时按同一按下源重建候选 */
test('顶面 XZ 平移从穿入恢复到合法位置，仅发布一次最终拓扑', () => {
  const { store, operations, level } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  const obstacle = createBlockNode({
    parentId: level,
    position: [1.4, 1.8, 1.4],
    size: [0.1, 0.2, 0.1],
  })
  expect(store.addNodes([block, obstacle]).success).toBe(true)
  const snapshot = store.getState()
  const source = snapshot.nodes[block.id] as BlockNode
  const face = { nodeId: block.id, mode: 'face' as const, selected: 'top' }
  const publish = vi.fn()
  store.subscribe(publish)
  /* dx、dz 为相对按下拓扑的局部累计位移 */
  function preview(dx: number, dz: number) {
    return operations.previewMeshTranslation(
      source,
      translateBlockComponents(source, face, [dx, 0, dz]),
    )
  }
  const valid = preview(0.5, -0.5)
  expect(valid.reason).toBeNull()
  const blocked = preview(0.5, 0.5)
  expect(blocked.candidate).toBeDefined()
  expect(blocked.reason).toContain('重叠')
  expect(operations.commitBlockTranslation(baseReference, source, face, [0.5, 0, 0.5])).toContain(
    '重叠',
  )
  expect(preview(0, 0)).toEqual({ reason: null })
  expect(preview(0.5, -0.5)).toEqual(valid)
  expect(store.getState()).toBe(snapshot)
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitBlockTranslation(baseReference, source, face, [0.5, 0, -0.5])).toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  const committed = store.getState().nodes[block.id] as BlockNode
  expect(committed).toEqual(valid.candidate)
  expect(resolveBlockSelection(committed, face)?.anchor).toEqual([0.5, 2, -0.5])
})

/* 装入带扩展字段的正式 Block，核对每次发布、重复释放及重载后的继续编辑 */
test('侧面提交一次，JSON 往返后同一面可再次移动且保留扩展字段', () => {
  const { store, registry, operations, level } = session()
  const block = createBlockNode({
    parentId: level,
    size: [2, 2, 2],
    position: [2, 0.5, 1],
    rotation: Math.PI / 2,
  })
  Object.assign(block.topology.vertices[2]!, { label: '角点' })
  Object.assign(block.topology, { label: '实体' })
  expect(store.addNode({ ...block, custom: { tag: 7 } }).success).toBe(true)
  const source = store.getState().nodes[block.id]!
  const face = { nodeId: block.id, mode: 'face' as const, selected: 'side-1' }
  const publish = vi.fn()
  store.subscribe(publish)
  expect(operations.commitBlockTranslation(baseReference, source, face, [1, 0, 0])).toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  const committed = store.getState().nodes[block.id] as BlockNode
  expect(committed).toMatchObject({
    position: block.position,
    rotation: block.rotation,
    custom: { tag: 7 },
    topology: { label: '实体', edges: block.topology.edges, faces: block.topology.faces },
  })
  expect(committed.topology.vertices[2]).toMatchObject({ label: '角点', position: [2, 0, -1] })
  expect(blockDefinition.getFloorPlacementVolume(committed)).toMatchObject({
    size: [3, 2, 2],
    position: [2, 0.5, 0.5],
  })
  expect(operations.commitBlockTranslation(baseReference, source, face, [1, 0, 0])).toContain(
    '已变化',
  )
  expect(publish).toHaveBeenCalledTimes(1)
  const reopened = createSceneStore(JSON.parse(JSON.stringify(store.getState())), registry)
  const restored = reopened.getState().nodes[block.id] as BlockNode
  expect(restored).toEqual(committed)
  expect(resolveBlockSelection(restored, face)?.anchor).toEqual([2, 1, 0])
  const next = createEditorOperations(reopened, registry, /* 重开时仍在同一楼层 */ () => level)
  expect(next.commitBlockTranslation(baseReference, restored, face, [-1, 0, 0])).toBeNull()
  expect(reopened.getState().nodes[block.id]).toEqual(source)
})

/* 按下后相邻构件、工作层或拓扑 ID 改变时不能直接写入旧预览 */
test('释放复核最新场景，过期、冲突、无效与等值输入均零发布', () => {
  const { store, operations, level, upper, selection } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  const face = { nodeId: block.id, mode: 'face' as const, selected: 'side-1' }
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const publish = vi.fn()
  store.subscribe(publish)
  expect(operations.commitBlockTranslation(baseReference, source, face, [0, 0, 0])).toBeNull()
  expect(operations.commitBlockTranslation(baseReference, source, face, [-2, 0, 0])).toBeTruthy()
  expect(operations.commitBlockTranslation(baseReference, source, face, [-2.1, 0, 0])).toBeTruthy()
  expect(
    operations.commitBlockTranslation(
      baseReference,
      source,
      { ...face, mode: 'vertex', selected: 't2' },
      [0.25, 0, 0],
    ),
  ).toContain('不共面')
  selection.level = upper
  expect(operations.commitBlockTranslation(baseReference, source, face, [1, 0, 0])).toContain(
    '楼层',
  )
  selection.level = level
  expect(publish).not.toHaveBeenCalled()
  const step = translateBlockComponents(source, face, [1, 0, 0])
  expect(operations.previewMeshTranslation(source, step).reason).toBeNull()
  const neighbor = createBlockNode({ parentId: level, position: [2, 0, 0] })
  expect(store.addNode(neighbor).success).toBe(true)
  publish.mockClear()
  expect(operations.commitBlockTranslation(baseReference, source, face, [1, 0, 0])).toContain(
    '重叠',
  )
  expect(publish).not.toHaveBeenCalled()
  const topology = structuredClone(source.topology)
  topology.faces[0]!.id = 'new-face-id'
  expect(store.updateNode(block.id, { topology })).toBe(true)
  const changed = store.getState()
  publish.mockClear()
  expect(operations.commitBlockTranslation(baseReference, source, face, [-0.5, 0, 0])).toContain(
    '已变化',
  )
  expect(store.getState()).toBe(changed)
  expect(publish).not.toHaveBeenCalled()
})

/* 四个顶面分片共享中心点，逐次提交点和边并核对有效选择 */
test('顶面内部点和竖边平移逐次发布，越过相邻边时保留上次结果', () => {
  const { store, operations, level } = session()
  const node = createBlockNode({ parentId: level, size: [2, 2, 2] })
  const { vertices, edges, faces } = node.topology
  const ring = faces.pop()!.vertexIds
  vertices.push({ id: 'center', position: [0, 2, 0] })
  for (const [i, id] of ring.entries()) {
    edges.push({ id: `radial-${i}`, vertexIds: [id, 'center'] })
    faces.push({ id: `panel-${i}`, vertexIds: [id, ring[(i + 1) % ring.length]!, 'center'] })
  }
  expect(store.addNode(node).success).toBe(true)
  const original = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)
  const point = { nodeId: node.id, mode: 'vertex' as const, selected: 'center' }
  const edge = { nodeId: node.id, mode: 'edge' as const, selected: 'vertical-2' }
  expect(
    operations.commitBlockTranslation(
      baseReference,
      store.getState().nodes[node.id]!,
      point,
      [0.25, 0, 0.25],
    ),
  ).toBeNull()
  const pointEdit = store.getState()
  const afterPoint = pointEdit.nodes[node.id] as BlockNode
  expect(resolveBlockSelection(afterPoint, point)?.anchor).toEqual([0.25, 2, 0.25])
  expect(
    operations.commitBlockTranslation(baseReference, afterPoint, edge, [0.25, 0, 0.25]),
  ).toBeNull()
  const afterEdge = store.getState().nodes[node.id] as BlockNode
  expect(resolveBlockSelection(afterEdge, edge)?.anchor).toEqual([1.25, 1, 1.25])
  expect(
    operations.commitBlockTranslation(baseReference, afterEdge, edge, [-2.25, 0, -0.25]),
  ).toContain('重合')
  expect(store.getState().nodes[node.id]).toBe(afterEdge)
  expect(publish).toHaveBeenCalledTimes(2)
  expectHistoryRoundTrip(store, [original, pointEdit, store.getState()])
})

/* 相同节点引用在楼层或楼栋改变世界变换后也不能复用旧射线 */
test('按下后楼层标高或楼栋旋转改变，原手势不发布', () => {
  const { store, level, operations } = session()
  const block = createBlockNode({ parentId: level })
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id]!
  const face = { nodeId: block.id, mode: 'face' as const, selected: 'top' }
  const building = store.getState().nodes[level]!.parentId!
  const publish = vi.fn()
  store.subscribe(publish)
  expect(store.updateNode(level, { elevation: 1 })).toBe(true)
  publish.mockClear()
  expect(operations.commitBlockTranslation(baseReference, source, face, [0, 1, 0])).toContain(
    '参考面',
  )
  expect(store.updateNode(level, { elevation: 0 })).toBe(true)
  expect(store.updateNode(building, { rotation: Math.PI / 2 })).toBe(true)
  publish.mockClear()
  expect(operations.commitBlockTranslation(baseReference, source, face, [0, 1, 0])).toContain(
    '参考面',
  )
  expect(publish).not.toHaveBeenCalled()
})

/* 正式场景已移除目标，模拟从删除后的文档重建 Store */
test('目标删除后旧手势不恢复原件', () => {
  const { registry, store, level } = session()
  const block = createBlockNode({ parentId: level })
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id]!
  const doc = JSON.parse(JSON.stringify(store.getState()))
  delete doc.nodes[block.id]
  const next = createSceneStore(doc, registry)
  const operations = createEditorOperations(next, registry, /* 删除后活动层不变 */ () => level)
  const snapshot = next.getState()
  expect(
    operations.commitBlockTranslation(
      baseReference,
      source,
      { nodeId: block.id, mode: 'face', selected: 'top' },
      [0, 1, 0],
    ),
  ).toContain('已变化')
  expect(next.getState()).toBe(snapshot)
})

/* 其他构件变化保留轮廓，邻墙变化重算当前层的接角 */
test('同层墙批次只在依赖变化时失效', () => {
  const { store, registry, level } = session()
  const a = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [2, 0] })
  const b = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [0, 2] })
  store.addNodes([a, b])
  const before = getFloorContext(store.getState(), registry).footprints.get(a.id)
  expect(before).toBeDefined()
  store.addNode(createBlockNode({ parentId: level, position: [3, 0, 5] }))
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

/* 用宿主注册表验证旧场景只在加载时迁移，正式提交不能恢复尺寸或破坏组件引用 */
test('旧 Box 与新建 Block 共用正式拓扑，重载保留组件身份和扩展', () => {
  const { registry, store, upper } = session()
  const scene = JSON.parse(JSON.stringify(store.getState()))
  const fresh = createBlockNode({ parentId: upper, size: [2, 3, 4], position: [1, 0.5, 2] })
  const old = {
    id: 'box_old',
    type: fresh.type,
    parentId: upper,
    size: [2, 3, 4],
    position: fresh.position,
    custom: { size: 5 },
  }
  scene.nodes[old.id] = old
  const loaded = createSceneStore(migrateBoxNodes(scene), registry)
  const snapshot = loaded.getState()
  expect(snapshot.nodes[old.id]).toEqual({ ...fresh, id: old.id, custom: old.custom })
  expect(snapshot.nodes[old.id]).not.toHaveProperty('size')
  expect(old.size).toEqual([2, 3, 4])
  const edited = JSON.parse(JSON.stringify(snapshot))
  Object.assign(edited.nodes[old.id].topology.faces[0], { id: 'edited', label: '侧面' })
  const restored = createSceneStore(migrateBoxNodes(edited), registry)
  expect(restored.getState()).toEqual(edited)
  expect(loaded.addNode({ ...old, id: 'legacy' }).success).toBe(false)
  expect(loaded.addNode({ ...fresh, size: old.size }).success).toBe(false)
  fresh.topology.faces[0]!.vertexIds[0] = 'missing'
  expect(loaded.addNode(fresh).success).toBe(false)
  expect(loaded.getState()).toBe(snapshot)
  old.size[0] = 0
  expect(() => migrateBoxNodes(scene)).toThrowError(
    expect.objectContaining({
      issues: [expect.objectContaining({ path: ['nodes', old.id, 'size', 0] })],
    }),
  )
})

/* 损坏的 JSON 缺少节点索引时，迁移应交回文档校验报告结构错误 */
test('加载缺失节点索引的场景保留文档错误路径', () => {
  const registry = createEditorSceneRegistry()
  const invalid = JSON.parse('{"schemaVersion":1,"units":"meters","rootNodeIds":[],"nodes":null}')
  expect(() => openSceneFile(JSON.stringify(invalid), registry)).toThrowError(
    expect.objectContaining({ issues: [expect.objectContaining({ path: ['nodes'] })] }),
  )
})

/* 非零局部坐标和初始角下验证 Y 轴方向，鼠标回到起点或原点时保持朝向 */
test('Block 旋转从抓取方向计算，菜单可直接指定朝向', () => {
  expect(getBlockRotation([3, 5], 0.4, [3, 6], [4, 5])).toBeCloseTo(0.4 + Math.PI / 2)
  expect(getBlockRotation([3, 5], 0.4, [3, 6], [3, 5])).toBe(0.4)
  expect(getBlockRotation([3, 5], 0.4, [3, 6], [3, 6])).toBe(0.4)
  expect(getBlockRotation([3, 5], 0.4, [2, 5], [2, 5])).toBe(0.4)
  expect(getBlockRotation([0, 0], 0.4, [-1, 0], [-1, -0])).toBe(0.4)
  expect(getBlockRotation([0, 0], 0.4, [-1, -0], [-1, 0])).toBe(0.4)
  expect(getBlockRotation([3, 5], 0.4, null, [3, 6])).toBeCloseTo(-Math.PI / 2)
})

/* 上层长方体原位转动，检查碰撞复核、组件身份、旧目标和发布次数 */
test('Block 整体变换只发布一次，穿透、无变化、换层与过期操作零发布', () => {
  const { operations, store, registry, level, upper, selection } = session()
  selection.level = upper
  const block = createBlockNode({ parentId: upper, size: [4, 1, 1], position: [0, 0.5, 0] })
  expect(operations.commitNewNode(block)).toBeNull()
  const original = getFloorMoveTarget(store.getState().nodes[block.id], registry)!
  expect(
    operations.commitNewNode(createBlockNode({ parentId: upper, position: [0, 0.5, 1.5] })),
  ).toBeNull()
  const published = vi.fn()
  store.subscribe(published)
  expect(operations.commitBlockRotation(original, Math.PI / 2)).toBeTruthy()
  expect(operations.commitBlockRotation(original, 0)).toBeNull()
  selection.level = level
  expect(operations.commitBlockRotation(original, Math.PI / 6)).toBeTruthy()
  selection.level = upper
  expect(published).not.toHaveBeenCalled()
  expect(operations.commitBlockRotation(original, Math.PI / 12)).toBeNull()
  expect(store.getState().nodes[block.id]).toEqual({ ...block, rotation: Math.PI / 12 })
  expect(operations.commitBlockRotation(original, 0)).toBeTruthy()
  expect(operations.commitNodeMove(original, [4, 0, 0])).toBeTruthy()
  expect(published).toHaveBeenCalledTimes(1)
})

/* 启动后新增障碍或切换楼层时，挤出确认必须使用最新文档复核 */
test('单面挤出预览隔离，拒绝过期选择和冲突，只发布一次并保留端面', () => {
  const { store, operations, level, selection, upper } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'side-1' }
  const preview = extrudeBlockSelection(source, face, 1)
  expect(operations.previewMeshTranslation(source, preview).reason).toBeNull()
  expect(store.getState().nodes[source.id]).toBe(source)
  const other = createBlockNode({ parentId: level, position: [2, 0, 0], size: [1, 1, 1] })
  expect(store.addNode(other).success).toBe(true)
  const blocked = store.getState()
  const publish = vi.fn()
  store.subscribe(publish)
  expect(operations.commitBlockExtrusion(baseReference, source, face, 1)).toContain('重叠')
  expect(operations.commitBlockExtrusion(baseReference, source, face, -1)).toContain('正距离')
  expect(
    operations.commitBlockExtrusion(baseReference, source, { ...face, nodeId: other.id }, 0.5),
  ).toContain('当前构件')
  selection.level = upper
  expect(operations.commitBlockExtrusion(baseReference, source, face, 0.5)).toContain('楼层')
  selection.level = level
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitBlockExtrusion(baseReference, source, face, 0.5)).toBeNull()
  expect(operations.commitBlockExtrusion(baseReference, source, face, 0.5)).toContain('已变化')
  expect(publish).toHaveBeenCalledTimes(1)
  const saved = store.getState().nodes[source.id] as BlockNode
  expect(saved.topology.faces).toHaveLength(10)
  expect(resolveBlockSelection(saved, face)?.anchor).toEqual([1.5, 1, 0])
  expectHistoryRoundTrip(store, [blocked, store.getState()])
})

/* 同一悬挑以底板贴合提交，重开后继续移动 */
test('悬挑预览和提交使用真实净空，重开保留面 ID 与楼层移动能力', () => {
  const { store, operations, level, registry } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  const top = { nodeId: block.id, mode: 'face' as const, selected: 'top' }
  const up = extrudeBlockSelection(block, top, 1)
  if (!up.success) throw new Error(up.issue.message)
  const ids = new Set<string>()
  for (const {
    id,
    position: [x, y],
  } of up.data.topology.vertices)
    if (x === 1 && y >= 2) ids.add(id)
  const side = up.data.topology.faces.find(
    /* 只选新增的 +X 侧壁 */ (f) => f.vertexIds.every(/* id 指向分段点 */ (id) => ids.has(id)),
  )!
  const face = { ...top, selected: side.id }
  const other = createBlockNode({ parentId: level, position: [1.5, 0, 0], size: [0.5, 2, 0.5] })
  expect(store.addNodes([up.data, other]).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const preview = extrudeBlockSelection(source, face, 1)
  const publish = vi.fn()
  store.subscribe(publish)
  expect(operations.previewMeshTranslation(source, preview).reason).toBeNull()
  expect(publish).not.toHaveBeenCalled()
  expect(operations.commitBlockExtrusion(baseReference, source, face, 1)).toBeNull()
  expect(publish).toHaveBeenCalledTimes(1)
  const reopened = createSceneStore(JSON.parse(JSON.stringify(store.getState())), registry)
  const restored = reopened.getState().nodes[block.id] as BlockNode
  expect(resolveBlockSelection(restored, face)?.anchor).toEqual([2, 2.5, 0])
  const raised: BlockNode = { ...other, position: [1.5, 0.01, 0] }
  expect(
    checkFloorPlacement(raised, reopened.getState(), registry, { movingNodeId: other.id }).status,
  ).toBe('conflict')
  const next = createEditorOperations(reopened, registry, /* 重开后仍选择原楼层 */ () => level)
  const target = getFloorMoveTarget(restored, registry)!
  const lower = structuredClone(restored)
  for (const v of lower.topology.vertices) if (v.position[1] === 2) v.position[1] = 1.75
  expect(blockDefinition.floorplan(lower)).toEqual(blockDefinition.floorplan(restored))
  expect(resolveFloorMove(target, lower, [3, 0, 0], registry).status).toBe('rejected')
  expect(next.commitNodeMove(target, [3, 0, 0])).toBeNull()
  expect(next.commitNodeMove(target, [4, 0, 0])).toBeTruthy()
  const invalid = JSON.parse(JSON.stringify(reopened.getState()))
  invalid.nodes[block.id].topology.faces.pop()
  expect(validateSceneDocument(invalid, registry).success).toBe(false)
})

/* 连续确认两段、错移顶面再从新增侧壁继续编辑，每步只能发布一次 */
test('分段斜柱与局部悬挑分别重开后仍可继续编辑', () => {
  for (const sloped of [true, false]) {
    const { store, registry, operations, level } = session()
    const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
    expect(store.addNode(block).success).toBe(true)
    const publish = vi.fn()
    store.subscribe(publish)
    const top = { nodeId: block.id, mode: 'face' as const, selected: 'top' }
    /* 只从刚提交的快照取下次操作的源 */
    function current() {
      return store.getState().nodes[block.id] as BlockNode
    }
    expect(operations.commitBlockExtrusion(baseReference, current(), top, 1)).toBeNull()
    expect(publish).toHaveBeenCalledTimes(1)
    if (sloped) {
      expect(operations.commitBlockExtrusion(baseReference, current(), top, 1)).toBeNull()
      expect(publish).toHaveBeenCalledTimes(2)
      expect(
        operations.commitBlockTranslation(baseReference, current(), top, [0.5, 0, 0]),
      ).toBeNull()
    }
    const source = current()
    const side = source.topology.faces.slice(-4).find(
      /* 右侧壁的中心位于正 X 半轴 */ (f) => {
        const anchor = resolveBlockSelection(source, { ...top, selected: f.id })!.anchor
        return anchor[0] >= 1 && anchor[2] === 0
      },
    )!
    const face = { ...top, selected: side.id }
    expect(operations.commitBlockExtrusion(baseReference, source, face, 1)).toBeNull()
    expect(publish).toHaveBeenCalledTimes(sloped ? 4 : 2)
    const reopened = createSceneStore(JSON.parse(JSON.stringify(store.getState())), registry)
    const restored = reopened.getState().nodes[block.id] as BlockNode
    expect(restored.topology).toEqual(current().topology)
    expect(resolveBlockSelection(restored, face)).toBeDefined()
    const next = createEditorOperations(reopened, registry, /* 重开后选择原楼层 */ () => level)
    const changes = vi.fn()
    reopened.subscribe(changes)
    expect(next.commitBlockExtrusion(baseReference, restored, face, 0.25)).toBeNull()
    expect(changes).toHaveBeenCalledTimes(1)
  }
})

/* 原始角与安全角分离，吸附越界后回拖，释放只复算最终输入 */
test('越界预览不发布，松手不能提交受限角，回拖后允许确认', () => {
  const { store, operations, level } = session()
  const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
  expect(store.addNode(block).success).toBe(true)
  const source = store.getState().nodes[block.id] as BlockNode
  const face = { nodeId: source.id, mode: 'face' as const, selected: 'top' }
  const publish = vi.fn()
  store.subscribe(publish)
  for (const sign of [1, -1]) {
    for (const degree of [90, 115, 375]) {
      const raw = { axis: 'x' as const, angle: (sign * degree * Math.PI) / 180 }
      const result = rotateBlockComponents(source, face, raw)
      if (result.success || !('preview' in result)) throw new Error('越界时未生成安全预览')
      const preview = operations.previewMeshTranslation(source, result)
      expect(preview.candidate).toBe(result.preview)
      expect(preview.reason).toContain('松手取消')
      expect(operations.commitComponentRotation(baseReference, source, face, raw)).toContain('竖直')
      expect(store.getState().nodes[block.id]).toBe(source)
    }
  }
  expect(publish).not.toHaveBeenCalled()
  const legal = { axis: 'x' as const, angle: Math.PI / 12 }
  const preview = operations.previewMeshTranslation(
    source,
    rotateBlockComponents(source, face, legal),
  )
  expect(preview.reason).toBeNull()
  expect(operations.commitComponentRotation(baseReference, source, face, legal)).toBeNull()
  expect(store.getState().nodes[block.id]).toEqual(preview.candidate)
  expect(publish).toHaveBeenCalledTimes(1)
})

/* 同一构件先整体旋转再连续外挤，重开后从原 ID 继续编辑 */
test('S2-11 整件变换、L 形凹口、JSON 重开和逐次发布', () => {
  for (const rotation of [0, Math.PI / 6]) {
    const { store, registry, level, operations } = session()
    const block = createBlockNode({ parentId: level, size: [2, 2, 2] })
    expect(operations.commitNewNode(block)).toBeNull()
    const placed = store.getState()
    const publish = vi.fn()
    store.subscribe(publish)
    /* 每次确认都从正式快照重新定位源对象 */
    function current() {
      return store.getState().nodes[block.id] as BlockNode
    }
    /* 由实际楼层轮廓求面积，旋转不应改变结果 */
    function area() {
      const ring = blockDefinition.floorplan(current())[0]!.outer
      let twice = 0
      for (const [i, [x, z]] of ring.entries()) {
        const next = ring[(i + 1) % ring.length]!
        twice += x * next[1] - z * next[0]
      }
      return Math.abs(twice) / 2
    }
    const count = rotation ? 1 : 0
    expect(
      operations.commitBlockRotation(getFloorMoveTarget(current(), registry)!, rotation),
    ).toBeNull()
    expect(publish).toHaveBeenCalledTimes(count)
    expect(area()).toBeCloseTo(4, 10)
    const original = store.getState()
    const first = { nodeId: block.id, mode: 'face' as const, selected: 'side-1' }
    expect(operations.commitBlockExtrusion(baseReference, current(), first, 1)).toBeNull()
    expect(publish).toHaveBeenCalledTimes(count + 1)
    expect(area()).toBeCloseTo(6, 10)
    const extended = store.getState()
    const before = current()
    const side = before.topology.faces.find(
      /* 以局部坐标定位第一次外挤产生的正 Z 侧壁 */ (f) => {
        const anchor = resolveBlockSelection(before, { ...first, selected: f.id })?.anchor
        return anchor?.[0] === 1.5 && anchor[2] === 1
      },
    )!
    const second = { ...first, selected: side.id }
    const preview = operations.previewMeshTranslation(
      before,
      extrudeBlockSelection(before, second, 1),
    )
    expect(preview.reason).toBeNull()
    expect(publish).toHaveBeenCalledTimes(count + 1)
    expect(operations.commitBlockExtrusion(baseReference, before, second, 1)).toBeNull()
    expect(current()).toEqual(preview.candidate)
    expect(area()).toBeCloseTo(7, 10)
    expect(publish).toHaveBeenCalledTimes(count + 2)
    expect(operations.commitBlockExtrusion(baseReference, before, second, 1)).toContain('已变化')
    expect(publish).toHaveBeenCalledTimes(count + 2)
    const topology = current().topology
    const corner = store.getState()
    expect(
      operations.commitNodeMove(getFloorMoveTarget(current(), registry)!, [1, 0, -1]),
    ).toBeNull()
    expect(current().topology).toEqual(topology)
    expect(publish).toHaveBeenCalledTimes(count + 3)
    const moved = store.getState()
    const steps = rotation ? [placed, original] : [original]
    expectHistoryRoundTrip(store, [...steps, extended, corner, moved])
    expect(store.undo()).toBe(true)
    expect(area()).toBeCloseTo(7, 10)
    expect(store.undo()).toBe(true)
    expect(area()).toBeCloseTo(6, 10)
    expect(resolveBlockSelection(current(), second)?.anchor).toEqual([1.5, 1, 1])
    expect(store.undo()).toBe(true)
    expect(area()).toBeCloseTo(4, 10)
    expect(resolveBlockSelection(current(), second)).toBeFalsy()
    expect(store.redo()).toBe(true)
    expect(area()).toBeCloseTo(6, 10)
    expect(store.redo()).toBe(true)
    expect(area()).toBeCloseTo(7, 10)
    expect(resolveBlockSelection(current(), second)?.anchor).toEqual([1.5, 1, 2])
    expect(store.redo()).toBe(true)
    expect(store.getState()).toBe(moved)
    const reopened = openSceneFile(serializeSceneFile(store.getState()), registry)
    const saved = reopened.getState().nodes[block.id] as BlockNode
    expect(saved).toEqual(current())
    expect(resolveBlockSelection(saved, second)?.anchor).toEqual([1.5, 1, 2])
    /* 小构件贴合局部 x=1 内沿，穿入一厘米后必须冲突 */
    for (const [x, expected] of [
      [0.75, 'clear'],
      [0.76, 'conflict'],
    ] as const) {
      const c = Math.cos(rotation),
        s = Math.sin(rotation)
      const probe = createBlockNode({
        parentId: level,
        size: [0.5, 1, 0.5],
        rotation,
        position: [1 + x * c + 1.5 * s, 0, -1 - x * s + 1.5 * c],
      })
      expect(checkFloorPlacement(probe, reopened.getState(), registry).status).toBe(expected)
      expect(operations.validatePlacement(probe).status).toBe(expected)
    }
    const next = createEditorOperations(reopened, registry, /* 沿用保存的工作楼层 */ () => level)
    const changes = vi.fn()
    reopened.subscribe(changes)
    expect(next.commitBlockExtrusion(baseReference, saved, second, 0.25)).toBeNull()
    expect(changes).toHaveBeenCalledTimes(1)
    expect(
      resolveBlockSelection(reopened.getState().nodes[block.id] as BlockNode, second)?.anchor,
    ).toEqual([1.5, 1, 2.25])
    expect(store.getState().nodes[block.id]).toEqual(saved)
  }
})

test('C2 菜单与切割命令共用最小段长，失效快照及切层不能再启动工具', /** 9 cm 无法切成两段，10 cm 可从中点切开 */ () => {
  const { store, registry, level, operations, selection, upper } = session()
  const short = createWallNode({ parentId: level, start: [0, 0], end: [0.09, 0], height: 3 })
  const exact = createWallNode({ parentId: level, start: [0, 2], end: [0.1, 2], height: 3 })
  expect(store.addNodes([short, exact]).success).toBe(true)
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  expect(inspectNode(short, levels, operations)!.wallMove?.splitDisabledReason).toContain('10 cm')
  expect(operations.prepareSplit(before, short.id)).toBeUndefined()
  expect(inspectNode(exact, levels, operations)!.wallMove?.splitDisabledReason).toBeUndefined()
  const split = operations.prepareSplit(before, exact.id)!
  const middle = split.evaluate([0.05, 2], { mode: 'off', step: 0.5 }, 1)
  expect(middle.result.status).toBe('clear')
  /** 过期的菜单不得接管新会话 */
  function expectBlocked() {
    expect(operations.prepareWallMove(before, exact.id)).toBeUndefined()
    expect(operations.prepareWallCurve(before, exact.id)).toBeUndefined()
    expect(operations.prepareSplit(before, exact.id)).toBeUndefined()
    expect(split.commit(middle.candidate)).not.toBeNull()
  }
  selection.level = upper
  expectBlocked()
  selection.level = level
  expect(split.commit(middle.candidate)).toBeNull()
  const after = store.getState()
  expectBlocked()
  expect(store.getState()).toBe(after)
  expectHistoryRoundTrip(store, [before, after])
})

test.each([false, true])('C4 正式分支按端点分别滑动和拖角，反向存储 %s', /** reverse 改变端序，物理角 B 仍可拖动 */ (reverse) => {
  const { store, level, registry, operations } = session()
  const segments = [[0, 0, 6, 0], [0, 0, 3, 4], [3, 4, 4.5, 6], [3, 4, 6, 0]] as const
  const walls = segments.map(/** 每个区间保持独立 ID */ ([x, z, u, v]) =>
    createWallNode({ parentId: level, start: [x, z], end: [u, v], height: 3 }))
  const cb = walls[3]!
  if (reverse) [cb.start, cb.end] = [cb.end, cb.start]
  expect(store.addNodes(walls).success).toBe(true)
  const before = store.getState()
  const inspect = inspectNode(cb, getSceneLevels(before, registry, level), operations)!
  const sliding = reverse ? 'end' : 'start'
  const free = reverse ? 'start' : 'end'
  const drag = inspect.resize!
  expect(drag.startEndpoint(sliding, drag.end)).toBe(true)
  drag.cancel()
  expect(operations.commitWallJointMove(before, cb.id, sliding, [6, 8])).toBe(false)
  expect(drag.start('A', drag.end, 'move')).toBe(true)
  drag.cancel()
  expect(drag.startEndpoint(free, vi.fn())).toBe(true)
  drag.endEndpoint(null, false)
  expect(store.getState()).toBe(before)
  expect(operations.commitWallJointMove(before, cb.id, free, [6.5, 0])).toBe(true)
  const after = store.getState()
  expect(after.nodes[cb.id]![sliding]).toEqual([3, 4])
  expect(after.nodes[cb.id]![free]).toEqual([6.5, 0])
  expectHistoryRoundTrip(store, [before, after])
})

test.each([false, true])('C4 斜墙独立调厚、沿轴拖角和重开，墙身接入 %s', /** body 保留整条 AD，否则联动 AC、CD 两个正式端 */ (body) => {
  const { store, level, registry, operations } = session()
  /** id 为正式墙名，start 和 end 保留各墙原始方向 */
  function segment(id: string, start: WallNode['start'], end: WallNode['end']) {
    return { ...createWallNode({ parentId: level, start, end, height: 3 }), id }
  }
  const cb = segment('CB', [3, 4], [6, 0])
  const ab = segment('AB', [0, 0], cb.end)
  const sides = body ? [segment('AD', ab.start, [4.5, 6])]
    : [segment('AC', ab.start, cb.start), segment('CD', cb.start, [4.5, 6])]
  expect(store.addNodes([ab, cb, ...sides]).success).toBe(true)
  const before = store.getState()
  const notify = vi.fn()
  const stop = store.subscribe(notify)
  const resize = inspectNode(cb, getSceneLevels(before, registry, level), operations)!.resize!
  expect(resize.start('A', resize.end, 'resize')).toBe(true)
  resize.end(0.05)
  const thick = store.getState()
  expect(thick.nodes.CB!.thickness).toBeCloseTo(0.3)
  expect(operations.commitWallThickness(thick, 'CB', 0.237)).toBe(true)
  const exact = store.getState()
  expect(exact.nodes.CB).toEqual({ ...cb, thickness: 0.237 })
  for (const side of [ab, ...sides]) expect(exact.nodes[side.id]).toBe(before.nodes[side.id])
  for (const point of [[4.5, 6], [4.499, 5.999], [6, 8], [0, 0], [3.4, 3.7]] as const)
    expect(operations.commitWallJointMove(exact, 'CB', 'start', point)).toBe(false)
  expect(notify).toHaveBeenCalledTimes(2)
  const drag = inspectNode(exact.nodes.CB!, getSceneLevels(exact, registry, level), operations)!.resize!
  expect(drag.startEndpoint('start', drag.end)).toBe(true)
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', /** callback 模拟两侧共享的预览帧 */ (callback: () => void) => setTimeout(callback, 16))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  try {
    drag.moveEndpoint(/** 偏离贯通轴的指针投影到 (3.15,4.2) */ () => [3.55, 3.9], true)
    vi.advanceTimersByTime(16)
    expect(store.getState()).toBe(exact)
    const previews = [drag.getSnapshot(), ...sides.map(/** side 订阅同批候选 */ (side) => drag.related!.get(side.id)!.getSnapshot())]
    drag.endEndpoint([3.55, 3.9], true)
    const moved = store.getState()
    expect(notify).toHaveBeenCalledTimes(3)
    stop()
    expect(moved.nodes.CB!.start).toEqual([expect.closeTo(3.15, 10), expect.closeTo(4.2, 10)])
    expect(moved.nodes.AB).toBe(before.nodes.AB)
    if (body) expect(moved.nodes.AD).toBe(before.nodes.AD)
    else {
      expect(moved.nodes.AC).toEqual({ ...sides[0], end: moved.nodes.CB!.start })
      expect(moved.nodes.CD).toEqual({ ...sides[1], start: moved.nodes.CB!.start })
    }
    for (const preview of previews) {
      expect(preview.node).toEqual(moved.nodes[preview.node.id])
      expect('footprint' in preview && preview.footprint).toEqual(getFloorContext(moved, registry).footprints.get(preview.node.id))
    }
    expectHistoryRoundTrip(store, [before, thick, exact, moved])
    const restored = openSceneFile(serializeSceneFile(moved), registry)
    const commands = createEditorOperations(restored, registry, /** 保留原工作层 */ () => level)
    expect(commands.commitWallJointMove(restored.getState(), 'CB', 'end', [6.5, 0])).toBe(true)
    expect(restored.getState().nodes.CB!.start).toEqual(moved.nodes.CB!.start)
  } finally {
    stop()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

test('C2 对角线推移受限仍可调厚，提交和历史不改变四条外墙', /** 四周转角锁定，保留独立的厚度与弧度入口 */ () => {
  const { store, level, registry, operations } = session()
  addLegacyRectangle(store, level, [0, 0], [6, 4])
  const diagonal = createWallNode({ parentId: level, start: [0, 0], end: [6, 4], height: 4 })
  expect(store.addNode(diagonal).success).toBe(true)
  const before = store.getState()
  const id = diagonal.id
  const inspect = inspectNode(before.nodes[id]!, getSceneLevels(before, registry, level), operations)!
  expect(inspect.wallMove?.disabledReason).toContain('转角锁定')
  expect(inspect.resize!.start('A', vi.fn(), 'move')).toBe(false)
  expect(operations.commitWallCornerMove(before, id, 0.24)).toBe(false)
  expect(operations.prepareWallMove(before, id)).toBeUndefined()
  expect(inspect.wallMove?.curveDisabledReason).toBeUndefined()
  expect(operations.prepareWallCurve(before, id)).toBeDefined()
  expect(inspect.resize!.start('A', vi.fn())).toBe(true)
  inspect.resize!.end()
  expect(store.getState()).toBe(before)
  expect(operations.commitWallThickness(before, id, 0.237)).toBe(true)
  const after = store.getState()
  expect(after.nodes[id]!.thickness).toBe(0.237)
  for (const other of Object.keys(before.nodes))
    if (other !== id) expect(after.nodes[other]).toBe(before.nodes[other])
  expectHistoryRoundTrip(store, [before, after])
})

test.each([
  [0.1, 0.05, 0.02],
  [0.16, 0.08, 0.02],
  [0.1, 0, 0.2],
  [0.15, 0, 0.2],
  [0.23, 0, 0.2],
])('C2 长 %s m 墙在 %s m 接墙后无有效切点', /** length 是原墙长度，x 是接点位置，thickness 为两墙厚度 */ (length, x, thickness) => {
  const { store, registry, level, operations } = session()
  const main = createWallNode({ parentId: level, start: [0, 0], end: [length, 0], height: 3, thickness })
  const side = createWallNode({ parentId: level, start: [x, 0], end: [x, 1], height: 3, thickness })
  expect(store.addNodes([main, side]).success).toBe(true)
  const before = store.getState()
  const info = inspectNode(main, getSceneLevels(before, registry, level), operations)!
  expect(info.wallMove?.splitDisabledReason).toBeTruthy()
  expect(operations.prepareSplit(before, main.id)).toBeUndefined()
  expect(store.getState()).toBe(before)
})

test('C2 中点被墙身接点占用时保留其他合法切点', /** 同侧剩余区间足够，不能只用中点试切 */ () => {
  const { store, registry, level, operations } = session()
  const main = createWallNode({ parentId: level, start: [0, 0], end: [2, 0], height: 3 })
  const side = createWallNode({ parentId: level, start: [1, 0], end: [1, 1], height: 3 })
  expect(store.addNodes([main, side]).success).toBe(true)
  const before = store.getState()
  const info = inspectNode(main, getSceneLevels(before, registry, level), operations)!
  expect(info.wallMove?.splitDisabledReason).toBeUndefined()
  const edit = operations.prepareSplit(before, main.id)!
  expect(edit.evaluate([1, 0], { mode: 'off', step: 0.5 }, 1).result.status).toBe('invalid')
  expect(edit.evaluate([0.5, 0], { mode: 'off', step: 0.5 }, 1).result.status).toBe('clear')
})

test('C2 垂直接角占满半弦时不开放改弯，较长相邻墙仍可改弯', /** 只限制接缝无法留在近半弧的短墙 */ () => {
  const { store, registry, level, operations } = session()
  const short = createWallNode({ parentId: level, start: [0, 0], end: [0.1, 0], height: 3 })
  const long = createWallNode({ parentId: level, start: [0, 0], end: [0, 1], height: 3 })
  expect(store.addNodes([short, long]).success).toBe(true)
  const before = store.getState()
  const levels = getSceneLevels(before, registry, level)
  const info = inspectNode(short, levels, operations)!
  expect(info.wallMove?.curveDisabledReason).toContain('半弦')
  expect(info.editor).toBeUndefined()
  expect(operations.prepareWallCurve(before, short.id)).toBeUndefined()
  expect(operations.commitWallCurve(before, short.id, 0.01)).toBe(false)
  expect(operations.prepareWallCurve(before, long.id)).toBeDefined()
  expect(store.getState()).toBe(before)
})

test('C2 直角短墙允许偏心切割，切后墙角保留原位置', /** 26 cm 的墙在远端保留 5 cm，靠接角端保留 21 cm */ () => {
  const { store, registry, level, operations } = session()
  const main = createWallNode({ parentId: level, start: [0, 0], end: [0.26, 0], height: 3 })
  const side = createWallNode({ parentId: level, start: [0, 0], end: [0, 1], height: 3 })
  expect(store.addNodes([main, side]).success).toBe(true)
  const before = store.getState()
  expect(inspectNode(main, getSceneLevels(before, registry, level), operations)!.wallMove?.splitDisabledReason).toBeUndefined()
  const edit = operations.prepareSplit(before, main.id)!
  expect(edit.evaluate([0.13, 0], { mode: 'off', step: 0.5 }, 1).result.status).toBe('invalid')
  const allowed = edit.evaluate([0.21, 0], { mode: 'off', step: 0.5 }, 1)
  expect(allowed.result.status).toBe('clear')
  expect(edit.commit(allowed.candidate)).toBeNull()
  expectHistoryRoundTrip(store, [before, store.getState()])
})

test.each([false, true])('C3 斜墙沿贯通轴推移，墙身接入 %s', /** body 区分临时墙身接点与两个正式 ID */ (body) => {
  for (const angle of [0, 0.41]) for (const reverse of [false, true]) {
    const { store, level, registry, operations } = session()
    /** x、z 为原始楼层坐标，整体旋转后平移到场地中部 */
    function point(x: number, z: number): [number, number] {
      return [x * Math.cos(angle) - z * Math.sin(angle) - 3, x * Math.sin(angle) + z * Math.cos(angle) - 3]
    }
    /** id 为正式墙名，from、to 是未反向的首尾端 */
    function segment(id: string, from: WallNode['start'], to: WallNode['end']) {
      return { ...createWallNode({ parentId: level, start: reverse ? to : from, end: reverse ? from : to, height: 3 }), id }
    }
    const a = point(0, 0), b = point(6, 0), c = point(3, 4), d = point(4.5, 6)
    const sides = body ? [segment('AD', a, d)] : [segment('AC', a, c), segment('CD', c, d)]
    const walls = [segment('CB', c, b), segment('AB', a, b), ...sides]
    expect(store.addNodes(reverse ? walls.reverse() : walls).success).toBe(true)
    const before = store.getState()
    const notify = vi.fn()
    const stop = store.subscribe(notify)
    const drag = inspectNode(before.nodes.CB!, getSceneLevels(before, registry, level), operations)!.resize!
    expect(drag.start('A', drag.end, 'move')).toBe(true)
    drag.cancel()
    const sign = reverse ? -1 : 1
    for (const distance of [0, -4.8, 2.399, 2.4, 2.5, -5]) {
      expect(operations.commitWallCornerMove(before, 'CB', sign * distance)).toBe(false)
      expect(store.getState()).toBe(before)
    }
    expect(notify).not.toHaveBeenCalled()
    expect(operations.commitWallCornerMove(before, 'CB', 0.24 * sign)).toBe(true)
    expect(notify).toHaveBeenCalledTimes(1)
    stop()
    const after = store.getState()
    const start = reverse ? 'end' : 'start', end = reverse ? 'start' : 'end'
    const cb = after.nodes.CB as WallNode
    const ab = after.nodes.AB as WallNode
    expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
    expect(ab[start]).toEqual(a)
    expect(ab[end]).toEqual(cb[end])
    for (const axis of [0, 1] as const) {
      expect(cb[start][axis]).toBeCloseTo(point(3.15, 4.2)[axis], 10)
      expect(cb[end][axis]).toBeCloseTo(point(6.3, 0)[axis], 10)
    }
    if (body) expect(after.nodes.AD).toBe(before.nodes.AD)
    else {
      expect(after.nodes.AC![start]).toEqual(a)
      expect(after.nodes.AC![end]).toEqual(cb[start])
      expect(after.nodes.CD![start]).toEqual(cb[start])
      expect(after.nodes.CD![end]).toEqual(d)
    }
    expectHistoryRoundTrip(store, [before, after])
    const restored = openSceneFile(serializeSceneFile(after), registry)
    const commands = createEditorOperations(restored, registry, /** 仍在原楼层 */ () => level)
    expect(commands.commitWallCornerMove(restored.getState(), 'CB', -0.24 * sign)).toBe(true)
    for (const axis of [0, 1] as const)
      expect((restored.getState().nodes.CB as WallNode)[start][axis]).toBeCloseTo(c[axis], 10)
  }
})

test('C5 共线续接拉直后可恢复原弓高，另一段保留原身份', /** 两墙反向共用同一起点 */ () => {
  const { level, store, operations } = session()
  const wall = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [4, 0], curveOffset: 0.2 })
  const side = createWallNode({ parentId: level, height: 3, start: [0, 0], end: [-4, 0] })
  expect(store.addNodes([wall, side]).success).toBe(true)
  const before = store.getState()
  for (const offset of [0, -0.2, 0, 0.2]) {
    expect(operations.commitWallCurve(store.getState(), wall.id, offset)).toBe(true)
    expect(store.getState().nodes[side.id]).toBe(before.nodes[side.id])
  }
  expect(store.getState().nodes).toEqual(before.nodes)
})

test.each(['普通', '分段', '墙身', '凹口'])('C5 %s 固定端斜墙双向改弯、拉直与重开', /** kind 区分同一斜墙的接角范围 */ (kind) => {
  const outlines = new Map<number, readonly (readonly number[])[]>()
  for (const reverse of [false, true]) {
    const { level, registry, store, operations } = session()
    /** id 为原墙编号，start 和 end 是楼层轴端，反转时同时交换端序 */
    function segment(id: string, start: WallNode['start'], end: WallNode['end']) {
      return { ...createWallNode({ parentId: level, start: reverse ? end : start, end: reverse ? start : end, height: 3 }), id }
    }
    const cb = segment('CB', [3, 4], [6, 0])
    const sides = [segment('AB', [0, 0], [6, 0])]
    if (kind === '墙身') sides.push(segment('AD', [0, 0], [4.5, 6]))
    else if (kind === '凹口') sides.push(
      segment('AE', [0, 0], [0, 5]), segment('EF', [0, 5], [1, 5]),
      segment('FG', [1, 5], [1, 3]), segment('GC', [1, 3], [3, 4]))
    else {
      sides.push(segment('AC', [0, 0], [3, 4]))
      if (kind === '分段') sides.push(segment('CD', [3, 4], [4.5, 6]))
    }
    expect(store.addNodes(reverse ? [...sides, cb] : [cb, ...sides]).success).toBe(true)
    const steps = [store.getState()]
    const notify = vi.fn()
    const stop = store.subscribe(notify)
    for (const value of [0.2, -0.2, 0]) {
      const before = store.getState()
      const edit = operations.prepareWallCurve(before, cb.id)
      expect(edit).toBeDefined()
      const offset = reverse && value ? -value : value
      const draft = edit!.shape.numeric.evaluate(offset)
      expect(draft.result.status).toBe('clear')
      expect(store.getState()).toBe(before)
      expect(edit!.commit(draft.candidate)).toBeNull()
      expect(notify).toHaveBeenCalledTimes(steps.length)
      const after = store.getState()
      expect(after.nodes.CB).toEqual({ ...cb, curveOffset: offset })
      expect(Object.keys(after.nodes)).toEqual(Object.keys(before.nodes))
      const restored = openSceneFile(serializeSceneFile(after), registry)
      const plans = getFloorContext(restored.getState(), registry).footprints
      for (const side of sides) {
        expect(after.nodes[side.id]).toBe(before.nodes[side.id])
        const preview = draft.related?.find(/** 只替换真正受影响的轮廓 */ (item) => item.node.id === side.id)
        expect(preview?.footprint ?? getFloorContext(before, registry).footprints.get(side.id)).toEqual(plans.get(side.id))
      }
      expect(draft.result).toMatchObject({ volume: { footprint: plans.get(cb.id) } })
      expect(!!plans.get(cb.id)?.arcBand).toBe(!!value)
      if (value) {
        const arc = plans.get(cb.id)!
        const [x, z] = arc.arcBand!.midpoint
        expect(intersectArcBand(arc.arcBand!, 3, [x, 4, z], [0, -1, 0])).toBe(1)
        expect(intersectArcBand(arc.arcBand!, 3, [4.5, 4, 2], [0, -1, 0])).toBeNull()
        if (!reverse) outlines.set(value, arc.outer)
        else {
          const forward = outlines.get(value)!
          expect(arc.outer).toHaveLength(forward.length)
          for (const [i, point] of arc.outer.entries()) {
            const other = forward[(i + forward.length / 2) % forward.length]!
            expect(point[0]).toBeCloseTo(other[0]!, 10)
            expect(point[1]).toBeCloseTo(other[1]!, 10)
          }
        }
      }
      steps.push(after)
    }
    stop()
    expectHistoryRoundTrip(store, steps)
  }
})

test('C5 分支斜墙改弯时阻挡邻墙新尖角，接缝退化后仍能反向编辑', /** 小障碍只进入 AB 增长的端角，原墙留有净空 */ () => {
  const { level, store, registry, operations } = session()
  const cb = createWallNode({ parentId: level, start: [3, 4], end: [6, 0], height: 3 })
  const ab = createWallNode({ parentId: level, start: [0, 0], end: cb.end, height: 3 })
  const ac = createWallNode({ parentId: level, start: ab.start, end: cb.start, height: 3 })
  const cd = createWallNode({ parentId: level, start: cb.start, end: [4.5, 6], height: 3 })
  const block = createBlockNode({ parentId: level, position: [6.219, 0, -0.092], size: [0.005, 0.3, 0.005] })
  expect(store.addNodes([ab, ac, cd, cb]).success).toBe(true)
  expect(checkFloorPlacement(block, store.getState(), registry).status).toBe('clear')
  expect(store.addNode(block).success).toBe(true)
  const before = store.getState()
  const edit = operations.prepareWallCurve(before, cb.id)!
  expect(edit.shape.numeric.evaluate(1).result.status).toBe('invalid')
  expect(edit.shape.numeric.evaluate(0.2).result).toMatchObject({ status: 'conflict', nodeId: block.id })
  expect(operations.commitWallCurve(before, cb.id, 0.2)).toBe(false)
  expect(store.getState()).toBe(before)
  expect(operations.commitWallCurve(before, cb.id, -0.2)).toBe(true)
  expect(store.getState().nodes[block.id]).toBe(before.nodes[block.id])
})

test.each(['block', 'wall'])('C5 空弦上的 %s 阻止斜墙拉直，不改变历史', /** kind 区分体积占用和新增墙身接点 */ (kind) => {
  const { level, store, operations } = session()
  const cb = createWallNode({ parentId: level, start: [3, 4], end: [6, 0], height: 3 })
  const ab = createWallNode({ parentId: level, start: [0, 0], end: cb.end, height: 3 })
  const ad = createWallNode({ parentId: level, start: ab.start, end: [4.5, 6], height: 3 })
  expect(store.addNodes([cb, ad, ab]).success).toBe(true)
  expect(operations.commitWallCurve(store.getState(), cb.id, -0.5)).toBe(true)
  const obstacle = kind === 'block'
    ? createBlockNode({ parentId: level, position: [4.5, 0, 2], size: [0.1, 1, 0.1] })
    : createWallNode({ parentId: level, start: [4.5, 2], end: [4.1, 1.7], height: 3 })
  expect(store.addNode(obstacle).success).toBe(true)
  const before = store.getState()
  const notify = vi.fn()
  const stop = store.subscribe(notify)
  const edit = operations.prepareWallCurve(before, cb.id)!
  expect(edit.shape.numeric.evaluate(0).result.status).toBe(kind === 'block' ? 'conflict' : 'invalid')
  expect(operations.commitWallCurve(before, cb.id, 0)).toBe(false)
  expect(store.getState()).toBe(before)
  expect(notify).not.toHaveBeenCalled()
  stop()
  expect(operations.commitWallCurve(before, cb.id, -0.4)).toBe(true)
})

test.each([-0.5, 0, 0.5])('C3 C5 双矩形下方外墙横坐标 %s，固定下方直墙或弧墙', /** x 取外凸、齐平和内收 */ (x) => {
  for (const curveOffset of [0, 0.4]) {
    const { store, level, operations, registry } = session()
    /** id 为原墙身份，start、end 为楼层轴端，弓高只属于 GH */
    function segment(id: string, start: WallNode['start'], end: WallNode['end']) {
      return { ...createWallNode({ parentId: level, height: 3, start, end, curveOffset: id === 'GH' ? curveOffset : 0 }), id }
    }
    const walls = [
      segment('AB',[0,-3],[4,-3]),segment('AC',[0,-3],[0,0]),segment('BD',[4,-3],[4,0]),
      segment('CD',[Math.max(0,x),0],[4,0]),segment('GH',[x,0],[x,3]),
      segment('DF',[4,0],[4,3]),segment('HF',[x,3],[4,3]),
    ]
    if (x) walls.push(segment('link',[Math.min(0,x),0],[Math.max(0,x),0]))
    expect(store.addNodes(walls).success).toBe(true)
    const before = store.getState()
    /* C6 在同一组外凸、齐平与内收场景复验提交、撤销和重开，GH 不参与上方的切割 */
    const cut = operations.prepareSplit(before, 'AB')!
    expect(cut.commit({ ...cut.node, cuts: [2] })).toBeNull()
    const divided = store.getState()
    expect(divided.nodes.AB).toMatchObject({ end: [2, -3] })
    expect(divided.nodes.GH).toBe(before.nodes.GH)
    const tail = Object.keys(divided.nodes).find(/** 原终点属于后段 */ (id) => !before.nodes[id])!
    const file = openSceneFile(serializeSceneFile(divided), registry)
    const commands = createEditorOperations(file, registry, /** 复用首层 */ () => level)
    expect(commands.commitWallMerge(file.getState(), ['AB', tail])).toBeNull()
    expect(file.getState()).toEqual(before)
    expect(store.undo()).toBe(true)
    /* C5 下方弧段与上方外墙、共墙可分别调整弓高，固定下框的正式节点 */
    for (const id of ['AB', 'AC', 'CD']) for (const offset of [0.2, -0.2]) {
      const edit = operations.prepareWallCurve(before, id)!
      expect(edit, id).toBeDefined()
      const draft = edit.shape.numeric.evaluate(offset)
      expect(draft.result.status, id).toBe('clear')
      expect(edit.commit(draft.candidate)).toBeNull()
      const bent = store.getState()
      const plans = getFloorContext(bent, registry).footprints
      if (curveOffset && x === 0 && id !== 'AB' && 'footprints' in draft.result)
        expect(draft.result.footprints?.get('HF')).toEqual(plans.get('HF'))
      for (const side of walls) {
        if (side.id === id) continue
        expect(bent.nodes[side.id]).toBe(before.nodes[side.id])
        const preview = draft.related?.find(/** 仅替换收到轮廓的墙 */ (item) => item.node.id === side.id)
        expect((preview?.footprint ?? getFloorContext(before, registry).footprints.get(side.id))?.outer).toEqual(plans.get(side.id)?.outer)
      }
      expect(operations.commitWallCurve(bent, id, 0), id).toBe(true)
      expect(store.undo() && store.undo()).toBe(true)
    }
    /* C4 两个公共角分别复验，远处弧段和另一端的邻墙不随抓取点偏移 */
    for (const key of ['start', 'end'] as const) {
      const point = [key === 'start' ? 0.05 : 4.05, -2.95] as const
      expect(operations.commitWallJointMove(before, 'AB', key, point)).toBe(true)
      const moved = store.getState()
      expect(moved.nodes.AB![key]).toEqual(point)
      expect(moved.nodes[key === 'start' ? 'AC' : 'BD']!.start).toEqual(point)
      for (const node of walls.slice(1))
        if (node.id !== (key === 'start' ? 'AC' : 'BD')) expect(moved.nodes[node.id]).toBe(before.nodes[node.id])
      expect(store.undo()).toBe(true)
    }
    for (const distance of [3, 3.5, 2.9]) expect(operations.commitWallCornerMove(before, 'AB', distance)).toBe(false)
    expect(store.getState()).toBe(before)
    expect(operations.commitWallCornerMove(before, 'AB', -0.5)).toBe(true)
    const after = store.getState()
    expect(after.nodes.AB).toMatchObject({ start: [0,-3.5], end: [4,-3.5] })
    expect(after.nodes.AC).toMatchObject({ start: [0,-3.5], end: [0,0] })
    expect(after.nodes.BD).toMatchObject({ start: [4,-3.5], end: [4,0] })
    for (const side of walls.slice(3)) expect(after.nodes[side.id]).toBe(before.nodes[side.id])
    expectHistoryRoundTrip(store,[before,after])
    expect(operations.commitWallCornerMove(after,'AB',1)).toBe(true)
    if (x !== 0) {
      const current = store.getState()
      /* 错台保留短墙时，滑动 C 不改变固定的 G，也不应受 GH 弓高影响 */
      expect(operations.commitWallCornerMove(current, 'AC', 0.15)).toBe(true)
      expect(store.getState().nodes.GH).toBe(current.nodes.GH)
      expect(store.getState().nodes.link).toBeDefined()
    }
  }
})
