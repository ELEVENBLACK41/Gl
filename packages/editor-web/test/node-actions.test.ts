/** 验证动作插件隔离、模式、卸载和单一视口归属 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { expect, test, vi } from 'vitest'
import {
  createNodeActionRegistry,
  type NodeAction,
  resolveActionView,
} from '../src/selection/node-actions'

type Context = { node: { type: string; id: string } }
const wall = { node: { type: 'wall', id: 'w' } }
const block = { node: { type: 'block', id: 'b' } }

/* id 表示测试按钮，run 记录实际执行 */
function action(id: string, run: () => void = vi.fn()): NodeAction {
  return { id, label: id, icon: id, run }
}

/* 验证相同类型可以有多个贡献，通用动作和网格动作互斥 */
test('按类型、模式和顺序组装，执行时使用本轮目标', () => {
  const registry = createNodeActionRegistry<Context>()
  const perform = vi.fn()
  registry.register({
    id: 'common',
    order: 20,
    /* node 在选择变化时重新绑定 */ actions: ({ node }) => [
      action('inspect', /* 记录目标 ID */ () => perform(node.id)),
    ],
  })
  registry.register({
    id: 'owner',
    type: 'block',
    policy: { splitView: '3d' },
    actions: /* 对象入口 */ () => [action('edit')],
  })
  registry.register({
    id: 'extra',
    type: 'block',
    order: 10,
    actions: /* 附加操作 */ () => [action('paint')],
  })
  registry.register({
    id: 'mesh-only',
    type: 'block',
    modes: ['mesh'],
    actions: /* 网格独占操作 */ () => [action('finish')],
  })
  expect(registry.resolve(block).actions.map(/* 读取显示次序 */ (item) => item.id)).toEqual([
    'edit',
    'paint',
    'inspect',
  ])
  expect(registry.resolve(block, 'mesh').actions).toMatchObject([{ id: 'finish' }])
  expect(registry.resolve(wall).actions).toHaveLength(1)
  registry.resolve(wall).actions[0]!.run()
  expect(perform).toHaveBeenCalledWith('w')
})

/* 插件安装和卸载只影响当前实例，重复释放旧插件不能误删新实例 */
test('选择策略可关闭通用菜单，卸载后恢复，订阅可清理', () => {
  const registry = createNodeActionRegistry<Context>()
  const changed = vi.fn()
  const stop = registry.subscribe(changed)
  registry.register({ id: 'default', actions: /* 通用操作 */ () => [action('move')] })
  const plugin = {
    id: 'custom',
    type: 'block',
    policy: { inheritActions: false },
    actions: /* 关闭默认菜单 */ () => [],
  }
  const remove = registry.register(plugin)
  expect(registry.resolve(block).actions).toEqual([])
  expect(registry.resolve(wall).actions).toHaveLength(1)
  expect(createNodeActionRegistry<Context>().resolve(wall).actions).toEqual([])
  remove()
  expect(registry.resolve(block).actions).toHaveLength(1)
  stop()
  registry.register(plugin)
  remove()
  expect(registry.resolve(block).actions).toEqual([])
  expect(changed).toHaveBeenCalledTimes(3)
  expect(registry.getSnapshot()).toBe(4)
})

/* 冲突必须明确报告，不能静默覆盖同一构件的动作 */
test('拒绝重复插件、冲突策略和同一菜单中的重复动作', () => {
  const registry = createNodeActionRegistry<Context>()
  const plugin = {
    id: 'owner',
    type: 'block',
    policy: {},
    actions: /* 固定动作 */ () => [action('edit')],
  }
  registry.register(plugin)
  expect(/* ID 重复 */ () => registry.register(plugin)).toThrow('重复的操作插件')
  expect(/* 策略重复 */ () => registry.register({ ...plugin, id: 'second' })).toThrow(
    '重复的选择策略',
  )
  const remove = registry.register({ ...plugin, id: 'duplicate', policy: undefined })
  expect(/* 动作重复 */ () => registry.resolve(block)).toThrow('重复的节点动作')
  remove()
  expect(registry.resolve(block).actions).toHaveLength(1)
})

/** 单视口只用当前侧，分屏优先插件指定的视口，未指定或 active 跟随鼠标 */
test('按分屏偏好、当前侧、可用锚点和按钮权限解析唯一菜单', () => {
  const menu = {
    views: ['2d', '3d'] as const,
    actions: [action('move'), { ...action('edit'), openView: '3d' as const }],
  }
  expect(resolveActionView(menu, '2d')?.view).toBe('2d')
  expect(resolveActionView(menu, '3d')?.view).toBe('3d')
  const specific = { ...menu, splitView: '3d' as const }
  expect(resolveActionView(specific, '2d')?.view).toBe('3d')
  expect(resolveActionView({ ...menu, splitView: '2d' }, '3d')?.view).toBe('2d')
  expect(resolveActionView({ ...menu, splitView: 'active' }, '2d')?.view).toBe('2d')
  expect(resolveActionView({ ...menu, splitView: 'active' }, '3d')?.view).toBe('3d')
  expect(resolveActionView(specific, undefined)?.view).toBe('3d')
  expect(resolveActionView(specific, '3d', '2d')?.view).toBe('2d')
  expect(resolveActionView({ ...specific, views: ['2d'] }, '3d')?.actions).toHaveLength(1)
  const mesh = { ...menu, actions: [{ ...action('face'), views: ['3d'] as const }] }
  expect(resolveActionView(mesh, '2d')?.view).toBe('3d')
  const flat = { ...specific, actions: [{ ...action('curve'), views: ['2d'] as const }] }
  expect(resolveActionView(flat, '3d')?.view).toBe('2d')
  expect(resolveActionView(mesh, '2d', '2d')).toBeUndefined()
  expect(resolveActionView({ ...menu, actions: [] }, '2d')).toBeUndefined()
})
