/** 验证双视口共用草稿与历史、正式墙拾取、遮挡和 Box 贴墙摆放 */
/* 最后修改时间：2026-12-30；Edit By 性感蟑螂-Sliye */

import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'

/** page 下载已确认的 Block，验证文件失败、取消与替换会话的历史边界 */
test('H5 导出不含摆放草稿，导入失败或取消保留重做，成功后可继续编辑', async ({ page }) => {
  await page.goto('/editor')
  const split = page.getByRole('button', { name: 'Split' })
  await split.click()
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const blocks = plan.locator('[data-plan-node-id^="box_"]')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '重做', exact: true })
  await tool.click()
  await plan.click({ position: { x: 248, y: 450 } })
  const id = (await blocks.getAttribute('data-plan-node-id'))!
  await tool.click()
  const save = page.getByRole('button', { name: '导出 JSON' })
  await save.focus()
  await plan.hover({ position: { x: 248, y: 300 } })
  const preview = plan.locator('[data-plan-placement-preview]')
  await expect(preview).toBeVisible()
  const download = page.waitForEvent('download')
  await save.press('Enter')
  const file = await download
  await expect(preview).toBeVisible()
  expect(file.suggestedFilename()).toBe('gl-scene.json')
  const buffer = await readFile(await file.path())
  const data = JSON.parse(buffer.toString())
  expect(data.schemaVersion).toBe(3)
  expect(
    Object.keys(data.nodes).filter(/** key 是节点 ID */ (key) => key.startsWith('box_')),
  ).toEqual([id])
  await page.keyboard.press('Escape')
  await undo.click()
  await expect(blocks).toHaveCount(0)
  const load = page.getByRole('button', { name: '导入 JSON' })
  /** contents 模拟从文件选择器打开同名文件 */
  async function choose(contents: Buffer) {
    const chooser = page.waitForEvent('filechooser')
    await load.click()
    await (await chooser).setFiles({
      name: 'gl-scene.json',
      mimeType: 'application/json',
      buffer: contents,
    })
  }
  const alert = page.getByRole('region', { name: '场景文件' }).getByRole('alert')
  for (const [text, message] of [
    ['{', 'JSON 格式错误'],
    [JSON.stringify({ ...data, schemaVersion: 4 }), '版本不受支持'],
    [
      JSON.stringify({
        ...data,
        schemaVersion: 1,
        nodes: { ...data.nodes, wall_old: { type: 'architecture:wall', curveOffset: 0.5 } },
      }),
      'nodes.wall_old.curveOffset',
    ],
    [
      JSON.stringify({
        ...data,
        nodes: { ...data.nodes, [id]: { ...data.nodes[id], type: 'unknown' } },
      }),
      '未注册',
    ],
  ] as const) {
    await choose(Buffer.from(text))
    await expect(alert).toContainText(message)
    await expect(blocks).toHaveCount(0)
    await expect(redo).toBeEnabled()
  }
  page.once('dialog', /** dialog 是替换场景确认框 */ (dialog) => dialog.dismiss())
  await choose(buffer)
  await expect(load).toBeEnabled()
  await expect(blocks).toHaveCount(0)
  await expect(redo).toBeEnabled()
  page.once('dialog', /** dialog 确认替换为导出的场景 */ (dialog) => dialog.accept())
  await choose(buffer)
  await expect(redo).toBeDisabled()
  await expect(undo).toBeDisabled()
  if (!(await plan.isVisible())) await split.click()
  await expect(blocks).toHaveAttribute('data-plan-node-id', id)
  await blocks.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const mesh = page.getByRole('group', { name: '网格操作' })
  await expect(mesh).toBeVisible()
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  const bounds = (await canvas.boundingBox())!
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 - 21)
  await expect(mesh).toHaveAttribute('data-mesh-selected', 'top')
  page.once('dialog', /** dialog 再次导入同一份文件 */ (dialog) => dialog.accept())
  await choose(buffer)
  await expect(mesh).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑网格' })).toHaveCount(0)
})

/** page 经 H5 打开独立弧墙，核对两个视口的选中身份、空弦和再次导出 */
test('S3-5b 真实弧墙在双视口命中同一 ID，空弦不选墙', async ({ page }) => {
  await page.goto('/editor')
  const save = page.getByRole('button', { name: '导出 JSON' })
  /** 只读取编辑器实际下载的文件 */
  async function download() {
    const pending = page.waitForEvent('download')
    await save.click()
    return JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  }
  const data = await download()
  const parentId = Object.keys(data.nodes).find(
    /** id 指向默认首层 */ (id) =>
      data.nodes[id].type === 'architecture:level' && data.nodes[id].elevation === 0,
  )
  const wall = {
    id: 'wall_arc',
    type: 'architecture:wall',
    parentId,
    start: [-3, 0],
    end: [3, 0],
    curveOffset: 1,
    thickness: 0.2,
    height: 4,
    label: '外墙',
  }
  data.nodes[wall.id] = wall
  const shallow = {
    ...wall,
    id: 'wall_shallow',
    start: [-2, -3],
    end: [2, -3],
    height: 0.5,
    curveOffset: 1e-50,
  }
  data.nodes[shallow.id] = shallow
  page.once('dialog', /** dialog 确认替换默认场景 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  await (await chooser).setFiles({
    name: 'arc.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
  const plan = page.getByRole('group', { name: '场地平面图' })
  if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
  const target = plan.locator('[data-plan-node-id="wall_arc"]')
  const path = target.locator('path')
  await expect(path).toHaveAttribute('d', /A/)
  const thin = plan.locator('[data-plan-node-id="wall_shallow"] path')
  expect(await thin.evaluate(
    /** element 为极浅弧墙，真实路径必须覆盖弧中点 */
    (element) => (element as SVGPathElement).isPointInFill(new DOMPoint(0, -3)),
  )).toBe(true)
  /** z 是弦中点或弧中点的楼层坐标，按当前 SVG 投影点击 */
  async function clickPlan(z: number) {
    const point = await path.evaluate(
      /** element 提供楼层到屏幕的变换，depth 为楼层 Z */
      (element, depth) => {
        const matrix = (element as SVGPathElement).getScreenCTM()!
        const { x, y } = new DOMPoint(0, depth).matrixTransform(matrix)
        return { x, y }
      },
      z,
    )
    await page.mouse.click(point.x, point.y)
  }
  await clickPlan(-1)
  await expect(target).toHaveAttribute('stroke-width', '3')
  await clickPlan(0)
  await expect(target).toHaveAttribute('stroke-width', '1.5')
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await canvas.click({ position: { x: 245, y: 375 } })
  await expect(target).toHaveAttribute('stroke-width', '3')
  await expect(plan.locator('[data-wall-selection]')).toHaveAttribute('data-wall-selection', wall.id)
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  await expect(plan.locator('[data-move-face]')).toHaveCount(2)
  await expect(plan.locator('[data-edit-endpoint]')).toHaveCount(2)
  const scene = page.getByLabel('3D 视图')
  const menu = scene.getByRole('group', { name: '构件操作' })
  await expect(menu.getByRole('button', { name: '移动', exact: true })).toBeVisible()
  await expect(menu.getByRole('button', { name: '弧度', exact: true })).toBeVisible()
  const info = scene.locator('[data-inspector-node-id]')
  await expect(info).toContainText('墙面净长')
  await expect(info).toContainText('弧度')
  await expect(info).toContainText('1.287 rad')
  await expect(info).toContainText('6.31 m')
  await expect(info).toContainText('6.56 m')
  const saved = await download()
  expect(saved.schemaVersion).toBe(3)
  expect(saved.nodes[wall.id]).toEqual(wall)
  expect(saved.nodes[shallow.id]).toEqual(shallow)
})

/** page 验证剪刀入口、滚轮等分、取消与两侧墙面确认，切线不能抢占拾取 */
test('S3-A9-6 墙菜单手动切割与滚轮等分', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  const paths = plan.locator('[data-plan-node-id] path')
  const cuts = plan.locator('[data-wall-cut]')
  const labels = scene.locator('[data-wall-cut-label]')
  const split = page.getByRole('button', { name: '切割墙体', exact: true })
  await plan.click({ position: { x: 200, y: 450 } })
  await split.click()
  await expect(cuts).toHaveCount(1)
  await expect(labels).toHaveCount(2)
  const before = await paths.boundingBox()
  await plan.hover({ position: { x: 212, y: 450 } })
  await expect(cuts).toHaveAttribute('data-wall-cut', '2')
  await page.mouse.wheel(0, -60)
  await expect(cuts).toHaveCount(2)
  await expect(labels).toHaveText('2.000 m × 3')
  await page.mouse.wheel(0, -60)
  await expect(cuts).toHaveCount(3)
  await page.mouse.wheel(0, 60)
  await expect(cuts).toHaveCount(2)
  await plan.hover({ position: { x: 283, y: 450 } })
  await page.mouse.wheel(0, 60)
  await expect(cuts).toHaveAttribute('data-wall-cut', '4')
  for (let count = 2; count <= 12; count++) {
    await page.mouse.wheel(0, -60)
    await expect(cuts).toHaveCount(count)
  }
  await expect(labels).toHaveText('0.462 m × 13')
  expect(await paths.boundingBox()).toEqual(before)
  await page.keyboard.press('Escape')
  await expect(cuts).toHaveCount(0)
  await expect(paths).toHaveCount(1)
  await split.click()
  await plan.click({ position: { x: 212, y: 490 } })
  await expect(cuts).toHaveCount(1)
  await plan.click({ position: { x: 212, y: 450 } })
  await expect(paths).toHaveCount(2)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(paths).toHaveCount(1)
  await split.click()
  await expect(labels).toHaveCount(2)
  const label = (await labels.first().boundingBox())!
  const x = label.x + label.width / 2
  const y = label.y + label.height / 2 + 40
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, -60)
  await expect(cuts).toHaveCount(2)
  await page.mouse.click(x, y)
  await expect(paths).toHaveCount(3)
  await expect(cuts).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(paths).toHaveCount(1)
})

/** page 把一面墙切成三段，验证 Ctrl 逐段增减、双视口同步和单步合并 */
test('S3-A9-7c 多选墙体在三维合并，保持菜单投影、撤销重做与文件重开', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  const merge = page.getByRole('button', { name: '合并墙体', exact: true })
  const walls = plan.locator('[data-plan-node-id^="wall_"]')
  const group = plan.locator('[data-wall-merge]')
  const parts = plan.locator('[data-merge-part]')
  const single = page.getByRole('group', { name: '构件操作' })
  const multi = page.getByRole('group', { name: '墙体合并操作' })
  /** menu 取实际显示的按钮高度与中心，允许操作栏内按钮数量不同 */
  async function bounds(menu: typeof single) {
    await expect(menu).toBeVisible()
    const box = (await menu.boundingBox())!
    return [box.x + box.width / 2, box.y, box.height]
  }
  /** menu 和 baseline 都是同一相机、同一墙带的操作栏投影 */
  async function sameMenu(menu: typeof single, baseline: number[]) {
    await expect.poll(/** 等待新一帧菜单投影 */ async () => {
      const current = await bounds(menu)
      return Math.max(...current.map(/** value 分别比较锚点、顶部和高度 */ (value, i) =>
        Math.abs(value - baseline[i]!),
      ))
    }).toBeLessThan(1)
  }
  /** x 指向三等分中的某一段，按住 Ctrl 切换该段的选择状态 */
  async function toggle(x: number) {
    await plan.click({ position: { x, y: 450 }, modifiers: ['Control'] })
  }
  await plan.click({ position: { x: 180, y: 450 } })
  await expect(merge).toHaveCount(0)
  const planBaseline = await bounds(single)
  /** delta 按墙心缩放，菜单断言等待新一帧投影 */
  async function zoom(delta: number) {
    await plan.hover({ position: { x: 247, y: 450 } })
    await page.mouse.wheel(0, delta)
  }
  await zoom(-520)
  await expect.poll(/** 放大到平移箭头需要操作栏让位 */ async () => (await single.boundingBox())!.y)
    .toBeLessThan(planBaseline[1]! - 10)
  const zoomed = await bounds(single)
  await zoom(520)
  await sameMenu(single, planBaseline)
  await scene.hover({ position: { x: 90, y: 220 } })
  await expect(scene.getByRole('group', { name: '构件操作' })).toBeVisible()
  const sceneBaseline = await bounds(single)
  await plan.hover({ position: { x: 100, y: 350 } })
  await page.getByRole('button', { name: '切割墙体', exact: true }).click()
  await plan.hover({ position: { x: 180, y: 450 } })
  await page.mouse.wheel(0, -60)
  await expect(plan.locator('[data-wall-cut]')).toHaveCount(2)
  await plan.click({ position: { x: 180, y: 450 } })
  await expect(walls).toHaveCount(3)
  await plan.click({ position: { x: 246, y: 450 } })
  await expect(merge).toHaveCount(0)
  const keep = (await plan.locator('[data-wall-selection]').getAttribute('data-wall-selection'))!
  await toggle(180)
  await expect(parts).toHaveCount(2)
  await expect(merge).toBeEnabled()
  await expect(page.getByRole('button', { name: '切割墙体' })).toHaveCount(0)
  await expect(plan.locator('[data-move-face]')).toHaveCount(0)
  await expect(group).toHaveAttribute('data-wall-merge', keep)
  await expect(scene.locator('[data-wall-merge-label]')).toHaveCount(0)
  /* 三维加选右段，验证菜单跟随整组锚点，且不再挂载段数和总长浮标 */
  await scene.click({ position: { x: 325, y: 405 }, modifiers: ['Control'] })
  await expect(parts).toHaveCount(3)
  await expect(scene.getByText(/已选.*段|合并后.*m/)).toHaveCount(0)
  await sameMenu(multi, sceneBaseline)
  await plan.hover({ position: { x: 320, y: 450 } })
  await expect(group.locator('text')).toHaveText(['2.00 m', '2.00 m', '2.00 m'])
  await sameMenu(multi, planBaseline)
  await zoom(-520)
  await sameMenu(multi, zoomed)
  await zoom(520)
  await sameMenu(multi, planBaseline)
  await toggle(246)
  await expect(parts).toHaveCount(2)
  await expect(merge).toHaveCount(0)
  await toggle(246)
  await expect(merge).toBeEnabled()
  await toggle(320)
  await toggle(246)
  await expect(merge).toHaveCount(0)
  await expect(group).toHaveCount(0)
  await expect(plan.locator('[data-wall-selection]')).toHaveCount(1)
  await toggle(246)
  await expect(merge).toBeEnabled()
  await plan.click({ position: { x: 320, y: 510 } })
  await expect(group).toHaveCount(0)
  await expect(merge).toHaveCount(0)
  /* 先选中段，再跨过左右端重组，验证保留 ID 和一次历史 */
  await plan.click({ position: { x: 246, y: 450 } })
  await toggle(320)
  await toggle(180)
  await expect(group).toHaveAttribute('data-wall-merge', keep)
  const before = await walls.evaluateAll(/** nodes 按文档顺序记录原段身份 */ (nodes) =>
    nodes.map(/** node 对应一面正式墙 */ (node) => node.getAttribute('data-plan-node-id')),
  )
  await scene.hover({ position: { x: 90, y: 220 } })
  await scene.getByRole('button', { name: '合并墙体' }).click()
  await expect(walls).toHaveCount(1)
  await expect(merge).toHaveCount(0)
  await expect(plan.locator('[data-wall-selection]')).toHaveAttribute('data-wall-selection', keep)
  await sameMenu(single, sceneBaseline)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(walls).toHaveCount(3)
  for (const [i, id] of before.entries())
    await expect(walls.nth(i)).toHaveAttribute('data-plan-node-id', id!)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(walls).toHaveCount(1)
  await expect(walls).toHaveAttribute('data-plan-node-id', keep)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const file = await (await pending).path()
  page.once('dialog', /** dialog 确认重开导出的原文件 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  await (await chooser).setFiles({ name: 'merged.json', mimeType: 'application/json', buffer: await readFile(file) })
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
  if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
  await expect(walls).toHaveAttribute('data-plan-node-id', keep)
  await plan.click({ position: { x: 180, y: 450 } })
  await page.getByRole('button', { name: '切割墙体', exact: true }).click()
  await plan.click({ position: { x: 246, y: 450 } })
  await expect(walls).toHaveCount(2)
})

/** 在 page 的正式导出文件中添加 walls 指定的首层直墙，rotation 可旋转楼栋以复核菜单投影 */
async function openMergeScene(
  page: Page,
  walls: Record<string, { start: number[]; end: number[]; height?: number; thickness?: number; curveOffset?: number }>,
  rotation = 0,
) {
  await page.goto('/editor')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const data = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  const parentId = Object.keys(data.nodes).find(
    /** id 指向首层 */ (id) =>
      data.nodes[id].type === 'architecture:level' && data.nodes[id].elevation === 0,
  )!
  data.nodes[data.nodes[parentId].parentId].rotation = rotation
  for (const [id, wall] of Object.entries(walls))
    data.nodes[id] = { type: 'architecture:wall', parentId, id, height: 3, thickness: 0.2, ...wall }
  page.once('dialog', /** dialog 确认替换空场景 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  await (await chooser).setFiles({
    name: 'group.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  const plan = page.getByRole('group', { name: '场地平面图' })
  if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
  return plan
}

/** page 导入只有四面墙的旧场景，两个对角 [x, z]、[u, v] 按楼层米制坐标给出，继续验证自由墙编辑 */
async function openLegacyRectangle(page: Page, [x, z]: [number, number], [u, v]: [number, number]) {
  return openMergeScene(page, {
    wall_AB: { start: [x, z], end: [u, z], height: 4 },
    wall_BC: { start: [u, z], end: [u, v], height: 4 },
    wall_CD: { start: [u, v], end: [x, v], height: 4 },
    wall_DA: { start: [x, v], end: [x, z], height: 4 },
  })
}

/** page 通过真实弧带拾取，检查双视口切线、取消、分段多选与合并历史 */
test('S3-C6 圆弧滚轮三等分，在三维合并后撤销并继续切割', async ({ page }) => {
  const plan = await openMergeScene(page, {
    arc: { start: [-2, 0], end: [2, 0], curveOffset: 1 },
  })
  const scene = page.getByLabel('3D 视图')
  const paths = plan.locator('[data-plan-node-id] path')
  const cuts = plan.locator('[data-wall-cut]')
  const labels = scene.locator('[data-wall-cut-label]')
  const split = page.getByRole('button', { name: '切割墙体', exact: true })
  /** x 为弧上的水平坐标，沿圆方程定位实际墙面，避开弦和两端手柄 */
  async function point(x: number) {
    return paths.first().evaluate(/** path 提供楼层到屏幕的变换，u 是横坐标 */ (path, u) => {
      const p = new DOMPoint(u, 1.5 - Math.sqrt(6.25 - u * u)).matrixTransform((path as SVGPathElement).getScreenCTM()!)
      return { x: p.x, y: p.y }
    }, x)
  }
  const middle = await point(0)
  const left = await point(-1.55)
  const right = await point(1.55)
  await page.mouse.click(middle.x, middle.y)
  await split.click()
  await expect(cuts).toHaveCount(1)
  await expect(labels).toHaveCount(2)
  await page.mouse.move(middle.x, middle.y)
  await page.mouse.wheel(0, -60)
  await expect(cuts).toHaveCount(2)
  await expect(labels).toHaveText('1.545 m × 3')
  const first = await cuts.first().evaluate(/** mark 为径向切线，读取楼层中心与真实切向 */ (mark) => {
    const matrix = (mark as SVGGElement).transform.baseVal.consolidate()!.matrix
    return { x: matrix.e, z: matrix.f, slope: matrix.b / matrix.a }
  })
  expect(Math.hypot(first.x, first.z - 1.5)).toBeCloseTo(2.5, 5)
  expect(first.slope).toBeCloseTo(first.x / (1.5 - first.z), 5)
  await page.keyboard.press('Escape')
  await expect(paths).toHaveCount(1)
  await split.click()
  await page.mouse.move(middle.x, middle.y)
  await page.mouse.wheel(0, -60)
  await expect(cuts).toHaveCount(2)
  await page.mouse.click(middle.x, middle.y)
  await expect(paths).toHaveCount(3)
  await page.mouse.click(left.x, left.y)
  await page.keyboard.down('Control')
  await page.mouse.click(right.x, right.y)
  await expect(page.getByRole('button', { name: '合并墙体' })).toHaveCount(0)
  await page.mouse.click(middle.x, middle.y)
  await page.keyboard.up('Control')
  await expect(plan.locator('[data-merge-part]')).toHaveCount(3)
  await scene.hover({ position: { x: 100, y: 240 } })
  await scene.getByRole('button', { name: '合并墙体' }).click()
  await expect(paths).toHaveCount(1)
  await expect(plan.locator('[data-wall-selection="arc"]')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(paths).toHaveCount(3)
  await page.mouse.click(right.x, right.y)
  await split.click()
  await expect(cuts).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(paths).toHaveCount(3)
})

/** page 用异厚直角复核多选范围，实际外角超出所选墙的半厚度 */
test('S3-A9-7c 平面合并保留异厚邻墙外角，撤销恢复两段', async ({ page }) => {
  const plan = await openMergeScene(page, {
    left: { start: [-3, 0], end: [-1, 0] },
    right: { start: [-1, 0], end: [2, 0] },
    side: { start: [-3, 0], end: [-3, 3], thickness: 0.6 },
  })
  await plan.locator('[data-plan-node-id="left"]').click()
  await plan.locator('[data-plan-node-id="right"]').click({ modifiers: ['Control'] })
  const frame = plan.locator('[data-plan-action-group]')
  const parts = plan.locator('[data-merge-part]')
  await expect(parts).toHaveCount(2)
  const leftPath = parts.first().locator(':scope > path')
  const left = (await leftPath.boundingBox())!
  /** path 使用楼层坐标核对外角，不受单选和多选描边宽度影响 */
  function outerX(path: typeof leftPath) {
    return path.evaluate(/** element 为真实墙带路径 */ (element) => (element as SVGPathElement).getBBox().x)
  }
  const originalX = await outerX(leftPath)
  expect(originalX).toBeCloseTo(-3.3)
  expect((await frame.boundingBox())!.x).toBeLessThan(left.x)
  await page.getByRole('button', { name: '合并墙体' }).click()
  await expect(frame).toHaveCount(0)
  await expect(plan.locator('[data-plan-node-id="right"]')).toHaveCount(0)
  const merged = plan.locator('[data-wall-selection="left"] > path')
  await expect(merged).toBeVisible()
  expect(await outerX(merged)).toBeCloseTo(originalX, 6)
  await page.keyboard.press('Control+z')
  await expect(plan.locator('[data-plan-node-id="right"]')).toHaveCount(1)
  await page.keyboard.press('Control+Shift+z')
  await expect(plan.locator('[data-plan-node-id="right"]')).toHaveCount(0)
})

/** page 用短竖墙和异高接墙验证多选只给合并后可用的手柄留空 */
test('S3-A9-7c 平面菜单避开竖墙端点，异高邻墙不预留推墙箭头', async ({ page }) => {
  const plan = await openMergeScene(page, {
    a: { start: [-3, -1.5], end: [-3, 0] },
    b: { start: [-3, 0], end: [-3, 1.5] },
    c: { start: [-2, 0], end: [0, 0] },
    d: { start: [0, 0], end: [2, 0] },
    e: { start: [2, 0], end: [2, 3], height: 4 },
  })
  /** first、last 是两段正式墙的 ID，比较合并按钮与合并后单选操作栏的顶边 */
  async function checkHeight(first: string, last: string) {
    await plan.locator(`[data-plan-node-id="${first}"]`).click()
    await plan.locator(`[data-plan-node-id="${last}"]`).click({ modifiers: ['Control'] })
    const menu = page.getByRole('group', { name: '墙体合并操作' })
    const before = (await menu.boundingBox())!
    await menu.getByRole('button', { name: '合并墙体' }).click()
    const after = (await page.getByRole('group', { name: '构件操作' }).boundingBox())!
    expect.soft(Math.abs(after.y - before.y)).toBeLessThan(1)
  }
  await checkHeight('a', 'b')
  await plan.hover({ position: { x: 247, y: 450 } })
  await page.mouse.wheel(0, -520)
  await expect.poll(/** 等待墙带放大 */ async () =>
    (await plan.locator('[data-plan-node-id="c"]').boundingBox())!.width,
  ).toBeGreaterThan(180)
  await checkHeight('c', 'd')
})

/** page 在旋转楼栋中合并斜墙，操作栏应沿用整墙的包围盒和相机投影 */
test('S3-A9-7c 旋转楼栋内斜墙的合并菜单和单选菜单保持相同高度', async ({ page }) => {
  const d = 2.5 / Math.SQRT2
  const plan = await openMergeScene(page, {
    first: { start: [-d, -d], end: [0, 0] },
    last: { start: [d, d], end: [0, 0] },
  }, Math.PI / 4)
  await plan.locator('[data-plan-node-id="first"]').click()
  await plan.locator('[data-plan-node-id="last"]').click({ modifiers: ['Control'] })
  const scene = page.getByLabel('3D 视图')
  await scene.hover({ position: { x: 100, y: 200 } })
  const menu = scene.getByRole('group', { name: '墙体合并操作' })
  await expect(menu).toBeVisible()
  const before = (await menu.boundingBox())!
  await menu.getByRole('button', { name: '合并墙体' }).click()
  const single = scene.getByRole('group', { name: '构件操作' })
  await expect(single).toBeVisible()
  const after = (await single.boundingBox())!
  expect(Math.abs(after.y - before.y)).toBeLessThan(0.5)
  expect(Math.abs(after.height - before.height)).toBeLessThan(0.5)
})

/** page 模拟旧主题缺少切割色，双矩形底边从非法切点恢复到十一等分时两侧应同步恢复 */
test('S3-A9-6 旧主题下切线从错误状态恢复为有效色', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, -3], [2.5, 0])
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[141, 450], [336, 521]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const paths = plan.locator('[data-plan-node-id] path')
  await expect(paths).toHaveCount(7)
  const colors = await page.evaluate(/** 只覆盖当前测试页的主题变量 */ () => {
    const root = document.documentElement
    root.style.setProperty('--editor-wall-cut', 'initial')
    const theme = getComputedStyle(root)
    return ['--editor-site-invalid', '--editor-wall-endpoint'].map(
      /** token 取自宿主根样式 */ (token) => theme.getPropertyValue(token).trim(),
    )
  })
  await plan.click({ position: { x: 215, y: 521 } })
  await page.getByRole('button', { name: '切割墙体' }).click()
  const markers = plan.locator('[data-wall-cut]')
  const core = markers.first().locator('line').last()
  await plan.hover({ position: { x: 144, y: 521 } })
  await expect(core).toHaveAttribute('stroke', colors[0]!)
  for (let count = 2; count <= 10; count++) {
    await page.mouse.wheel(0, -60)
    await expect(markers).toHaveCount(count)
  }
  await expect(scene.locator('[data-wall-cut-label]')).toHaveText('0.500 m × 11')
  await expect(core).toHaveAttribute('stroke', colors[1]!, { timeout: 2000 })
  await plan.click({ position: { x: 215, y: 521 } })
  await expect(paths).toHaveCount(17)
  /* A9-6a 切割底边后推中间共墙，底边各段不动，两次撤销依次恢复推墙和切割 */
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 215, y: 450 } })
  const arrow = plan.locator('[data-move-face="A"]')
  await expect(arrow).toBeVisible()
  await expect(scene.locator('[data-move-face="A"]')).toBeVisible()
  /** 按墙 ID 核对移动前后的轮廓，排除正式索引顺序的影响 */
  function outlines() {
    return paths.evaluateAll(/** elements 为当前楼层的正式墙 */ (elements) =>
      Object.fromEntries(elements.map(/** path 对应一面墙 */ (path) =>
        [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')],
      )),
    )
  }
  const before = await outlines()
  await arrow.hover()
  const rect = (await arrow.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 + 18, { steps: 4 })
  await expect.poll(outlines).not.toEqual(before)
  const preview = await outlines()
  expect(Object.keys(before).filter(/** 仅共墙及四条臂改变 */ (id) => before[id] !== preview[id])).toHaveLength(5)
  await page.mouse.up()
  await expect.poll(outlines).toEqual(preview)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(outlines).toEqual(before)
  /* A9-6b、A9-6c 首尾段补一面，中段分别在两端补墙 */
  const bridge = plan.locator('[data-wall-bridge]')
  for (const [view, x, dy, cancel, added] of [
    [plan, 150, 18, true, 1], [plan, 150, 18, false, 1], [scene, 327, -15, false, 1],
    [plan, 238, 18, true, 2], [plan, 238, 18, false, 2], [scene, 238, -15, false, 2],
  ] as const) {
    await page.keyboard.press('Escape')
    await plan.click({ position: { x, y: 521 } })
    const handle = view.locator(`[data-move-face="${dy > 0 ? 'B' : 'A'}"]`)
    await handle.hover()
    const bounds = (await handle.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 + dy, { steps: 4 })
    await expect(bridge).toHaveCount(added)
    await expect(paths).toHaveCount(17)
    const draft = await outlines()
    expect(Object.keys(before).filter(/** 仅主墙及其两侧直接邻墙的轮廓改变 */ (id) =>
      before[id] !== draft[id],
    )).toHaveLength(3)
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(bridge).toHaveCount(0)
    if (!cancel) {
      await expect(paths).toHaveCount(17 + added)
      expect(await outlines()).toMatchObject(draft)
      /* A9-6d 从已外凸的首段和中段反复跨点，旧墙在预览隐藏，撤销直接回到外凸 */
      if (view === plan) {
        const stepped = await outlines()
        for (const mode of ['cancel', 'flush', 'cross'] as const) {
          const grip = plan.locator('[data-move-face="A"]')
          await grip.hover()
          const box = (await grip.boundingBox())!
          await page.mouse.down()
          for (const offset of mode === 'flush' ? [18] : [18, 36, 0, 36]) {
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - offset, { steps: 3 })
            await expect(paths).toHaveCount(offset ? 17 : 17 + added)
            await expect(bridge).toHaveCount(offset === 36 ? added : 0)
            if (offset === 0) await expect.poll(outlines).toEqual(stepped)
          }
          if (mode === 'cancel') await page.keyboard.press('Escape')
          await page.mouse.up()
          await expect(bridge).toHaveCount(0)
          if (mode !== 'cancel') {
            if (mode === 'flush') await expect.poll(outlines).toEqual(before)
            else {
              await expect(paths).toHaveCount(17 + added)
              const after = await outlines()
              expect(Object.keys(stepped).filter(/** 旧连接墙不再保留 */ (id) => !(id in after))).toHaveLength(added)
            }
            await page.getByRole('button', { name: '撤销', exact: true }).click()
          }
          await expect.poll(outlines).toEqual(stepped)
        }
      }
      await page.getByRole('button', { name: '撤销', exact: true }).click()
    }
    await expect.poll(outlines).toEqual(before)
  }
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(paths).toHaveCount(7)
})

/** page 从同一个操作栏发起两侧取点，弯曲后继续调厚并核对中心手柄 */
test('S3-5c 操作栏保留移动并追加弧度，弧墙可继续编辑', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const canvas = scene.locator('canvas').first()
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 200, y: 450 } })
  const wall = plan.locator('[data-plan-node-id] path')
  const original = await wall.getAttribute('d')
  const selected = plan.locator('[data-wall-selection]')
  await expect(selected).toHaveAttribute('stroke', 'var(--editor-node-selection)')
  const curve = page.getByRole('button', { name: '弧度', exact: true })
  const preview = plan.locator('[data-plan-placement-preview] path')
  await curve.click()
  await canvas.hover({ position: { x: 210, y: 305 } })
  await expect(preview).toHaveAttribute('d', /A/)
  await page.keyboard.press('Escape')
  await expect(wall).toHaveAttribute('d', original!)
  await canvas.hover({ position: { x: 80, y: 260 } })
  await scene.locator('[data-action="curve"]').click()
  await expect(page.getByRole('status').filter({ hasText: '调整弧度' })).toBeVisible()
  await plan.hover({ position: { x: 250, y: 414 } })
  await expect(preview).toHaveAttribute('d', /A/)
  const bent = (await preview.getAttribute('d'))!
  await plan.click({ position: { x: 250, y: 414 } })
  await expect(wall).toHaveAttribute('d', bent)
  await expect(selected).toBeVisible()
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
  const a = (await plan.locator('[data-resize-face="A"]').boundingBox())!
  const b = (await plan.locator('[data-resize-face="B"]').boundingBox())!
  const x = a.x + a.width / 2
  expect(b.x + b.width / 2).toBeCloseTo(x, 2)
  await page.mouse.move(x, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, a.y + a.height / 2 + 8, { steps: 3 })
  await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toBeVisible()
  await page.mouse.up()
  await expect(wall).not.toHaveAttribute('d', bent)
  await expect(wall).toHaveAttribute('d', /A/)
  await expect(curve).toHaveCount(1)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(wall).toHaveAttribute('d', bent)

  /* 三维进入精确编辑，经过平面时不能用指针覆盖键盘草稿 */
  const sidebar = scene.locator('[data-inspector-node-id]')
  const input = sidebar.getByRole('textbox', { name: '弓高 (m)' })
  const field = sidebar.getByRole('button', { name: /^弓高/ })
  await expect(field).toBeVisible()
  await expect(input).toHaveCount(0)
  await expect(sidebar.getByRole('button', { name: /^(确认|拉直)$/ })).toHaveCount(0)
  await canvas.hover({ position: { x: 80, y: 260 } })
  await scene.locator('[data-action="curve"]').click()
  await expect(page.getByRole('status').filter({ hasText: '调整弧度' })).toHaveCount(1)
  await expect(sidebar.getByRole('status')).toContainText('调整弧度')
  await field.click()
  await expect(input).toBeFocused()
  await input.fill('')
  await input.press('Enter')
  await expect(page.getByText('请输入有效数值')).toBeVisible()
  await input.fill('1e-999')
  await input.press('Enter')
  await expect(page.getByText('请输入有效数值')).toBeVisible()
  await input.fill('99')
  await input.press('Enter')
  await expect(input).toBeVisible()
  await input.fill('-0.001')
  await expect(preview).toHaveAttribute('d', /A/)
  /** 正在输入弓高时隐藏厚度入口，确认后浅弧也支持 B6 精确调厚 */
  const thickness = sidebar.getByRole('button', { name: /^厚度/ })
  await expect(thickness).toHaveCount(0)
  const shallow = (await preview.getAttribute('d'))!
  await plan.hover({ position: { x: 210, y: 300 } })
  await expect(preview).toHaveAttribute('d', shallow)
  await input.press('Enter')
  await expect(wall).toHaveAttribute('d', shallow)
  await expect(input).toHaveCount(0)
  await expect(field).toContainText('-0.001 m')
  await expect(thickness).toBeEnabled()
  await thickness.click()
  const thicknessInput = sidebar.getByRole('textbox', { name: '厚度 (m)' })
  await thicknessInput.fill('0.237')
  await thicknessInput.press('Enter')
  await expect(thickness).toHaveText('0.237 m')
  await expect(field).toContainText('-0.001 m')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(wall).toHaveAttribute('d', shallow)
  await page.keyboard.press('Control+z')
  await expect(wall).toHaveAttribute('d', bent)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(wall).toHaveAttribute('d', shallow)
  await sidebar.getByRole('button', { name: '折叠构件属性' }).click()
  await expect(input).toBeHidden()
  await curve.click()
  await field.click()
  await expect(input).toHaveValue('-0.001')
  await input.fill('0.5')
  await expect(sidebar).toContainText('0.661 rad')
  await input.press('Escape')
  await sidebar.getByRole('button', { name: '展开构件属性' }).click()
  await expect(wall).toHaveAttribute('d', shallow)
  await field.click()
  await input.fill('0.25')
  await input.blur()
  await expect(field).toContainText('-0.001 m')
  await expect(wall).toHaveAttribute('d', shallow)
  await field.click()
  await input.fill('0.25')
  await input.press('Enter')
  await expect(field).toContainText('0.25 m')
  await expect(wall).not.toHaveAttribute('d', shallow)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(wall).toHaveAttribute('d', shallow)
  await field.click()
  await input.fill('0')
  await input.press('Enter')
  await expect(field).toContainText('0 m')
  await expect(wall).toHaveAttribute('d', original!)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(wall).toHaveAttribute('d', shallow)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(wall).toHaveAttribute('d', original!)

  /* 纯平面保留右侧取点提示，不展示三维侧栏的输入与按钮 */
  await page.getByRole('button', { name: 'Split' }).click()
  await page.getByRole('button', { name: '2D', exact: true }).click()
  await curve.click()
  await expect(input).toBeHidden()
  const hint = page.getByRole('status').filter({ hasText: '调整弧度' })
  await expect(hint).toBeVisible()
  expect((await hint.boundingBox())!.y).toBeLessThan(200)
})

/** page 在分屏用菜单调整弓高，核对指针、弧墙再编辑、跨视口读数与历史 */
test('S3-5c 菜单弯曲、取消、反向与拉直共享同一面墙', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 205, y: 450 } })
  const wall = plan.locator('[data-plan-node-id]')
  const id = (await wall.getAttribute('data-plan-node-id'))!
  const path = wall.locator('path')
  const original = (await path.getAttribute('d'))!
  const info = scene.locator('[data-inspector-node-id]')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '重做', exact: true })
  const preview = plan.locator('[data-plan-placement-preview="valid"] path')
  /** y 为目标屏幕坐标，沿弦移动不改变弓高，菜单点选前保持原始墙体 */
  async function pull(y: number) {
    await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
    await plan.hover({ position: { x: 180, y: 350 } })
    await page.getByRole('button', { name: '弧度', exact: true }).click()
    await plan.hover({ position: { x: 250, y } })
    await expect(preview).toBeVisible()
    await expect(page.locator('[data-resize-face]')).toHaveCount(0)
    await expect(page.locator('[data-edit-endpoint]')).toHaveCount(0)
  }
  await pull(414)
  await expect(preview).toHaveAttribute('d', /A/)
  await expect(info).toContainText('弧长')
  await expect(info).toContainText('弓高')
  await page.keyboard.press('Escape')
  await expect(path).toHaveAttribute('d', original)
  await pull(414)
  await plan.click({ position: { x: 250, y: 414 } })
  await expect(info).toHaveAttribute('data-inspector-node-id', id)
  await expect(info.getByRole('heading', { name: 'Wall 1', exact: true })).toBeVisible()
  const bent = (await path.getAttribute('d'))!
  await pull(486)
  await expect(preview).not.toHaveAttribute('d', bent)
  await expect(info.getByRole('button', { name: /^弓高/ })).toContainText('-')
  await plan.click({ position: { x: 250, y: 486 } })
  const reversed = (await path.getAttribute('d'))!
  await pull(450)
  await expect(preview).toHaveAttribute('d', original)
  await plan.click({ position: { x: 250, y: 450 } })
  await expect(path).toHaveAttribute('d', original)
  await expect(info).toContainText('弓高')
  await expect(info).not.toContainText('连接墙暂不支持独立编辑')
  await expect(info.getByRole('heading', { name: 'Wall 1', exact: true })).toBeVisible()
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  await undo.click()
  await expect(path).toHaveAttribute('d', reversed)
  await undo.click()
  await expect(path).toHaveAttribute('d', bent)
  await undo.click()
  await expect(path).toHaveAttribute('d', original)
  await redo.click()
  await expect(path).toHaveAttribute('d', bent)
  await expect(wall).toHaveAttribute('data-plan-node-id', id)
})

/** page 保持 Build 面板展开，检查窄屏历史按钮与左侧两组控件不相交 */
test('H2 窄屏历史按钮不会遮挡楼层和视图切换', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/editor')
  const history = page.getByRole('group', { name: '编辑历史' })
  const floor = page.getByRole('button', { name: /^楼层/ })
  const modes = page.getByRole('group', { name: '视图类型' })
  await expect(floor).toBeEnabled()
  await page.getByRole('button', { name: '放置 Box' }).click()
  const snap = page.getByRole('group', { name: '摆放吸附' })
  await expect(snap).toBeVisible()
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 812 })
    const bar = (await history.boundingBox())!
    for (const control of [floor, modes, snap]) {
      const rect = (await control.boundingBox())!
      expect(
        bar.x >= rect.x + rect.width ||
          bar.y >= rect.y + rect.height ||
          bar.y + bar.height <= rect.y,
      ).toBe(true)
    }
  }
})

/** page 在双视口内验证历史按钮、组合键、输入框和未释放的绘墙手势 */
test('H2 分屏共用一次历史命令，文本撤销和旧指针不改场景', async ({ page }) => {
  await page.goto('/editor')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '重做', exact: true })
  await expect(undo).toBeDisabled()
  await expect(redo).toBeDisabled()
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const walls = plan.locator('[data-plan-node-id^="wall_"]')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 140, y: 360 } })
  await plan.click({ position: { x: 260, y: 360 } })
  await expect(walls).toHaveCount(1)
  const id = (await walls.getAttribute('data-plan-node-id'))!
  await expect(undo).toBeEnabled()
  await plan.click({ position: { x: 140, y: 440 } })
  await plan.hover({ position: { x: 260, y: 440 } })
  await page.mouse.down()
  await page.keyboard.press('Control+z')
  await page.mouse.up()
  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  await expect(walls).toHaveCount(0)
  await expect(undo).toBeDisabled()
  await redo.click()
  await expect(walls).toHaveAttribute('data-plan-node-id', id)
  await undo.click()
  await page.keyboard.press('Control+Shift+z')
  await expect(walls).toHaveCount(1)

  /** 用浏览器原生输入框核对焦点归属，编辑器本身暂时没有文字属性栏 */
  await page.evaluate(() => {
    const input = document.createElement('input')
    document.body.append(input)
    input.focus()
  })
  await page.keyboard.type('wall')
  await page.keyboard.press('Control+z')
  const input = page.locator('input:focus')
  await expect(input).toHaveValue('')
  await expect(walls).toHaveCount(1)
  await input.blur()
  await page.keyboard.press('Meta+z')
  await expect(walls).toHaveCount(0)
  await page.keyboard.press('Meta+Shift+z')
  await expect(walls).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+y')
  await expect(walls).toHaveAttribute('data-plan-node-id', id)
  await expect(redo).toBeDisabled()
  /** 楼层面板展开时保留文档组合键，Esc 只收起面板 */
  const floor = page.getByRole('button', { name: /^楼层/ })
  await floor.click()
  await expect(floor).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Control+z')
  await expect(walls).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(floor).toHaveAttribute('aria-expanded', 'false')
  await tool.click()
  await plan.click({ position: { x: 140, y: 500 } })
  await plan.click({ position: { x: 260, y: 500 } })
  await expect(walls).toHaveCount(1)
  await expect(redo).toBeDisabled()
  await expect(walls).not.toHaveAttribute('data-plan-node-id', id)
  /** 摆放草稿必须在恢复正式文档前结束，松手不能新建构件 */
  const place = page.getByRole('button', { name: '放置 Box' })
  await place.click()
  await plan.hover({ position: { x: 220, y: 380 } })
  const preview = plan.locator('[data-plan-placement-preview]')
  await expect(preview).toHaveAttribute('data-plan-placement-preview', 'valid')
  await page.mouse.down()
  await page.keyboard.press('Control+z')
  await expect(preview).toHaveCount(0)
  await page.mouse.up()
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(0)
  await expect(redo).toBeEnabled()
})

/** page 按住 Gizmo 撤销新建，检查旧松手和重做都不恢复失效的菜单或预览 */
test('H2 拖动中撤销 Block 后释放指针，重做只恢复正式构件', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 248, y: 450 } })
  const box = plan.locator('[data-plan-node-id^="box_"]')
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  await box.click()
  const edit = page.getByRole('button', { name: '编辑网格' })
  await edit.click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  await page.mouse.click(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.mouse.move(cx + 7, cy - 21)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'x')
  await page.mouse.move(cx + 25, cy - 21)
  await expect(path).not.toHaveAttribute('d', original)
  await page.keyboard.press('Control+z')
  await expect(box).toHaveCount(0)
  await expect(menu).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  await expect(edit).toHaveCount(0)
  /** 普通整件选择也不能在重做时因复用原 ID 而复活 */
  await box.click()
  await expect(edit).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(box).toHaveCount(0)
  await page.keyboard.press('Control+y')
  await expect(box).toHaveCount(1)
  await expect(edit).toHaveCount(0)
})

/* page 在分屏内从二维视口落点，切层前确认只发布一次 */
test('分屏绘墙可取消，重新确认只出现一面墙', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', /* 捕获视口运行时错误 */ (error) => errors.push(error.message))
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  await expect(page.getByLabel('3D 视图').locator('canvas').first()).toBeVisible({ timeout: 45000 })
  const plan = page.getByRole('group', { name: '场地平面图' })
  const walls = page.locator('[data-plan-node-id]')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 140, y: 360 } })
  await plan.hover({ position: { x: 260, y: 360 } })
  const length = plan
    .locator('text')
    .filter({ hasText: /^\d+\.\d{2} m$/ })
    .first()
  await expect(length).toBeVisible()
  const shared = page
    .getByLabel('3D 视图')
    .getByText((await length.textContent())!, { exact: true })
  await expect(shared).toBeVisible({ timeout: 15000 })
  await page.keyboard.press('Escape')
  await expect(shared).toHaveCount(0)
  await expect(walls).toHaveCount(0)
  await plan.click({ position: { x: 140, y: 360 } })
  await plan.click({ position: { x: 260, y: 360 } })
  await expect(walls).toHaveCount(1)
  await plan.click({ position: { x: 180, y: 420 } })
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^2 层/ }).click()
  await expect(tool).toHaveAttribute('aria-pressed', 'false')
  await expect(walls).toHaveCount(0)
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^1 层/ }).click()
  await expect(walls).toHaveCount(1)
  expect(errors).toEqual([])
})

/** page 在分屏中选同一墙段，核对尺寸归属、悬停、历史和切层清理 */
test('S3-1a 平面长度标注与三维属性面板同步选墙', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  const id = (await plan.locator('[data-plan-node-id]').getAttribute('data-plan-node-id'))!
  const info = scene.getByRole('complementary', { name: '构件属性' })
  const marker = plan.locator('[data-wall-selection]')
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 380 } })
  await page.keyboard.press('Escape')
  const back = plan.locator(`[data-plan-node-id]:not([data-plan-node-id="${id}"])`)
  const backId = (await back.getAttribute('data-plan-node-id'))!
  await plan.click({ position: { x: 240, y: 450 } })
  await expect(marker).toHaveAttribute('data-wall-selection', id)
  await expect(marker.locator('circle')).toHaveCount(2)
  await expect(info).toHaveAttribute('data-inspector-node-id', id)
  await expect(marker.locator('text')).toHaveText('6.00 m')
  await expect(info.getByRole('heading', { name: 'Wall 1', exact: true })).toBeVisible()
  await expect(info.locator('dd')).toHaveText(['4.00 m', '6.00 m', '0.20 m', '6.00 m', '6.00 m'])
  await info.getByRole('button', { name: '折叠构件属性' }).click()
  await expect(info.locator('dl')).toBeHidden()
  await expect(marker).toBeVisible()
  await info.getByRole('button', { name: '展开构件属性' }).click()
  /* 移到下边缘时尺寸跟随墙体被裁剪，第一次 Esc 只取消平移 */
  await page.mouse.move(660, 270)
  await page.mouse.down()
  await page.mouse.move(660, 703, { steps: 8 })
  await expect(marker.locator('text')).not.toBeInViewport()
  await page.keyboard.press('Escape')
  await expect(marker.locator('text')).toBeInViewport({ ratio: 1 })
  await page.mouse.up()
  await expect(info).toHaveAttribute('data-inspector-node-id', id)
  const canvas = scene.locator('canvas').first()
  await canvas.hover({ position: { x: 245, y: 335 } })
  await expect(back).toHaveAttribute('stroke', 'var(--editor-node-hover)')
  await expect(info).toHaveAttribute('data-inspector-node-id', id)
  await expect(page.locator('[data-inspector-node-id]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(info).toHaveCount(0)
  await canvas.click({ position: { x: 245, y: 335 } })
  await expect(info).toHaveAttribute('data-inspector-node-id', backId)
  await expect(info.getByRole('heading', { name: 'Wall 2', exact: true })).toBeVisible()
  /* 推墙箭头移到墙顶，原来被箭头占据的位置应直接命中前墙 */
  await expect(scene.locator('[data-resize-face="A"]')).toBeVisible()
  await expect(scene.locator('[data-move-face="A"]')).toBeVisible()
  await canvas.click({ position: { x: 245, y: 375 } })
  await expect(scene.locator('[data-inspector-node-id]')).toHaveAttribute('data-inspector-node-id', id)
  await expect(marker).toHaveAttribute('data-wall-selection', id)
  await expect(info).toHaveCount(1)
  await expect(page.getByRole('button', { name: '编辑网格' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Split' }).click()
  await page.setViewportSize({ width: 320, height: 812 })
  await expect(info).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: '2D', exact: true }).click()
  await expect(marker).toBeVisible()
  await expect(marker.locator('text')).toBeInViewport({ ratio: 1 })
  await expect(info).toBeHidden()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Split' }).click()
  await info.getByRole('button', { name: '关闭构件属性' }).click()
  await expect(marker).toHaveCount(0)
  await plan.click({ position: { x: 240, y: 450 } })
  await expect(info).toHaveAttribute('data-inspector-node-id', id)
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^2 层/ }).click()
  await expect(info).toHaveCount(0)
  await expect(marker).toHaveCount(0)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
})

/** page 绘制斜墙并缩远，测量可见图元，透明命中区单独保留 */
test('S3-3 平面尺线、长度、圆点和箭头随墙等比缩小', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 140, y: 414 } })
  await plan.click({ position: { x: 355, y: 486 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 212, y: 438 } })
  const wall = plan.locator('[data-plan-node-id]')
  await expect(wall).toHaveAttribute('stroke-opacity', '0')
  const parts = [
    plan.locator('[data-wall-selection] > path'),
    plan.locator('[data-wall-dimension] path').first(),
    plan.locator('[data-wall-dimension] text'),
    plan.locator('[data-wall-selection] circle').first(),
    plan.locator('g:has(> [data-resize-face="A"]) > circle').first(),
    plan.locator('g:has(> [data-move-face="A"]) > path'),
  ]
  /** 读取屏幕包围盒，长度字体按浏览器字形取整留出偏差 */
  async function widths() {
    return Promise.all(
      parts.map(
        /** part 只量可见 SVG 图元，不含底层拾取路径的固定像素描边 */
        (part) => part.evaluate(/** element 读取布局后的图形宽度 */ (element) => element.getBoundingClientRect().width),
      ),
    )
  }
  /** 以斜墙两端的实际屏幕中点为准，缩放时菜单保持固定间距 */
  async function checkMenuAnchor() {
    const ends = plan.locator('[data-wall-selection] circle')
    const first = (await ends.first().boundingBox())!
    const last = (await ends.last().boundingBox())!
    const menu = (await page.getByRole('group', { name: '构件操作' }).boundingBox())!
    const x = (first.x + last.x + first.width) / 2
    const y = (first.y + last.y + first.height) / 2
    expect(Math.abs(menu.x + menu.width / 2 - x)).toBeLessThan(1)
    expect(Math.abs(menu.y + menu.height + 32 - y)).toBeLessThan(1)
  }
  const before = await widths()
  await checkMenuAnchor()
  /* 放大到手柄伸出默认间距，菜单仍应露出箭头的命中区域 */
  await plan.hover({ position: { x: 248, y: 450 } })
  await page.mouse.wheel(0, -480)
  await expect.poll(/** 等待视口实际放大 */ async () => (await widths())[0]!).toBeGreaterThan(before[0]! * 2)
  const menu = (await page.getByRole('group', { name: '构件操作' }).boundingBox())!
  const arrow = (await plan.locator('[data-move-face="B"]').boundingBox())!
  expect(menu.y + menu.height).toBeLessThan(arrow.y)
  await page.mouse.wheel(0, 480)
  await expect.poll(/** 恢复原缩放档位 */ async () => (await widths())[0]!).toBeCloseTo(before[0]!, 0)
  await plan.hover({ position: { x: 280, y: 450 } })
  await page.mouse.wheel(0, 380)
  await expect.poll(/** 等待视口采用缩放结果 */ async () => (await widths())[0]!).toBeLessThan(before[0]! * 0.6)
  await checkMenuAnchor()
  const after = await widths()
  /* 缩小时中点、两侧调厚、平移和端点的命中区不能相互遮挡中心 */
  const blocked = await plan.locator('[data-plan-action-bounds]').evaluateAll(
    /** elements 为当前墙的可抓取区域，检查真实屏幕命中 */
    (elements) => elements.flatMap(
      /** element 的屏幕中心必须仍属于自身 */
      (element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        const hit = document.elementFromPoint(x + width / 2, y + height / 2)
        return hit === element ? [] : [element.getAttribute('aria-label')]
      },
    ),
  )
  expect(blocked).toEqual([])
  const ratio = after[0]! / before[0]!
  for (const [index, width] of before.entries()) {
    expect(width).toBeGreaterThan(0)
    expect(Math.abs(after[index]! - width * ratio), `图元 ${index} 的宽度从 ${width} 缩到 ${after[index]}`).toBeLessThan(1.5)
  }
})

/** page 放大陡斜墙，侧向错开的箭头不应把菜单推离墙心 */
test('2D 操作栏只为相交手柄让位，靠边保留原始锚点', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 213, y: 361 } })
  await plan.click({ position: { x: 283, y: 539 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 230, y: 406 } })
  const menu = page.getByRole('group', { name: '构件操作' })
  const wall = plan.locator('[data-wall-selection] > path')
  await expect(menu).toBeVisible()
  /* 单选菜单在原墙厚下始终与手柄横向重叠，先向外拖厚，确保两档缩放能覆盖相交与分离 */
  const grip = (await plan.locator('[data-resize-face="B"]').boundingBox())!
  const x = grip.x + grip.width / 2
  const y = grip.y + grip.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 16, y - 6, { steps: 3 })
  await page.mouse.up()
  await plan.hover({ position: { x: 247, y: 450 } })
  await page.mouse.wheel(0, -400)
  await expect.poll(/** 等待投影放大 */ async () => (await wall.boundingBox())!.height).toBeGreaterThan(420)
  const lifted = (await menu.boundingBox())!
  const arrow = plan.locator('[data-move-face="B"]')
  expect((await arrow.boundingBox())!.x).toBeLessThan(lifted.x + lifted.width)
  expect(lifted.y + lifted.height).toBeLessThan((await arrow.boundingBox())!.y)
  /* 继续放大到两者横向分离，菜单应回到墙心上方的原始间距 */
  await page.mouse.wheel(0, -700)
  await expect.poll(/** 等待手柄完成投影 */ async () => (await wall.boundingBox())!.height).toBeGreaterThan(1200)
  const body = (await wall.boundingBox())!
  const bar = (await menu.boundingBox())!
  expect((await arrow.boundingBox())!.x).toBeGreaterThan(bar.x + bar.width)
  expect(Math.abs(bar.y + bar.height + 32 - body.y - body.height / 2)).toBeLessThan(1)
  /* 平移到上边缘，墙仍部分可见，菜单不翻到下方或贴住视口 */
  await plan.hover({ position: { x: 60, y: 650 } })
  await page.mouse.down()
  await page.mouse.move(body.x - 50, 215, { steps: 5 })
  await page.mouse.up()
  await expect(wall).toBeInViewport()
  await expect(menu).not.toBeInViewport()
})

/** page 从平面和三维菜单分别进入自由移动，两侧共用候选并保留原墙身份 */
test('S3-3 菜单移动按墙心自由取点，冲突可重选，取消和撤销恢复原墙', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  for (const y of [450, 380]) {
    await tool.click()
    for (const x of [140, 355]) await plan.click({ position: { x, y } })
    await page.keyboard.press('Escape')
  }
  await plan.click({ position: { x: 200, y: 450 } })
  const marker = plan.locator('[data-wall-selection]')
  const id = (await marker.getAttribute('data-wall-selection'))!
  const path = plan.locator(`[data-plan-node-id="${id}"] path`)
  const original = (await path.getAttribute('d'))!
  const move = page.getByRole('button', { name: '移动', exact: true })
  const preview = plan.locator('[data-plan-placement-preview]')
  await expect(move).toHaveCount(1)
  const planMove = page.getByLabel('2D 视图', { exact: true }).locator('[data-action="move"]')
  await expect(planMove).toBeVisible()
  const canvas = scene.locator('canvas').first()
  await canvas.hover({ position: { x: 195, y: 400 } })
  await expect(scene.locator('[data-action="move"]')).toBeVisible()
  await expect(planMove).toHaveCount(0)
  await expect(move).toHaveCount(1)
  await expect(marker).toHaveAttribute('data-wall-selection', id)
  await plan.hover({ position: { x: 240, y: 260 } })
  await expect(planMove).toBeVisible()
  await expect(scene.locator('[data-action="move"]')).toHaveCount(0)
  /* 平移相机将墙完全移出画布，菜单留在原锚点并随视口裁剪 */
  await page.mouse.move(700, 260)
  await page.mouse.down()
  await page.mouse.move(700, 790, { steps: 6 })
  await expect(planMove).not.toBeInViewport()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(planMove).toBeVisible()
  await move.click()
  await expect(move).toHaveCount(0)
  await expect(page.locator('[data-move-face]')).toHaveCount(0)
  const snapping = page.getByRole('group', { name: '摆放吸附' })
  await expect(snapping.getByRole('button', { name: '网格吸附' })).toBeVisible()
  await expect(snapping.getByRole('button', { name: '网格步长 0.5 米' })).toBeVisible()
  await plan.hover({ position: { x: 292, y: 503 } })
  const outline = preview.locator('path')
  await expect(outline).toBeVisible()
  const halfMeter = (await outline.getAttribute('d'))!
  await page.keyboard.press('Control')
  await expect(snapping.getByRole('button', { name: '网格步长 0.25 米' })).toBeVisible()
  await expect(outline).not.toHaveAttribute('d', halfMeter)
  await plan.click({ position: { x: 290, y: 380 } })
  await expect(preview).toHaveAttribute('data-plan-placement-preview', 'invalid')
  await expect(page.getByText('与同层构件重叠', { exact: true })).toBeVisible()
  const obstacle = plan.locator(`[data-plan-node-id]:not([data-plan-node-id="${id}"])`)
  await expect(obstacle).toHaveAttribute('stroke', 'var(--editor-node-hover)')
  await plan.hover({ position: { x: 303, y: 504 } })
  await expect(obstacle).not.toHaveAttribute('stroke', 'var(--editor-node-hover)')
  await expect(preview).toHaveAttribute('data-plan-placement-preview', 'valid')
  await page.keyboard.press('Escape')
  await expect(path).toHaveAttribute('d', original)
  await expect(marker).toHaveAttribute('data-wall-selection', id)
  await expect(preview).toHaveCount(0)
  await expect(snapping).toHaveCount(0)

  /* 墙心靠近另一段墙的延长线，切换吸附时重新评估当前指针 */
  await move.click()
  await expect(snapping.getByRole('button', { name: '网格步长 0.25 米' })).toBeVisible()
  const near = { x: 249, y: 504 }
  await plan.hover({ position: near })
  await page.keyboard.press('Shift')
  await expect(snapping.getByRole('button', { name: '对齐线' })).toBeVisible()
  const guide = plan.locator('line[stroke="var(--editor-alignment-line)"]')
  await expect(guide).toHaveCount(1)
  const distance = (await guide.locator('..').locator('text').textContent())!
  await expect(scene.getByText(distance, { exact: true })).toBeVisible()
  const aligned = (await outline.getAttribute('d'))!
  await page.keyboard.press('Shift')
  await expect(snapping.getByRole('button', { name: '关闭吸附' })).toBeVisible()
  await expect(outline).not.toHaveAttribute('d', aligned)
  await expect(guide).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(guide).toHaveCount(0)

  /* 三维菜单启动，在平面确认一个偏离网格的双轴落点 */
  await canvas.click({ position: { x: 195, y: 400 } })
  await expect(scene.locator('[data-action="move"]')).toBeVisible()
  await move.click()
  await canvas.hover({ position: { x: 308, y: 504 } })
  await expect(preview).toHaveAttribute('data-plan-placement-preview', 'valid')
  const point = { x: 303, y: 504 }
  await plan.click({ position: point })
  await expect(marker).toHaveAttribute('data-wall-selection', id)
  await expect(path).not.toHaveAttribute('d', original)
  const frame = (await plan.boundingBox())!
  const bounds = (await path.boundingBox())!
  expect(Math.abs(bounds.x + bounds.width / 2 - frame.x - point.x)).toBeLessThan(1)
  expect(Math.abs(bounds.y + bounds.height / 2 - frame.y - point.y)).toBeLessThan(1)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(path).toHaveAttribute('d', original)
})

/** page 在分屏中交替拖动两端，验证取消、独立落点与接墙分段的历史边界 */
test('S3-4c 双视口端点共享预览，松手确认并一次撤销接墙', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 380 } })
  await page.keyboard.press('Escape')
  const neighbor = (await plan.locator('[data-plan-node-id]').getAttribute('data-plan-node-id'))!
  /* 在前墙出现前量取后墙端点的投影，后续从三维拖回同一处 */
  await plan.click({ position: { x: 220, y: 380 } })
  const sceneStart = scene.locator('[data-edit-endpoint="start"]')
  await expect(sceneStart).toBeVisible()
  const corner = (await sceneStart.boundingBox())!
  const opposite = (await scene.locator('[data-edit-endpoint="end"]').boundingBox())!
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 220, y: 450 } })
  const wallId = await plan
    .locator(`[data-plan-node-id]:not([data-plan-node-id="${neighbor}"])`)
    .getAttribute('data-plan-node-id')
  const path = plan.locator(`[data-plan-node-id="${wallId}"] path`)
  const original = (await path.getAttribute('d'))!
  const status = page.getByRole('status').filter({ hasText: '端点预览' })
  for (const view of [plan, scene]) {
    const key = view === plan ? 'start' : 'end'
    const handle = view.locator(`[data-edit-endpoint="${key}"]`)
    await expect(handle).toBeVisible()
    const scenePoint = scene.locator(`[data-edit-endpoint="${key}"]`)
    await expect(scenePoint).toBeVisible()
    const before = (await scenePoint.boundingBox())!
    await handle.hover()
    await page.mouse.down()
    const box = (await handle.boundingBox())!
    await page.mouse.move(box.x + box.width / 2 + 34, box.y + box.height / 2 - 30)
    if (view === plan) {
      await expect(status).toContainText('网格 0.5 m')
      await page.keyboard.press('Control')
    }
    await expect(status).toContainText('网格 0.25 m')
    await expect.poll(/** 两侧拖动都要驱动三维抓点 */ async () => {
      const current = (await scenePoint.boundingBox())!
      return Math.hypot(
        current.x - before.x + (current.width - before.width) / 2,
        current.y - before.y + (current.height - before.height) / 2,
      )
    }).toBeGreaterThan(2)
    await expect(path).not.toHaveAttribute('d', original)
    const snapped = (await path.getAttribute('d'))!
    await page.keyboard.down('Alt')
    await expect(status).toContainText('· 自由 ·', { timeout: 3000 })
    await expect(path).not.toHaveAttribute('d', snapped)
    await page.keyboard.up('Alt')
    await expect(path).toHaveAttribute('d', snapped)
    await expect(page.locator('[data-edit-endpoint]')).toHaveCount(2)
    await expect(page.locator('[data-resize-face]')).toHaveCount(0)
    if (view === plan) {
      await page.keyboard.press('Shift')
      await expect(status).toContainText('对齐线')
      await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height / 2 + 24)
      /* 竖直 SVG 线的包围盒宽度为零，直接核对两端的楼层坐标与可见标注 */
      const guide = plan.locator('line[stroke="var(--editor-alignment-line)"]').first()
      await expect(guide).toBeAttached()
      await expect(guide).toHaveAttribute('x1', (await guide.getAttribute('x2'))!)
      await expect(guide).not.toHaveAttribute('y1', (await guide.getAttribute('y2'))!)
      await expect(guide.locator('..').locator('text')).toBeVisible()
      await page.keyboard.press('Shift')
      await expect(status).toContainText('· 自由 ·')
      await page.keyboard.press('Shift')
      await expect(status).toContainText('网格 0.25 m')
      await page.keyboard.press('Escape')
    }
    await page.mouse.up()
    await expect(status).toHaveCount(0)
    await expect(path).toHaveAttribute('d', view === plan ? original : snapped)
    await expect(page.locator('[data-edit-endpoint]')).toHaveCount(4)
  }
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '重做', exact: true })
  await undo.click()
  await expect(path).toHaveAttribute('d', original)
  await plan.click({ position: { x: 220, y: 450 } })
  await sceneStart.hover()
  await page.mouse.down()
  await page.mouse.move(
    corner.x + corner.width / 2 + (opposite.x - corner.x) / 4,
    corner.y + corner.height / 2 - 8,
  )
  await expect(scene.getByText('On wall', { exact: true })).toBeVisible()
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await expect(scene.getByText('Endpoint', { exact: true })).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('[data-edit-endpoint="start"]')).toHaveCount(2)
  await expect(page.locator('[data-edit-endpoint="end"]')).toHaveCount(0)
  /* 公共角与接墙前的独立墙底角共用投影位置，不能跳到墙顶 */
  await expect(sceneStart).toBeVisible()
  await expect.poll(/** 比较抓点中心，忽略悬停缩放 */ async () => {
    const joint = (await sceneStart.boundingBox())!
    return Math.hypot(
      joint.x - corner.x + (joint.width - corner.width) / 2,
      joint.y - corner.y + (joint.height - corner.height) / 2,
    )
  }).toBeLessThan(1)
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(2)
  await undo.click()
  await expect(path).toHaveAttribute('d', original)
  await plan.click({ position: { x: 220, y: 450 } })
  const host = plan.locator(`[data-plan-node-id="${neighbor}"] path`)
  const bounds = (await host.boundingBox())!
  const grip = (await plan.locator('[data-edit-endpoint="start"]').boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2 + 8, grip.y + grip.height / 2)
  await page.mouse.down()
  /* 从右缘抓取，指针距正式端点 10 px，补偿后的墙端距它 18 px */
  await page.mouse.move(bounds.x - 10, bounds.y + bounds.height / 2)
  await expect(plan.getByText('Endpoint', { exact: true })).toBeVisible({ timeout: 3000 })
  for (const [ratio, label] of [[0, 'Endpoint'], [0.5, 'Midpoint'], [0.25, 'On wall']] as const) {
    await page.mouse.move(bounds.x + bounds.width * ratio, bounds.y + bounds.height / 2)
    await expect(plan.getByText(label, { exact: true })).toBeVisible()
    await expect(scene.getByText(label, { exact: true })).toBeVisible()
    await expect(status).toContainText('松手确认')
    await expect(plan.locator('[data-plan-node-id]')).toHaveCount(2)
  }
  await page.mouse.up()
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(3)
  await expect(path).not.toHaveAttribute('d', original)
  /* C4 墙身接入后保留沿贯通轴滑动的公共起点，另一端仍受连接墙规则约束 */
  await expect(plan.locator('[data-edit-endpoint="start"]')).toBeVisible()
  await expect(plan.locator('[data-edit-endpoint="end"]')).toHaveCount(0)
  await undo.click()
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(2)
  await expect(path).toHaveAttribute('d', original)
  await redo.click()
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(3)
})

/** page 在真实分屏里从菜单和属性栏弯墙，核对同步接角、取消、单步历史与文件重开 */
test('S3-B2 矩形单边弯曲保留两侧接角和原墙身份', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, 0], [3, 4])
  const scene = page.getByLabel('3D 视图')
  const paths = plan.locator('[data-plan-node-id] path')
  await expect(paths).toHaveCount(4)
  /** 按原始墙序核对主墙和两侧邻墙，固定对墙不得移动 */
  function geometry() {
    return paths.evaluateAll(/** nodes 是本层正式墙或其预览 */ (nodes) =>
      nodes.map(/** path 提供渲染后的楼层轮廓 */ (path) => path.getAttribute('d')))
  }
  const before = await geometry()
  await plan.click({ position: { x: 220, y: 450 } })
  const panel = scene.locator('[data-inspector-node-id]')
  const id = await panel.getAttribute('data-inspector-node-id')
  const field = panel.getByRole('button', { name: /^弓高/ })
  const input = panel.getByRole('textbox', { name: '弓高 (m)' })
  const preview = plan.locator('[data-plan-placement-preview="valid"] path')
  await page.getByRole('button', { name: '弧度', exact: true }).click()
  await plan.hover({ position: { x: 248, y: 414 } })
  await expect(preview).toHaveAttribute('d', /A/)
  await expect(paths.nth(1)).not.toHaveAttribute('d', before[1]!)
  await expect(paths.nth(3)).not.toHaveAttribute('d', before[3]!)
  await page.keyboard.press('Escape')
  await expect.poll(geometry).toEqual(before)
  await field.click()
  await input.fill('0.5')
  await expect(preview).toHaveAttribute('d', /A/)
  const expected = await preview.getAttribute('d')
  await input.press('Enter')
  await expect(paths.first()).toHaveAttribute('d', expected!)
  const bent = await geometry()
  expect(bent[2]).toBe(before[2])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(geometry).toEqual(before)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect.poll(geometry).toEqual(bent)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const buffer = await readFile(await (await pending).path())
  expect(JSON.parse(buffer.toString()).nodes[id!].curveOffset).toBe(0.5)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  page.once('dialog', /** dialog 确认重开本次导出的文档 */ (dialog) => dialog.accept())
  await (await chooser).setFiles({ name: 'gl-scene.json', mimeType: 'application/json', buffer })
  await expect(plan).toHaveCount(0)
  await page.getByRole('button', { name: 'Split' }).click()
  await expect.poll(geometry).toEqual(bent)
  await scene.locator('canvas').first().click({ position: { x: 245, y: 375 } })
  await expect(panel).toHaveAttribute('data-inspector-node-id', id!)
  await expect(plan.locator('[data-wall-selection]')).toHaveAttribute('data-wall-selection', id!)
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
})

/** page 在矩形相邻边上分别用菜单和精确输入取点，撤销与文件重开核对整组轮廓 */
test('S3-B3-3 相邻第二面改弯共享双视口预览与一步历史', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, 0], [3, 4])
  const split = page.getByRole('button', { name: 'Split' })
  const scene = page.getByLabel('3D 视图')
  const paths = plan.locator('[data-plan-node-id] path')
  const panel = scene.locator('[data-inspector-node-id]')
  const field = panel.getByRole('button', { name: /^弓高/ })
  const input = panel.getByRole('textbox', { name: '弓高 (m)' })
  const preview = plan.locator('[data-plan-placement-preview="valid"] path')
  /** 读取四条独立墙带，避免只验证选中墙而遗漏邻墙接缝 */
  function geometry() {
    return paths.evaluateAll(/** nodes 保留原墙序 */ (nodes) =>
      nodes.map(/** path 为当前墙轮廓 */ (path) => path.getAttribute('d')))
  }
  await plan.click({ position: { x: 220, y: 450 } })
  await field.click()
  await input.fill('0.5')
  await input.press('Enter')
  await expect(paths.first()).toHaveAttribute('d', /A/)
  const single = await geometry()
  await plan.click({ position: { x: 355, y: 520 } })
  await expect(field).toBeVisible()
  const id = (await panel.getAttribute('data-inspector-node-id'))!
  await page.getByRole('button', { name: '弧度', exact: true }).click()
  await plan.hover({ position: { x: 380, y: 520 } })
  await expect(preview).toHaveAttribute('d', /A/)
  await expect(paths.first()).not.toHaveAttribute('d', single[0]!)
  await page.keyboard.press('Escape')
  await expect.poll(geometry).toEqual(single)
  await scene.locator('canvas').first().hover({ position: { x: 80, y: 260 } })
  await scene.locator('[data-action="curve"]').click()
  await scene.locator('canvas').first().hover({ position: { x: 245, y: 475 } })
  await expect(preview).toHaveAttribute('d', /A/)
  const picked = await preview.getAttribute('d')
  await scene.locator('canvas').first().click({ position: { x: 245, y: 475 } })
  await expect(paths.nth(1)).toHaveAttribute('d', picked!)
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  await undo.click()
  await expect.poll(geometry).toEqual(single)
  await plan.click({ position: { x: 355, y: 520 } })
  await expect(panel).toHaveAttribute('data-inspector-node-id', id)
  await field.click()
  await input.fill('0.25')
  await expect(preview).toHaveAttribute('d', /A/)
  const expected = await preview.getAttribute('d')
  const first = await paths.first().getAttribute('d')
  expect(first).not.toBe(single[0])
  await input.press('Enter')
  await expect(paths.nth(1)).toHaveAttribute('d', expected!)
  await expect(paths.first()).toHaveAttribute('d', first!)
  const double = await geometry()
  await undo.click()
  await expect.poll(geometry).toEqual(single)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect.poll(geometry).toEqual(double)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const buffer = await readFile(await (await pending).path())
  expect(JSON.parse(buffer.toString()).nodes[id].curveOffset).toBe(0.25)
  await undo.click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  page.once('dialog', /** dialog 确认替换为本次导出的双弧场景 */ (dialog) => dialog.accept())
  await (await chooser).setFiles({ name: 'gl-scene.json', mimeType: 'application/json', buffer })
  await expect(plan).toHaveCount(0)
  await split.click()
  await expect.poll(geometry).toEqual(double)
})

/** page 在相邻两边弯曲后继续编辑第二面，核对取消、精确反向、拉直和原墙身份 */
test('S3-B4 多弧组再次改弯与拉直共享预览，失焦和 Esc 不写历史', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, 0], [3, 4])
  const panel = page.getByLabel('3D 视图').locator('[data-inspector-node-id]')
  const paths = plan.locator('[data-plan-node-id] path')
  const field = panel.getByRole('button', { name: /^弓高/ })
  const input = panel.getByRole('textbox', { name: '弓高 (m)' })
  const preview = plan.locator('[data-plan-placement-preview="valid"] path')
  /** text 保留输入符号与小数位，index 指定应与预览重合的原墙 */
  async function confirmOffset(text: string, index: number) {
    await field.click()
    await input.fill(text)
    await expect(preview).toHaveCount(1)
    const expected = (await preview.getAttribute('d'))!
    await input.press('Enter')
    await expect(paths.nth(index)).toHaveAttribute('d', expected)
    await expect(preview).toHaveCount(0)
  }
  await plan.click({ position: { x: 220, y: 450 } })
  await confirmOffset('0.5', 0)
  const single = await paths.first().getAttribute('d')
  await plan.click({ position: { x: 355, y: 520 } })
  await confirmOffset('0.25', 1)
  const id = (await panel.getAttribute('data-inspector-node-id'))!
  const double = (await paths.nth(1).getAttribute('d'))!
  const seam = (await paths.first().getAttribute('d'))!
  for (const cancel of ['Escape', 'blur']) {
    await field.click()
    await input.fill('-0.5')
    await expect(preview).not.toHaveAttribute('d', double)
    await expect(paths.first()).not.toHaveAttribute('d', seam)
    if (cancel === 'Escape') await input.press('Escape')
    else await input.blur()
    await expect(preview).toHaveCount(0)
    await expect(paths.nth(1)).toHaveAttribute('d', double)
    await expect(paths.first()).toHaveAttribute('d', seam)
  }
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const redo = page.getByRole('button', { name: '重做', exact: true })
  await undo.click()
  await expect(paths.first()).toHaveAttribute('d', single!)
  await redo.click()
  await expect(paths.nth(1)).toHaveAttribute('d', double)
  await plan.click({ position: { x: 364, y: 520 } })
  await expect(panel).toHaveAttribute('data-inspector-node-id', id)
  await page.getByRole('button', { name: '弧度', exact: true }).click()
  await plan.hover({ position: { x: 335, y: 520 } })
  await expect(preview).toHaveAttribute('d', /A/)
  const picked = (await preview.getAttribute('d'))!
  await plan.click({ position: { x: 335, y: 520 } })
  await expect(paths.nth(1)).toHaveAttribute('d', picked)
  for (const value of ['+0.50', '-0.50', '0.001', '-0.001']) {
    await confirmOffset(value, 1)
    await expect(paths.nth(1)).toHaveAttribute('d', /A/)
  }
  const shallow = (await paths.nth(1).getAttribute('d'))!
  await confirmOffset('0', 1)
  await expect(panel).toHaveAttribute('data-inspector-node-id', id)
  await expect(paths.nth(1)).not.toHaveAttribute('d', /A/)
  await expect(paths.first()).toHaveAttribute('d', single!)
  await undo.click()
  await expect(paths.nth(1)).toHaveAttribute('d', shallow)
  await redo.click()
  await expect(paths.first()).toHaveAttribute('d', single!)
})

/** page 从两个视口的菜单分别改弯分支斜墙，属性栏反向输入后拉直，核对接缝和历史 */
test('S3-C5 斜墙保留 T 点，双视口弯曲与拉直共享草稿', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-3, -3], end: [3, -3] },
    AC: { start: [-3, -3], end: [0, 1] },
    CD: { start: [0, 1], end: [1.5, 3] },
    CB: { start: [0, 1], end: [3, -3] },
  })
  const scene = page.getByLabel('3D 视图')
  const path = plan.locator('[data-plan-node-id="CB"] path')
  const side = plan.locator('[data-plan-node-id="CD"] path')
  const original = (await path.getAttribute('d'))!
  const joint = (await side.getAttribute('d'))!
  const preview = plan.locator('[data-plan-placement-preview="valid"] path')
  await path.click()
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
  const target = await path.evaluate(/** node 将弦外落点投影到可见平面 */ (node) => {
    const { x, y } = new DOMPoint(1, -1.5).matrixTransform((node as SVGPathElement).getScreenCTM()!)
    return { x, y }
  })
  for (const view of [plan, scene]) {
    if (view === scene) await scene.locator('canvas').hover({ position: { x: 80, y: 260 } })
    if (view === plan) await page.getByRole('button', { name: '弧度', exact: true }).click()
    else await scene.locator('[data-action="curve"]').click()
    await page.mouse.move(target.x, target.y)
    await expect(preview).toHaveAttribute('d', /A/)
    await expect(side).not.toHaveAttribute('d', joint)
    const draft = (await preview.getAttribute('d'))!
    if (view === plan) await page.keyboard.press('Escape')
    else await page.mouse.click(target.x, target.y)
    await expect(path).toHaveAttribute('d', view === plan ? original : draft)
  }
  const panel = scene.locator('[data-inspector-node-id="CB"]')
  const input = panel.getByRole('textbox', { name: '弓高 (m)' })
  for (const value of ['0.2', '-0.2', '0']) {
    await panel.getByRole('button', { name: /^弓高/ }).click()
    await input.fill(value)
    await expect(preview).toHaveCount(1)
    const draft = (await preview.getAttribute('d'))!
    await input.press('Enter')
    await expect(path).toHaveAttribute('d', draft)
  }
  await expect(path).toHaveAttribute('d', original)
  await expect(side).toHaveAttribute('d', joint)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(path).toHaveAttribute('d', /A/)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(path).toHaveAttribute('d', original)
})

/** page 在两侧分别单帧推过平行墙，检查受阻保持、取消、回移和重做 */
test('S3-C7 双视口推墙越障停在首次接触位置，回拖恢复跟随', async ({ page }) => {
  const plan = await openMergeScene(page, {
    selected: { start: [-2, 0], end: [2, 0] },
    obstacle: { start: [-2, 1], end: [2, 1] },
  })
  const scene = page.getByLabel('3D 视图')
  const wall = plan.locator('[data-plan-node-id="selected"] path')
  const original = (await wall.getAttribute('d'))!
  await wall.click()
  const status = page.getByRole('status').filter({ hasText: '墙体平移' })
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  for (const view of [plan, scene]) {
    const grip = view.locator('[data-move-face="A"]')
    await expect(grip).toBeVisible()
    const a = (await grip.boundingBox())!
    const b = (await view.locator('[data-move-face="B"]').boundingBox())!
    const x = a.x + a.width / 2
    const y = a.y + a.height / 2
    const dx = x - b.x - b.width / 2
    const dy = y - b.y - b.height / 2
    /** pixels 为沿手柄投影轴的一次跳动，不插入中间事件 */
    async function push(pixels: number) {
      const k = pixels / Math.hypot(dx, dy)
      await page.mouse.move(x + dx * k, y + dy * k)
    }
    await page.mouse.move(x, y)
    await page.mouse.down()
    await push(100)
    await expect(status).toContainText('0.800 m')
    await expect(page.locator('[data-conflict-node-id="obstacle"]')).toBeVisible()
    const stopped = (await wall.getAttribute('d'))!
    expect(stopped).not.toBe(original)
    await push(130)
    await expect(wall).toHaveAttribute('d', stopped)
    if (view === plan) {
      await page.mouse.up()
      await expect(wall).toHaveAttribute('d', original)
      await expect(undo).toBeDisabled()
    } else {
      await push(8)
      await expect(status).toContainText('松手确认')
      const safe = (await wall.getAttribute('d'))!
      expect(safe).not.toBe(stopped)
      await page.mouse.up()
      await expect(wall).toHaveAttribute('d', safe)
      await undo.click()
      await expect(wall).toHaveAttribute('d', original)
      await page.getByRole('button', { name: '重做', exact: true }).click()
      await expect(wall).toHaveAttribute('d', safe)
    }
  }
})

/** page 在整墙 AD 上拖动支墙 CB，核对两侧抓点、接缝和最终写入的原墙身份 */
test('S3-C4 墙身接入后双视口沿轴滑动，整墙只更新收口', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-3, -3], end: [3, -3] },
    AD: { start: [-3, -3], end: [1.5, 3] },
    CB: { start: [0, 1], end: [3, -3] },
  })
  const scene = page.getByLabel('3D 视图')
  const host = plan.locator('[data-plan-node-id="AD"] path')
  const original = await host.getAttribute('d')
  await plan.locator('[data-plan-node-id="CB"] path').click()
  for (const view of [plan, scene]) {
    const grip = view.locator('[data-edit-endpoint="start"]')
    await expect(grip).toBeVisible()
    await grip.hover()
    const box = (await grip.boundingBox())!
    await page.keyboard.down('Alt')
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2 + 17, { steps: 4 })
    await expect(page.getByRole('status').filter({ hasText: '沿贯通轴滑动' })).toContainText('松手确认')
    await expect(host).not.toHaveAttribute('d', original!)
    const draft = await host.getAttribute('d')
    if (view === plan) await page.keyboard.press('Escape')
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await expect(host).toHaveAttribute('d', (view === plan ? original : draft)!)
  }
  const saved = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const { AD, CB } = JSON.parse(await readFile(await (await saved).path(), 'utf8')).nodes
  expect(AD).toMatchObject({ start: [-3, -3], end: [1.5, 3] })
  expect(CB.start).not.toEqual([0, 1])
  expect(CB.start[0] * 4).toBeCloseTo((CB.start[1] - 1) * 3, 10)
  expect(CB.end).toEqual([3, -3])
})

/** page 用同一弧弧角复验平面拖动、三维墙底抓点、取消、正式提交与历史 */
test('S3-B5 双视口拖动弧墙公共端只移动两面墙的同一端', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-4, 2], end: [0, 2], curveOffset: -0.3 },
    BC: { start: [0, 2], end: [0, -2], curveOffset: -0.2 },
  })
  const scene = page.getByLabel('3D 视图')
  const panel = scene.locator('[data-inspector-node-id="AB"]')
  const paths = plan.locator('[data-plan-node-id] path')
  /** 对比两面墙的真实弧带，排除选中标记与量测线 */
  function geometry() {
    return paths.evaluateAll(/** nodes 按原有顺序读取两墙轮廓 */ (nodes) =>
      nodes.map(/** path 为当前弧带 */ (path) => path.getAttribute('d')))
  }
  const before = await geometry()
  const first = plan.locator('[data-plan-node-id="AB"] path')
  await expect(first).toHaveAttribute('d', /A/)
  const middle = await first.evaluate(/** element 将 AB 弧中点投影到当前视口 */ (element) => {
    const { x, y } = new DOMPoint(-2, 2.3).matrixTransform((element as SVGPathElement).getScreenCTM()!)
    return { x, y }
  })
  await page.mouse.click(middle.x, middle.y)
  await expect(panel).toBeVisible()
  await expect(plan.locator('[data-edit-endpoint="start"]')).toHaveCount(0)
  await expect(plan.locator('[data-move-face]')).toHaveCount(2)
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  for (const view of [plan, scene]) {
    const grip = view.locator('[data-edit-endpoint="end"]')
    await expect(grip).toBeVisible()
    await grip.hover()
    const rect = (await grip.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width / 2 + 17, rect.y + rect.height / 2 - 12, { steps: 4 })
    await expect(page.getByRole('status').filter({ hasText: '公共角' })).toContainText('松手确认')
    await expect(paths.first()).not.toHaveAttribute('d', before[0]!)
    await expect(paths.last()).not.toHaveAttribute('d', before[1]!)
    const draft = await geometry()
    if (view === plan) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect.poll(geometry).toEqual(view === plan ? before : draft)
    await expect(panel).toBeVisible()
    if (view === scene) {
      await undo.click()
      await expect.poll(geometry).toEqual(before)
      await page.getByRole('button', { name: '重做', exact: true }).click()
      await expect.poll(geometry).toEqual(draft)
    }
  }
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const { AB, BC } = JSON.parse(await readFile(await (await pending).path(), 'utf8')).nodes
  expect(AB.end).toEqual(BC.start)
  expect(AB.end).not.toEqual([0, 2])
  expect(AB).toMatchObject({ start: [-4, 2], curveOffset: -0.3 })
  expect(BC).toMatchObject({ end: [0, -2], curveOffset: -0.2 })
})

/** page 从双弧角的弧中点调厚，检查邻弧随动、取消、精确值和单步历史 */
test('S3-B6 连接弧墙双视口对称调厚，弓高与远端不动', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-4, 2], end: [0, 2], curveOffset: -0.5 },
    BC: { start: [0, 2], end: [0, -2], curveOffset: -0.2 },
  })
  const scene = page.getByLabel('3D 视图')
  const panel = scene.locator('[data-inspector-node-id="AB"]')
  const wall = plan.locator('[data-plan-node-id="AB"] path')
  const neighbor = plan.locator('[data-plan-node-id="BC"] path')
  const field = panel.getByRole('button', { name: /^厚度/ })
  const input = panel.getByRole('textbox', { name: '厚度 (m)' })
  /** 取实际路径核对每一次预览与提交 */
  async function outlines() {
    return [await wall.getAttribute('d'), await neighbor.getAttribute('d')]
  }
  const center = await wall.evaluate(/** element 把弧中点投影到当前平面视口 */ (element) => {
    const { x, y } = new DOMPoint(-2, 2.5).matrixTransform((element as SVGPathElement).getScreenCTM()!)
    return { x, y }
  })
  await page.mouse.click(center.x, center.y)
  await expect(field).toHaveText('0.20 m')
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  const original = await outlines()
  await field.click()
  await input.fill('8.5')
  await input.press('Enter')
  await expect(input).toHaveAttribute('aria-invalid', 'true')
  await input.fill('0.30')
  await expect(wall).not.toHaveAttribute('d', original[0]!)
  await expect(neighbor).not.toHaveAttribute('d', original[1]!)
  const preview = await outlines()
  await input.press('Enter')
  await expect(field).toHaveText('0.30 m')
  await expect.poll(outlines).toEqual(preview)
  await expect(panel.getByRole('button', { name: /^弓高/ })).toContainText('-0.5 m')
  for (const view of [plan, scene]) {
    const dot = view.locator('[data-resize-face="A"]')
    await expect(dot).toBeVisible()
    await dot.hover()
    const rect = (await dot.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    if (view === plan) {
      expect(Math.abs(x - center.x)).toBeLessThan(1)
      expect(y).toBeGreaterThan(center.y)
    }
    await page.mouse.down()
    await page.mouse.move(x, y + 4, { steps: 3 })
    await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toContainText('松手确认')
    await expect(neighbor).not.toHaveAttribute('d', preview[1]!)
    const drag = await outlines()
    if (view === plan) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect.poll(outlines).toEqual(view === plan ? preview : drag)
  }
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  await undo.click()
  await expect.poll(outlines).toEqual(preview)
  await undo.click()
  await expect.poll(outlines).toEqual(original)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect.poll(outlines).toEqual(preview)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const { AB, BC } = JSON.parse(await readFile(await (await pending).path(), 'utf8')).nodes
  expect(AB).toMatchObject({ start: [-4, 2], end: [0, 2], curveOffset: -0.5, thickness: 0.3 })
  expect(BC).toMatchObject({ start: [0, 2], end: [0, -2], curveOffset: -0.2, thickness: 0.2 })
})

/** page 在同一弧墙上从平面和三维推移，邻弧远端与对墙共用实时接缝 */
test('S3-B7 弧中点箭头推移，整组预览、取消和单步历史一致', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-4, 2], end: [0, 2], curveOffset: -0.5 },
    BC: { start: [0, 2], end: [0, -2], curveOffset: -0.2 },
    CD: { start: [0, -2], end: [-4, -2] },
    DA: { start: [-4, -2], end: [-4, 2] },
  })
  const scene = page.getByLabel('3D 视图')
  const panel = scene.locator('[data-inspector-node-id="AB"]')
  const wall = plan.locator('[data-plan-node-id="AB"] path')
  const center = await wall.evaluate(/** path 提供弧中点投影 */ (path) => {
    const { x, y } = new DOMPoint(-2, 2.5).matrixTransform((path as SVGPathElement).getScreenCTM()!)
    return { x, y }
  })
  await page.mouse.click(center.x, center.y)
  await expect(panel).toBeVisible()
  await expect(panel.getByText('起点邻墙长', { exact: true })).toHaveCount(1)
  await expect(panel.getByText('终点邻墙弦长', { exact: true })).toHaveCount(1)
  await expect(panel.getByText('终点邻墙长', { exact: true })).toHaveCount(0)
  /** 同一墙序下比较全部轮廓，包括只刷新接缝的固定对边 */
  function outlines() {
    return plan.locator('[data-plan-node-id] path').evaluateAll(
      /** paths 对应原始四条边 */ (paths) => paths.map(/** path 为本帧墙带 */ (path) => path.getAttribute('d')),
    )
  }
  const steps = [await outlines()]
  /** view 指定抓取视口，dy 是屏幕纵向总位移，cancel 为真时撤销本次预览 */
  async function push(view: typeof plan, dy: number, cancel = false) {
    const grip = view.locator('[data-move-face="A"]')
    await expect(grip).toBeVisible()
    await grip.hover()
    const rect = (await grip.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    await page.mouse.down()
    await page.mouse.move(x, y + dy, { steps: 4 })
    await expect(page.getByRole('status').filter({ hasText: '墙体平移' })).toContainText('松手确认')
    await expect.poll(outlines).not.toEqual(steps.at(-1))
    const preview = await outlines()
    for (const [i, path] of preview.entries()) expect(path).not.toBe(steps.at(-1)![i])
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    if (!cancel) steps.push(preview)
    await expect.poll(outlines).toEqual(steps.at(-1))
    await expect(panel.getByRole('button', { name: /^弓高/ })).toContainText('-0.5 m')
  }
  await push(plan, 15, true)
  await push(plan, 18)
  await push(scene, -9)
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  await undo.click()
  await expect.poll(outlines).toEqual(steps[1])
  await undo.click()
  await expect.poll(outlines).toEqual(steps[0])
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect.poll(outlines).toEqual(steps[1])
})

/** page 在 L 接上从平面菜单取点验证越界限位，撤销后改用三维菜单 */
test('S3-B2 L 接菜单限位、回移和三维取点共用接缝', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[140, 450], [355, 450], [355, 450], [355, 592]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const paths = plan.locator('[data-plan-node-id] path')
  await expect(paths).toHaveCount(2)
  const original = await paths.last().getAttribute('d')
  await plan.click({ position: { x: 220, y: 450 } })
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
  await page.getByRole('button', { name: '弧度', exact: true }).click()
  const preview = plan.locator('[data-plan-placement-preview="valid"] path')
  await plan.hover({ position: { x: 240, y: 486 } })
  await expect(preview).toHaveAttribute('d', /A/)
  const small = await preview.getAttribute('d')
  await plan.hover({ position: { x: 240, y: 625 } })
  await expect(preview).not.toHaveAttribute('d', small!)
  const limit = (await preview.getAttribute('d'))!
  expect(limit).toContain('A')
  await plan.hover({ position: { x: 240, y: 715 } })
  await expect(preview).toHaveAttribute('d', limit)
  await plan.hover({ position: { x: 240, y: 486 } })
  await expect(preview).toHaveAttribute('d', small!)
  await plan.click({ position: { x: 240, y: 625 } })
  await expect(paths.first()).toHaveAttribute('d', limit)
  await expect(paths.last()).not.toHaveAttribute('d', original!)
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
  /* 再次从菜单修改已弯曲的墙，取消时还原刚确认的轮廓 */
  await page.getByRole('button', { name: '弧度', exact: true }).click()
  await plan.hover({ position: { x: 240, y: 414 } })
  await expect(preview).not.toHaveAttribute('d', limit)
  await page.keyboard.press('Escape')
  await expect(paths.first()).toHaveAttribute('d', limit)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(paths.last()).toHaveAttribute('d', original!)
  await plan.click({ position: { x: 220, y: 450 } })
  await scene.locator('canvas').first().hover({ position: { x: 80, y: 260 } })
  await scene.locator('[data-action="curve"]').click()
  await scene.locator('canvas').first().hover({ position: { x: 245, y: 405 } })
  await expect(plan.locator('[data-plan-placement-preview="valid"] path')).toHaveAttribute('d', /A/)
  await scene.locator('canvas').first().click({ position: { x: 245, y: 405 } })
  await expect(paths.first()).toHaveAttribute('d', /A/)
  await expect(paths.last()).not.toHaveAttribute('d', original!)
})

/** page 在分屏绘制两面 L 接墙，验证两侧箭头共用接角、邻墙远端与同一步历史 */
test('S3-A3 等高直角推墙同步预览，取消和撤销恢复两面墙', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[140, 450], [355, 450], [355, 450], [355, 592]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const walls = plan.locator('[data-plan-node-id]')
  await expect(walls).toHaveCount(2)
  const id = (await walls.first().getAttribute('data-plan-node-id'))!
  const otherId = (await walls.last().getAttribute('data-plan-node-id'))!
  const main = plan.locator(`[data-plan-node-id="${id}"] path`)
  const linked = plan.locator(`[data-plan-node-id="${otherId}"] path`)
  const original = (await main.getAttribute('d'))!
  const neighbor = (await linked.getAttribute('d'))!
  const panel = scene.locator('[data-inspector-node-id]')
  const status = page.getByRole('status').filter({ hasText: '墙体平移' })
  const select = { position: { x: 220, y: 450 } }
  await plan.click(select)
  await expect(panel).toHaveAttribute('data-inspector-node-id', id)
  const length = panel.getByText('邻墙长', { exact: true }).locator('..')
  await expect(length).toContainText('4.000 m')
  await expect(page.locator('[data-edit-endpoint="end"]')).toHaveCount(2)
  await expect(page.locator('[data-edit-endpoint="start"]')).toHaveCount(0)
  await expect(plan.locator('[data-curve-offset-handle]')).toHaveCount(0)
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  await expect(page.getByRole('button', { name: '移动', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: '弧度', exact: true })).toBeEnabled()

  /** view 指定抓取侧，face 决定推向或远离固定端，pixels 为投影位移 */
  async function push(view: typeof plan, face: 'A' | 'B', pixels: number) {
    const arrow = view.locator(`[data-move-face="${face}"]`)
    const peer = view.locator(`[data-move-face="${face === 'A' ? 'B' : 'A'}"]`)
    await expect(arrow).toBeVisible()
    await expect(peer).toBeVisible()
    const a = (await arrow.boundingBox())!
    const b = (await peer.boundingBox())!
    const x = a.x + a.width / 2
    const y = a.y + a.height / 2
    const dx = x - b.x - b.width / 2
    const dy = y - b.y - b.height / 2
    const scale = pixels / Math.hypot(dx, dy)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx * scale, y + dy * scale, { steps: 3 })
  }

  /* 默认相机下截取邻墙靠近接点的外侧边缘，避开主墙、属性面板和手柄 */
  const canvas = (await scene.locator('canvas').first().boundingBox())!
  /** 邻墙缩短时该区域应露出场地，Esc 后恢复同样的三维墙身 */
  async function cornerPixels() {
    const clip = { x: canvas.x + canvas.width / 2 + 120, y: canvas.y + canvas.height / 2 - 65, width: 14, height: 8 }
    return (await page.screenshot({ clip })).toString('base64')
  }
  await expect(scene.locator('[data-move-face="A"]')).toBeVisible()
  const before = await cornerPixels()
  await push(plan, 'A', 54)
  await expect(status).toContainText('松手确认')
  await expect(linked).not.toHaveAttribute('d', neighbor)
  await expect.poll(cornerPixels).not.toBe(before)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(main).toHaveAttribute('d', original)
  await expect(linked).toHaveAttribute('d', neighbor)
  await expect.poll(cornerPixels).toBe(before)
  await push(plan, 'A', 170)
  /* C7 先到达直角净长边界，继续越过邻墙远端也保留同一组轮廓 */
  await expect(status).toContainText('3.800 m · 当前位移无法保持完整直角')
  const boundary = await main.getAttribute('d')
  expect(boundary).not.toBe(original)
  await page.mouse.move(350, 690)
  await expect(status).toContainText('3.800 m')
  await expect(main).toHaveAttribute('d', boundary!)
  await page.mouse.up()
  await expect(main).toHaveAttribute('d', original)
  await expect(linked).toHaveAttribute('d', neighbor)

  const undo = page.getByRole('button', { name: '撤销', exact: true })
  for (const view of [plan, scene]) {
    await push(view, view === plan ? 'A' : 'B', 24)
    await expect(status).toContainText('松手确认')
    await expect(main).not.toHaveAttribute('d', original)
    await expect(linked).not.toHaveAttribute('d', neighbor)
    await expect(length).not.toContainText('4.000 m')
    const moved = (await main.getAttribute('d'))!
    const stretched = (await linked.getAttribute('d'))!
    await page.mouse.up()
    await expect(status).toHaveCount(0)
    await expect(panel).toHaveAttribute('data-inspector-node-id', id)
    await expect(main).toHaveAttribute('d', moved)
    await expect(linked).toHaveAttribute('d', stretched)
    await undo.click()
    await expect(main).toHaveAttribute('d', original)
    await expect(linked).toHaveAttribute('d', neighbor)
    await page.getByRole('button', { name: '重做', exact: true }).click()
    await expect(main).toHaveAttribute('d', moved)
    await expect(linked).toHaveAttribute('d', stretched)
    await undo.click()
    await plan.click(select)
  }

  /* 抓住箭头时用键盘切层，旧指针松开不应把候选写回原层 */
  await push(plan, 'A', 24)
  await expect(status).toContainText('松手确认')
  const floor = page.getByRole('button', { name: /^楼层/ })
  await floor.press('Enter')
  await page.getByRole('button', { name: /^2 层/ }).press('Enter')
  await expect(status).toHaveCount(0)
  await expect(page.locator('[data-move-face]')).toHaveCount(0)
  await page.mouse.up()
  await expect(walls).toHaveCount(0)
  await floor.click()
  await page.getByRole('button', { name: /^1 层/ }).click()
  await expect(main).toHaveAttribute('d', original)
  await expect(linked).toHaveAttribute('d', neighbor)
  await expect(page.getByRole('button', { name: '重做', exact: true })).toBeEnabled()

  /* 在邻墙延长线上摆放障碍，主墙先接触时整组停在障碍前 */
  await page.getByRole('button', { name: '放置 Box' }).click()
  await plan.click({ position: { x: 355, y: 396 } })
  await page.keyboard.press('Escape')
  await plan.click(select)
  await push(plan, 'B', 96)
  await expect(status).toContainText('主墙受阻')
  await page.mouse.up()
  await expect(main).toHaveAttribute('d', original)
  await expect(linked).toHaveAttribute('d', neighbor)

  /* 合法推墙后导出并重新导入，仍能选中同一 ID 并联动 */
  await push(plan, 'A', 24)
  await expect(status).toContainText('松手确认')
  await page.mouse.up()
  const saved = (await linked.getAttribute('d'))!
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const buffer = await readFile(await (await download).path())
  page.once('dialog', /** dialog 确认重新打开刚导出的文档 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  await (await chooser).setFiles({ name: 'corner.json', mimeType: 'application/json', buffer })
  await expect(undo).toBeDisabled()
  if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
  await expect(linked).toHaveAttribute('d', saved)
  await plan.click({ position: { x: 220, y: 474 } })
  await expect(panel).toHaveAttribute('data-inspector-node-id', id)
  await push(plan, 'A', 16)
  await expect(linked).not.toHaveAttribute('d', saved)
  await page.mouse.up()
  await undo.click()
  await expect(linked).toHaveAttribute('d', saved)
})

for (const shape of ['Wall', 'Rectangle', 'Triangle', 'Pentagon', 'L'] as const) {
  const triangle = shape === 'Triangle'
  const pentagon = shape === 'Pentagon'
  const concave = shape === 'L'
  const stage = concave ? 'A8-2' : pentagon ? 'A8-1' : triangle ? 'A5' : 'A4'
  /** page 用独立直墙画 U 形或多边形，矩形用专用工具闭合，逐帧核对各 ID 对应的路径 */
  test(`S3-${stage} ${shape} 两端同步推移，取消与历史保持对边和远端`, async ({ page }) => {
    await page.goto('/editor')
    await page.getByRole('button', { name: 'Split' }).click()
    const plan = page.getByRole('group', { name: '场地平面图' })
    const scene = page.getByLabel('3D 视图')
    const closed = shape === 'Rectangle'
    const tool = page.getByRole('button', { name: closed ? shape : 'Wall', exact: true })
    if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
    await tool.click()
    /* L 形从凹角向右绘制，两臂分别向上和向下延伸 4 m */
    const points = concave
      ? [[140, 450], [355, 450], [355, 450], [355, 592], [355, 592], [70, 592],
         [70, 592], [70, 308], [70, 308], [140, 308], [140, 308], [140, 450]]
      : closed
        ? [[140, 450], [355, 592]]
        : triangle
          ? [[140, 450], [355, 450], [355, 450], [247, 592], [247, 592], [140, 450]]
          : pentagon
            ? [[140, 450], [355, 450], [355, 450], [355, 592], [355, 592], [247, 663],
               [247, 663], [140, 592], [140, 592], [140, 450]]
            : [[140, 450], [355, 450], [355, 450], [355, 592], [140, 592], [140, 450]]
    for (const [x, y] of points) await plan.click({ position: { x: x!, y: y! } })
    await page.keyboard.press('Escape')
    const paths = plan.locator('[data-plan-node-id] path')
    await expect(paths).toHaveCount(closed ? 4 : points.length / 2)
    /** 以原节点 ID 比较几何，避免依赖节点枚举顺序 */
    async function geometry() {
      return paths.evaluateAll(
        /** elements 是当前工作层的墙带 */ (elements) => Object.fromEntries(
          elements.map(/** path 的父组持有墙 ID */ (path) => [
            path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')!,
          ]),
        ),
      )
    }
    const initial = await geometry()
    const back = closed ? paths.nth(2) : null
    const fixed = await back?.getAttribute('d')
    const select = { position: { x: 220, y: 450 } }
    await plan.click(select)
    const panel = scene.locator('[data-inspector-node-id]')
    const id = await panel.getAttribute('data-inspector-node-id')
    const lengths = panel.getByText(/^(起点|终点)邻墙长$/).locator('..')
    await expect(lengths).toHaveCount(2)
    const originalLength = triangle ? '5.000 m' : '4.000 m'
    await expect(lengths).toContainText([originalLength, originalLength])
    /* 正式矩形房间允许推墙和调厚，拖角会破坏矩形，两个视口均不提供端点手柄 */
    await expect(page.locator('[data-edit-endpoint]')).toHaveCount(closed ? 0 : 4)
    await expect(page.locator('[data-curve-offset-handle]')).toHaveCount(0)
    await expect(page.locator('[data-resize-face]')).toHaveCount(4)
    const undo = page.getByRole('button', { name: '撤销', exact: true })
    for (const view of [plan, scene]) {
      const arrow = view.locator('[data-move-face="A"]')
      await expect(arrow).toBeVisible()
      const rect = (await arrow.boundingBox())!
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + 24, { steps: 3 })
      const shortened = triangle ? /4\.\d+ m/ : /3\.\d+ m/
      await expect(lengths).toContainText([concave ? /4\.[1-9]\d* m/ : shortened, shortened])
      if (triangle) {
        /* 两侧投影比例不同，推移后相似三角形的底边与腰长仍为 6:5 */
        const arm = Number.parseFloat(await lengths.first().locator('span').last().innerText())
        const base = panel.locator('dt:text-is("中心线长度") + dd')
        expect(Math.abs(Number.parseFloat(await base.innerText()) - arm * 6 / 5)).toBeLessThan(0.006)
      }
      const draft = await geometry()
      const changed = Object.keys(initial).filter(/** key 是原墙 ID */ (key) => initial[key] !== draft[key])
      expect(changed).toHaveLength(3)
      if (back) await expect(back).toHaveAttribute('d', fixed!)
      if (view === plan) {
        await page.keyboard.press('Escape')
        await page.mouse.up()
        expect(await geometry()).toEqual(initial)
        continue
      }
      await page.mouse.up()
      await expect(panel).toHaveAttribute('data-inspector-node-id', id!)
      expect(await geometry()).toEqual(draft)
      await undo.click()
      await expect.poll(geometry).toEqual(initial)
      await page.getByRole('button', { name: '重做', exact: true }).click()
      await expect.poll(geometry).toEqual(draft)
      if (pentagon || concave) {
        const download = page.waitForEvent('download')
        await page.getByRole('button', { name: '导出 JSON' }).click()
        const buffer = await readFile(await (await download).path())
        page.once('dialog', /** dialog 确认重新载入闭环 */ (dialog) => dialog.accept())
        const chooser = page.waitForEvent('filechooser')
        await page.getByRole('button', { name: '导入 JSON' }).click()
        await (await chooser).setFiles({ name: `${shape}.json`, mimeType: 'application/json', buffer })
        await expect(undo).toBeDisabled()
        if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
        await expect.poll(geometry).toEqual(draft)
      }
    }
  })
}

/** page 从齐平七墙分别在两侧推移，临时连接墙只在确认后进入正式拾取 */
test('S3-A9-4 单段推移双向补墙，取消与历史不残留草稿', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-2, -3], [2, 0])
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[177, 450], [319, 557]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const paths = plan.locator('[data-plan-node-id] path')
  const bridge = plan.locator('[data-wall-bridge]')
  await expect(paths).toHaveCount(7)
  await plan.click({ position: { x: 177, y: 505 } })
  for (const [view, dx, cancel] of [[plan, -18, true], [plan, 18, false], [scene, -18, false]] as const) {
    const arrow = view.locator(`[data-move-face="${dx < 0 ? 'B' : 'A'}"]`)
    await arrow.hover()
    const rect = (await arrow.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2, { steps: 4 })
    await expect(bridge).toBeVisible()
    await expect(paths).toHaveCount(7)
    /* 逐点比较楼层坐标，排除选中描边和视口布局对屏幕包围盒的影响 */
    const draft = (await bridge.getAttribute('points'))!.split(/[ ,]+/).map(Number)
    await expect(page.getByRole('status').filter({ hasText: '单段推移并补墙' })).toContainText('0.500 m')
    if (cancel) {
      const snap = page.getByRole('group', { name: '摆放吸附' })
      await page.keyboard.press('Shift')
      await expect(snap.getByRole('button', { name: '对齐线' })).toBeVisible()
      await page.mouse.move(rect.x + rect.width / 2 - 1, rect.y + rect.height / 2)
      await expect(bridge).toHaveCount(0)
      await expect(page.getByRole('status').filter({ hasText: '单段推移并补墙' })).toContainText('0.000 m')
      await page.keyboard.down('Alt')
      await expect(page.getByRole('status').filter({ hasText: '连接墙过短' })).toBeVisible()
      await page.keyboard.up('Alt')
      await expect(page.getByRole('status').filter({ hasText: '单段推移并补墙' })).toContainText('0.000 m')
      await page.keyboard.press('Shift')
      await page.keyboard.press('Shift')
      await expect(snap.getByRole('button', { name: '网格吸附' })).toBeVisible()
      await page.mouse.move(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2)
      await expect(bridge).toBeVisible()
    }
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(bridge).toHaveCount(0)
    if (!cancel) {
      await expect(paths).toHaveCount(8)
      const added = (await paths.last().getAttribute('d'))!.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
      expect(added).toEqual(draft)
      await page.getByRole('button', { name: '撤销', exact: true }).click()
    }
    await expect(paths).toHaveCount(7)
  }
})

/** page 从外凸错台选择 GH，通过菜单取消、属性栏改弯和拉直复核远端 T 点与跨点推移 */
test('S3-B8-1 外凸段只联动两个近端，拉直后可以越过共墙端点', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-2, -3], end: [2, -3] },
    AC: { start: [-2, -3], end: [-2, 0] },
    BD: { start: [2, -3], end: [2, 0] },
    CD: { start: [-2, 0], end: [2, 0] },
    GC: { start: [-2, 0], end: [-2.5, 0] },
    GH: { start: [-2.5, 3], end: [-2.5, 0] },
    HF: { start: [2, 3], end: [-2.5, 3] },
    DF: { start: [2, 0], end: [2, 3] },
  })
  const walls = plan.locator('[data-plan-node-id]')
  const selected = plan.locator('[data-plan-node-id="GH"]')
  const panel = page.getByLabel('3D 视图').locator('[data-inspector-node-id="GH"]')
  const field = panel.getByRole('button', { name: /^弓高/ })
  const input = panel.getByRole('textbox', { name: '弓高 (m)' })
  /** 按八个原 ID 对照轮廓，预览与提交均不能带动上方房间 */
  function outlines() {
    return walls.evaluateAll(/** nodes 为当前楼层墙带 */ (nodes) => Object.fromEntries(
      nodes.map(/** node 以正式身份关联路径 */ (node) =>
        [node.getAttribute('data-plan-node-id')!, node.querySelector('path')!.getAttribute('d')]),
    ))
  }
  await expect(walls).toHaveCount(8)
  const before = await outlines()
  await selected.click()
  await page.getByRole('button', { name: '弧度', exact: true }).click()
  await plan.hover({ position: { x: 148, y: 504 } })
  await expect(plan.locator('[data-plan-placement-preview="valid"] path')).toHaveAttribute('d', /A/)
  await page.keyboard.press('Escape')
  await expect.poll(outlines).toEqual(before)
  await field.click()
  await input.fill('0.2')
  await input.press('Enter')
  await expect(selected.locator('path')).toHaveAttribute('d', /A/)
  const bent = await outlines()
  expect(Object.keys(before).filter(/** id 只有所选段和两臂的轮廓变化 */ (id) =>
    before[id] !== bent[id]).sort()).toEqual(['GC', 'GH', 'HF'])
  await expect(plan.locator('[data-move-face]')).toHaveCount(0)
  await field.click()
  await input.fill('0')
  await input.press('Enter')
  await expect.poll(outlines).toEqual(before)
  const arrow = plan.locator('[data-move-face="A"]')
  await arrow.hover()
  const rect = (await arrow.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width / 2 + 36, rect.y + rect.height / 2, { steps: 4 })
  await page.mouse.up()
  await expect(plan.locator('[data-plan-node-id="GC"]')).toHaveCount(0)
  await expect(walls).toHaveCount(8)
  await expect(panel).toBeVisible()
  /* 跨点生成的 T 接允许沿横墙滑动 */
  await expect(plan.locator('[data-edit-endpoint="end"]')).toBeVisible()
  await expect(plan.locator('[data-edit-endpoint="start"]')).toHaveCount(1)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(outlines).toEqual(before)
})

/** page 在三个错台位置独立改弯左下段，确认上方直墙仍能单独输入墙厚 */
test('S3-B8-1 下方弧墙不锁上方 AB 调厚，齐平和内收的 T 点可弯可直', async ({ page }) => {
  for (const x of [-2.5, -2, -1.5]) {
    const plan = await openMergeScene(page, {
      AB: { start: [-2, -3], end: [2, -3] },
      AC: { start: [-2, -3], end: [-2, 0] },
      BD: { start: [2, -3], end: [2, 0] },
      CD: { start: [Math.max(-2, x), 0], end: [2, 0] },
      ...(x === -2 ? {} : { GC: { start: [-2, 0], end: [x, 0] } }),
      GH: { start: [x, 3], end: [x, 0] },
      HF: { start: [2, 3], end: [x, 3] },
      DF: { start: [2, 0], end: [2, 3] },
    })
    const top = plan.locator('[data-plan-node-id="AB"] path')
    const target = plan.locator('[data-plan-node-id="GH"] path')
    const panel = page.getByLabel('3D 视图').locator('[data-inspector-node-id]')
    const field = panel.getByRole('button', { name: /^弓高/ })
    const input = panel.getByRole('textbox', { name: '弓高 (m)' })
    const original = await target.getAttribute('d')
    await target.click()
    await field.click()
    await input.fill('0.4')
    await input.press('Enter')
    await expect(target).toHaveAttribute('d', /A/)
    if (x >= -2) {
      await expect(plan.locator('[data-edit-endpoint="end"]')).toHaveCount(0)
      await expect(plan.locator('[data-edit-endpoint="start"]')).toHaveCount(1)
    }
    const bent = await target.getAttribute('d')
    await top.click()
    await expect(panel).toHaveAttribute('data-inspector-node-id', 'AB')
    await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
    await panel.getByRole('button', { name: /^厚度/ }).click()
    const thickness = panel.getByRole('textbox', { name: '厚度 (m)' })
    await thickness.fill('0.30')
    await thickness.press('Enter')
    await expect(panel.getByRole('button', { name: /^厚度/ })).toHaveText('0.30 m')
    await expect(target).toHaveAttribute('d', bent!)
    const middle = await target.evaluate(/** path 提供弧中点投影，offset 为墙轴横坐标 */ (path, offset) => {
      const point = new DOMPoint(offset - 0.4, 1.5).matrixTransform((path as SVGPathElement).getScreenCTM()!)
      return { x: point.x, y: point.y }
    }, x)
    await page.mouse.click(middle.x, middle.y)
    await field.click()
    await input.fill('0')
    await input.press('Enter')
    await expect(target).toHaveAttribute('d', original!)
    await expect(plan.locator('[data-plan-node-id]')).toHaveCount(x === -2 ? 7 : 8)
  }
})

/** page 从双 T 共墙或四格左侧正式段开始，核对两侧手柄与撤销后的实际路径 */
test('S3-B8-2 双 T 和四格 X 共墙双向改弯、调厚、推移及拉直', async ({ page }) => {
  for (const grid of [false, true]) {
    const plan = await openMergeScene(page, {
      AB: { start: [-4, -3], end: [0, -3] },
      AC: { start: [-4, -3], end: [-4, 0] },
      BD: { start: [0, -3], end: [0, 0] },
      CD: { start: [-4, 0], end: [0, 0] },
      CE: { start: [-4, 0], end: [-4, 3] },
      DF: { start: [0, 0], end: [0, 3] },
      EF: { start: [-4, 3], end: [0, 3] },
      ...(grid ? {
        BG: { start: [0, -3], end: [4, -3] },
        GH: { start: [4, -3], end: [4, 0] },
        HD: { start: [4, 0], end: [0, 0] },
        HI: { start: [4, 0], end: [4, 3] },
        IF: { start: [4, 3], end: [0, 3] },
      } : {}),
    })
    const scene = page.getByLabel('3D 视图')
    const panel = scene.locator('[data-inspector-node-id="CD"]')
    const target = plan.locator('[data-plan-node-id="CD"] path')
    await target.click()
    /** label 是属性名，value 以米输入并确认 */
    async function enter(label: string, value: string) {
      await panel.getByRole('button', { name: new RegExp('^' + label) }).click()
      const input = panel.getByRole('textbox', { name: label + ' (m)' })
      await input.fill(value)
      await input.press('Enter')
    }
    await enter('弓高', '0.5')
    await expect(target).toHaveAttribute('d', /A/)
    await enter('弓高', '-0.5')
    await enter('厚度', '0.24')
    await expect(panel.getByRole('button', { name: /^厚度/ })).toHaveText('0.24 m')
    const bent = await target.getAttribute('d')
    await expect(scene.locator('[data-move-face]')).toHaveCount(2)
    const arrow = plan.locator('[data-move-face="A"]')
    await arrow.hover()
    const rect = (await arrow.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2 + 25, { steps: 4 })
    await expect(page.getByRole('status').filter({ hasText: '墙体平移' })).toContainText('松手确认')
    await page.mouse.up()
    await expect(target).not.toHaveAttribute('d', bent!)
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(target).toHaveAttribute('d', bent!)
    await enter('弓高', '0')
    await expect(target).not.toHaveAttribute('d', /A/)
    await expect(plan.locator('[data-plan-node-id]')).toHaveCount(grid ? 12 : 7)
  }
})

/** page 选中两种错台的半米连接段，检查弓高输入、调厚和主墙回齐保护 */
test('S3-B8-3 外凸和内收短段改弯后保留原 ID，拉直并恢复厚度才可回齐', async ({ page }) => {
  for (const x of [-2.5, -1.5]) {
    const plan = await openMergeScene(page, {
      AB: { start: [-2, -3], end: [2, -3] },
      AC: { start: [-2, -3], end: [-2, 0] },
      BD: { start: [2, -3], end: [2, 0] },
      CD: { start: [Math.max(-2, x), 0], end: [2, 0] },
      GC: { start: [x, 0], end: [-2, 0] },
      GH: { start: [x, 3], end: [x, 0] },
      HF: { start: [2, 3], end: [x, 3] },
      DF: { start: [2, 0], end: [2, 3] },
    })
    const panel = page.getByLabel('3D 视图').locator('[data-inspector-node-id]')
    const short = plan.locator('[data-plan-node-id="GC"] path')
    const side = plan.locator('[data-plan-node-id="GH"] path')
    const original = await short.getAttribute('d')
    /** name 指向当前短段的属性，value 以米输入 */
    async function enter(name: string, value: string) {
      await panel.getByRole('button', { name: new RegExp('^' + name) }).click()
      const input = panel.getByRole('textbox', { name: name + ' (m)' })
      await input.fill(value)
      await input.press('Enter')
    }
    await short.click()
    await expect(panel).toHaveAttribute('data-inspector-node-id', 'GC')
    await page.getByRole('button', { name: '弧度', exact: true }).click()
    const cursor = await short.evaluate(/** path 的局部轴线中点偏移 0.05 m，x 为下方左墙位置 */ (path, x) => {
      const point = new DOMPoint((x - 2) / 2, 0.05).matrixTransform((path as SVGPathElement).getScreenCTM()!)
      return { x: point.x, y: point.y }
    }, x)
    await page.mouse.move(cursor.x, cursor.y)
    await expect(plan.locator('[data-plan-placement-preview="valid"] path')).toHaveAttribute('d', /A/)
    await page.keyboard.press('Escape')
    await expect(short).toHaveAttribute('d', original!)
    await enter('弓高', '0.05')
    await expect(short).toHaveAttribute('d', /A/)
    await enter('弓高', '-0.05')
    await enter('厚度', '0.30')
    await expect(panel.getByRole('button', { name: /^厚度/ })).toHaveText('0.30 m')
    await side.click()
    await expect(panel).toContainText('连接墙 GC 仍为弧墙')
    await expect(plan.locator('[data-move-face]')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await short.click({ timeout: 5000 })
    await expect(panel).toHaveAttribute('data-inspector-node-id', 'GC')
    await enter('弓高', '0')
    await expect(short).not.toHaveAttribute('d', /A/)
    await side.click()
    await expect(panel).toContainText('厚度不同')
    await page.keyboard.press('Escape')
    await short.click({ timeout: 5000 })
    await expect(panel).toHaveAttribute('data-inspector-node-id', 'GC')
    await enter('厚度', '0.20')
    await expect(short).toHaveAttribute('d', original!)
    await side.click()
    await expect(plan.locator('[data-move-face]')).toHaveCount(2)
    await expect(plan.locator('[data-plan-node-id]')).toHaveCount(8)
  }
})

/** page 从两个视口分别确认弧顶和非中点接入，检查预览、单步历史及原墙身份 */
test('S3-B8-4 Wall 双视口从独立弧墙起笔和落笔', async ({ page }) => {
  const plan = await openMergeScene(page, {
    host: { start: [-3, 0], end: [3, 0], curveOffset: 1, height: 4 },
  })
  const scene = page.getByLabel('3D 视图')
  const canvas = scene.locator('canvas').first()
  const host = plan.locator('[data-plan-node-id="host"] path')
  const walls = plan.locator('[data-plan-node-id] path')
  const preview = plan.locator('[data-wall-join-preview]')
  const original = await host.getAttribute('d')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  /** x 和 z 是工作层中的米制坐标 */
  async function move(x: number, z: number) {
    const point = await host.evaluate(/** path 提供楼层坐标到屏幕坐标的变换 */ (path, coords) => {
      const p = new DOMPoint(...coords).matrixTransform((path as SVGPathElement).getScreenCTM()!)
      return { x: p.x, y: p.y }
    }, [x, z])
    await page.mouse.move(point.x, point.y)
    return point
  }
  const first = await move(-1.5, 4 - Math.sqrt(25 - 1.5 ** 2))
  await page.mouse.click(first.x, first.y)
  await move(-1.5, 1.5)
  await expect(preview).toHaveCount(1)
  await expect(walls).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(preview).toHaveCount(0)
  await expect(host).toHaveAttribute('d', original!)
  await page.mouse.click(first.x, first.y)
  const end = await move(-1.5, 1.5)
  await expect(preview).toHaveCount(1)
  await page.mouse.click(end.x, end.y)
  await expect(walls).toHaveCount(3)
  await expect(host).not.toHaveAttribute('d', original!)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(walls).toHaveCount(1)
  await expect(host).toHaveAttribute('d', original!)
  await tool.click()
  const start = await move(0, 1.5)
  await page.mouse.click(start.x, start.y)
  const top = { x: 245, y: 375 }
  await canvas.hover({ position: top })
  await expect(preview).toHaveCount(1)
  await canvas.click({ position: top })
  await expect(walls).toHaveCount(3)
  await page.keyboard.press('Escape')
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const saved = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  expect(saved.nodes.host.end).toEqual([0, -1])
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(host).toHaveAttribute('d', original!)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(walls).toHaveCount(3)
})

/** page 重开上一轮的无标记三墙文件，连续修改首段并核对重开后的角色与预览 */
test('S3-B8-4 子段独立改弯、调厚、拉直后重开仍可弯曲', async ({ page }) => {
  const rise = 2.5 - Math.sqrt(5)
  const plan = await openMergeScene(page, {
    head: { start: [-2, 0], end: [0, -1], curveOffset: rise },
    tail: { start: [0, -1], end: [2, 0], curveOffset: rise },
    arm: { start: [0, -1], end: [0, 1.5] },
  })
  const target = plan.locator('[data-plan-node-id="head"] path')
  const panel = page.locator('[data-inspector-node-id="head"]')
  /** name 是属性名，value 输入米值，核对正式轮廓与预览一致 */
  async function enter(name: string, value: string) {
    const before = await target.getAttribute('d')
    await panel.getByRole('button', { name: new RegExp('^' + name) }).click()
    const input = panel.getByRole('textbox', { name: name + ' (m)' })
    await input.fill(value)
    const draft = name === '弓高' ? plan.locator('[data-plan-placement-preview="valid"] path') : target
    await expect(draft).toBeAttached()
    await expect(draft).not.toHaveAttribute('d', before!)
    const preview = await draft.getAttribute('d')
    await input.press('Enter')
    await expect(input).toHaveCount(0)
    await expect(target).toHaveAttribute('d', preview!)
  }
  const middle = await target.evaluate(/** path 将原弧上的非中点投影到屏幕 */ (path) => {
    const p = new DOMPoint(-1, 1.5 - Math.sqrt(5.25)).matrixTransform((path as SVGPathElement).getScreenCTM()!)
    return { x: p.x, y: p.y }
  })
  await page.mouse.click(middle.x, middle.y)
  await enter('弓高', '0.15')
  await enter('厚度', '0.3')
  await enter('弓高', '0')
  await expect(target).not.toHaveAttribute('d', /A/)
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const buffer = await readFile(await (await pending).path())
  const saved = JSON.parse(buffer.toString())
  expect(saved.nodes.head).toMatchObject({ curveOffset: 0, thickness: 0.3, arcSectionEnd: 'end' })
  expect(saved.nodes.tail.curveOffset).toBe(rise)
  expect(saved.nodes.arm.curveOffset).toBeUndefined()
  page.once('dialog', /** dialog 确认导入当前场景 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  await (await chooser).setFiles({ name: 'section.json', mimeType: 'application/json', buffer })
  await expect(panel).toHaveCount(0)
  if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
  await target.click()
  await enter('弓高', '-0.1')
  await expect(target).toHaveAttribute('d', /A/)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(target).not.toHaveAttribute('d', /A/)
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(3)
})

/** page 从外凸半米开始，反复跨点时只切换临时墙，取消与一次撤销都恢复原墙 ID */
test('S3-A9-5 双视口回齐收墙与跨点换墙只提交一次', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-2, -3], [2, 0])
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[159, 450], [319, 557]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const walls = plan.locator('[data-plan-node-id]')
  const bridge = plan.locator('[data-wall-bridge]')
  /** 按正式 ID 对照每一面墙的接角 */
  function geometry() {
    return walls.evaluateAll(/** elements 排除临时连接墙 */ (elements) =>
      Object.fromEntries(elements.map(/** group 为一面墙的显示组 */ (group) =>
        [group.getAttribute('data-plan-node-id')!, group.querySelector('path')!.getAttribute('d')],
      )),
    )
  }
  await expect(walls).toHaveCount(8)
  const original = await geometry()
  await plan.click({ position: { x: 159, y: 505 } })
  for (const [view, mode] of [[plan, 'cancel'], [scene, 'flush'], [plan, 'cross']] as const) {
    const arrow = view.locator('[data-move-face="A"]')
    await arrow.hover()
    const rect = (await arrow.boundingBox())!
    await page.mouse.down()
    for (const dx of mode === 'flush' ? [18] : [18, 36, 0, 36]) {
      await page.mouse.move(rect.x + rect.width / 2 + dx, rect.y + rect.height / 2, { steps: 3 })
      await expect(walls).toHaveCount(dx === 0 ? 8 : 7)
      await expect(bridge).toHaveCount(dx === 36 ? 1 : 0)
      if (dx === 0) await expect.poll(geometry).toEqual(original)
    }
    if (mode === 'cancel') await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(bridge).toHaveCount(0)
    if (mode !== 'cancel') {
      await expect(walls).toHaveCount(mode === 'flush' ? 7 : 8)
      const after = await geometry()
      expect(Object.keys(original).filter(/** 只消失原连接段 */ (id) => !(id in after))).toHaveLength(1)
      await page.getByRole('button', { name: '撤销', exact: true }).click()
    }
    await expect.poll(geometry).toEqual(original)
  }
})

/** page 画出左凸错台，平面取消后从三维确认，核对原八面墙及一步撤销 */
test('S3-A9-2 已有错台双视口推墙只改三面', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-2, -3], [2, 0])
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[159, 450], [319, 557]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const paths = plan.locator('[data-plan-node-id] path')
  await expect(paths).toHaveCount(8)
  /** 按原 ID 对照八面墙的接角轮廓 */
  function geometry() {
    return paths.evaluateAll(/** elements 为工作层墙带 */ (elements) =>
      Object.fromEntries(elements.map(/** path 读取墙 ID 与轮廓 */ (path) =>
        [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')!],
      )),
    )
  }
  const original = await geometry()
  await plan.click({ position: { x: 159, y: 505 } })
  for (const view of [plan, scene]) {
    const arrow = view.locator('[data-move-face="B"]')
    await arrow.hover()
    const rect = (await arrow.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width / 2 - 18, rect.y + rect.height / 2, { steps: 4 })
    await expect.poll(geometry).not.toEqual(original)
    const draft = await geometry()
    expect(Object.keys(draft).sort()).toEqual(Object.keys(original).sort())
    expect(Object.keys(original).filter(/** id 对照固定墙 */ (id) => draft[id] === original[id])).toHaveLength(5)
    if (view === plan) await page.keyboard.press('Escape')
    await page.mouse.up()
    if (view === scene) {
      await expect.poll(geometry).toEqual(draft)
      await page.getByRole('button', { name: '撤销', exact: true }).click()
    }
    await expect.poll(geometry).toEqual(original)
  }
})

/** page 重建上下相邻矩形，在平面取消并从三维确认外角，核对两侧共享接缝与历史 */
test('S3-A9 相邻矩形外角双视口拖动，远端接缝同步且一次撤销', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, -2.5], [3, 0.5])
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[140, 468], [355, 575]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const paths = plan.locator('[data-plan-node-id] path')
  await expect(paths).toHaveCount(7)
  /** 几何按原 ID 对照，包含远端中心线未变的墙带 */
  function geometry() {
    return paths.evaluateAll(/** elements 为七面正式墙 */ (elements) =>
      Object.fromEntries(elements.map(/** path 读取所属墙与候选轮廓 */ (path) =>
        [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')!],
      )),
    )
  }
  const original = await geometry()
  await plan.click({ position: { x: 230, y: 361 } })
  await expect(page.locator('[data-edit-endpoint]')).toHaveCount(4)
  await expect(page.locator('[data-move-face]')).toHaveCount(4)
  const arrow = plan.locator('[data-move-face="A"]')
  await arrow.hover()
  const bounds = (await arrow.boundingBox())!
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 + 18, { steps: 4 })
  await expect.poll(/** 等待双视口同步外墙草稿 */ async () => {
    const preview = await geometry()
    return Object.keys(original).filter(/** id 仅外边和两臂改变 */ (id) => preview[id] !== original[id])
  }).toHaveLength(3)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(geometry).toEqual(original)
  for (const view of [plan, scene]) {
    const grip = view.locator('[data-edit-endpoint="end"]')
    if (view === scene) {
      /* 斜视时前方共墙挡住底角，转向俯视后两面宿主墙不应遮挡自己的公共抓点 */
      await expect(grip).toBeHidden()
      const canvas = (await scene.locator('canvas').first().boundingBox())!
      const x = canvas.x + 80
      const y = canvas.y + canvas.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + canvas.height / 10, { steps: 6 })
      await page.mouse.up()
    }
    await expect(grip).toBeVisible()
    await grip.hover()
    const box = (await grip.boundingBox())!
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 - 25, box.y + box.height / 2 + 16, { steps: 4 })
    await expect(page.getByRole('status').filter({ hasText: '公共角' })).toContainText('松手确认')
    await expect.poll(geometry).not.toEqual(original)
    const draft = await geometry()
    expect(Object.keys(draft).sort()).toEqual(Object.keys(original).sort())
    if (view === plan) await page.keyboard.press('Escape')
    await page.mouse.up()
    if (view === scene) {
      await expect.poll(geometry).toEqual(draft)
      await page.getByRole('button', { name: '撤销', exact: true }).click()
      await expect.poll(geometry).toEqual(original)
      await page.getByRole('button', { name: '重做', exact: true }).click()
      await expect.poll(geometry).toEqual(draft)
    } else await expect.poll(geometry).toEqual(original)
  }
})

/** page 用四条外墙和对角线形成两个三角形，转角锁定时双视口都不提供推墙手柄 */
test('S3-A8-3 矩形对角线说明转角约束', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, 0], [3, 4])
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 140, y: 450 } })
  await plan.click({ position: { x: 355, y: 592 } })
  await page.keyboard.press('Escape')
  await expect(plan.locator('[data-plan-node-id] path')).toHaveCount(5)
  await plan.click({ position: { x: 248, y: 521 } })
  const move = page.getByRole('button', { name: '移动', exact: true })
  await expect(move).toBeDisabled()
  await expect(page.locator('[data-move-face]')).toHaveCount(0)
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  await move.hover()
  await expect(page.getByRole('tooltip')).toContainText('转角锁定')
})

for (const shape of ['T', 'X', '整边共墙', '局部共墙', '五边形共墙'] as const) {
  const polygon = shape === '五边形共墙'
  const shared = shape === '整边共墙' || shape === '局部共墙' || polygon
  const inset = shape === '局部共墙' ? 35 : 0
  /** page 分别画两轴或相邻闭环，按原 ID 核对分段、两侧预览和历史 */
  test(`S3-${polygon ? 'A8-3' : shared ? 'A7' : 'A6'} ${shape} 推墙保留分段、同步预览与一步撤销`, async ({ page }) => {
    if (shared) await openLegacyRectangle(page, [-4, -2.5], [0, 2.5])
    else {
      await page.goto('/editor')
      await page.getByRole('button', { name: 'Split' }).click()
    }
    const plan = page.getByRole('group', { name: '场地平面图' })
    const scene = page.getByLabel('3D 视图')
    const tool = page.getByRole('button', { name: shared && !polygon ? 'Rectangle' : 'Wall', exact: true })
    if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
    await tool.click()
    const points = polygon
      ? [[248, 361], [389, 361], [389, 361], [425, 450],
         [425, 450], [389, 538], [389, 538], [248, 538]] as const
      : shared
        ? [[248, 361 + inset], [389, 538 - inset]] as const
        : [[140, 450], [355, 450], [247, shape === 'T' ? 450 : 343], [247, 557]] as const
    for (const [x, y] of points) await plan.click({ position: { x, y } })
    await page.keyboard.press('Escape')
    const paths = plan.locator('[data-plan-node-id] path')
    await expect(paths).toHaveCount(polygon ? 8 : shared ? (inset ? 9 : 7) : shape === 'T' ? 3 : 4)
    /** 以正式墙 ID 对照拖动、取消和历史恢复的每一条路径 */
    function geometry() {
      return paths.evaluateAll(/** elements 为当前工作层的墙带 */ (elements) =>
        Object.fromEntries(elements.map(/** path 的父组保留原 ID */ (path) =>
          [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')!],
        )),
      )
    }
    const original = await geometry()
    await plan.click({ position: { x: shared ? 248 : 190, y: 450 } })
    const panel = scene.locator('[data-inspector-node-id]')
    await expect(panel.getByText(/^同轴联动/)).toHaveCount(shared ? (inset ? 2 : 0) : 1)
    await expect(panel.getByText(/^伸缩/)).toHaveCount(shared ? 4 : shape === 'T' ? 1 : 2)
    const id = await panel.getAttribute('data-inspector-node-id')
    for (const view of [plan, scene]) {
      const arrow = view.locator('[data-move-face="A"]')
      await expect(arrow).toBeVisible()
      const rect = (await arrow.boundingBox())!
      const x = rect.x + rect.width / 2
      const y = rect.y + rect.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(shared ? x + 18 : x, shared ? y : y + 18, { steps: 3 })
      await expect.poll(geometry).not.toEqual(original)
      const draft = await geometry()
      expect(Object.keys(draft).sort()).toEqual(Object.keys(original).sort())
      const fixed = Object.keys(original).filter(/** key 为正式墙 ID */ (key) => draft[key] === original[key])
      expect(fixed).toHaveLength(polygon ? 3 : shared ? 2 : 0)
      if (shared) {
        const faces = panel.locator('dt:text-is("A 面") + dd, dt:text-is("B 面") + dd')
        await expect(faces).toHaveText(inset ? ['3.00 m', '2.80 m'] : ['4.80 m', '4.80 m'])
      }
      if (view === plan) await page.keyboard.press('Escape')
      await page.mouse.up()
      if (view === scene) {
        await expect.poll(geometry).toEqual(draft)
        if (shared) {
          /* 退出选择后在新接缝中段重新拾取，只应选回原共用段 */
          await page.keyboard.press('Escape')
          await expect(panel).toHaveCount(0)
          const path = plan.locator(`[data-plan-node-id="${id}"] path`)
          await path.click()
          await expect(panel).toHaveAttribute('data-inspector-node-id', id!)
          /* 三维两侧箭头中间是墙顶，退出编辑后从同一位置拾取正式墙 */
          const handles = scene.locator('[data-move-face]')
          await expect(handles.nth(0)).toBeVisible()
          await expect(handles.nth(1)).toBeVisible()
          const top = await handles.evaluateAll(
            /** buttons 是墙顶两侧的投影手柄 */ (buttons) => buttons.reduce(
              /** point 累加两个按钮中心各一半的坐标 */ (point, button) => {
                const rect = button.getBoundingClientRect()
                return { x: point.x + (rect.left + rect.right) / 4, y: point.y + (rect.top + rect.bottom) / 4 }
              }, { x: 0, y: 0 },
            ),
          )
          await page.keyboard.press('Escape')
          await expect(panel).toHaveCount(0)
          await expect(handles).toHaveCount(0)
          await expect.poll(
            /** 等待取消选择后的正式网格恢复拾取，再确认墙顶中心对应的原 ID */
            async () => {
              await page.mouse.move(top.x - 1, top.y)
              await page.mouse.move(top.x, top.y)
              return path.locator('..').getAttribute('stroke')
            },
          ).toBe('var(--editor-node-hover)')
          await page.mouse.click(top.x, top.y)
          await expect(panel).toHaveAttribute('data-inspector-node-id', id!)
        }
        await page.getByRole('button', { name: '撤销', exact: true }).click()
        if (polygon) {
          await expect.poll(geometry).toEqual(original)
          await page.getByRole('button', { name: '重做', exact: true }).click()
          await expect.poll(geometry).toEqual(draft)
          const download = page.waitForEvent('download')
          await page.getByRole('button', { name: '导出 JSON' }).click()
          const buffer = await readFile(await (await download).path())
          page.once('dialog', /** dialog 确认重开共墙文件 */ (dialog) => dialog.accept())
          const chooser = page.waitForEvent('filechooser')
          await page.getByRole('button', { name: '导入 JSON' }).click()
          await (await chooser).setFiles({ name: 'shared.json', mimeType: 'application/json', buffer })
          await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
          if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
          await expect.poll(geometry).toEqual(draft)
          await plan.locator(`[data-plan-node-id="${id}"] path`).click()
          await expect(plan.locator('[data-move-face="A"]')).toBeVisible()
          continue
        }
      }
      await expect.poll(geometry).toEqual(original)
    }
  })
}

/** page 在分屏中依次从平面和三维推墙，验证投影方向、取消与一步撤销 */
test('S3-3 双侧箭头平移原墙，圆点保持调厚语义', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 220, y: 450 } })
  const path = plan.locator('[data-plan-node-id] path')
  const original = (await path.getAttribute('d'))!
  const thickness = scene.locator('[data-inspector-node-id] dd').nth(2)
  const status = page.getByRole('status').filter({ hasText: '墙体平移' })
  /** view 是当前视口，face 选择箭头，沿两侧箭头的投影连线向外拖动 */
  async function push(view: typeof plan, face: string) {
    const arrow = view.locator(`[data-move-face="${face}"]`)
    await expect(arrow).toBeVisible()
    const other = (await view.locator(`[data-move-face="${face === 'A' ? 'B' : 'A'}"]`).boundingBox())!
    const rect = (await arrow.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    const dx = x - other.x - other.width / 2
    const dy = y - other.y - other.height / 2
    const scale = 24 / Math.hypot(dx, dy)
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx * scale, y + dy * scale, { steps: 3 })
    await expect(status).toContainText('松手确认')
    await expect(path).not.toHaveAttribute('d', original)
  }
  await expect(plan.locator('[data-move-face]')).toHaveCount(2)
  await expect(scene.locator('[data-move-face]')).toHaveCount(2)
  await expect(scene.locator('[data-move-face="B"]')).toBeVisible()
  await push(plan, 'A')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  for (const view of [plan, scene]) {
    await push(view, view === plan ? 'A' : 'B')
    await page.mouse.up()
    await expect(status).toHaveCount(0)
    await expect(path).not.toHaveAttribute('d', original)
    await expect(thickness).toHaveText('0.20 m')
    const bounds = (await path.boundingBox())!
    expect(Math.sign(bounds.y + bounds.height / 2 - (await plan.boundingBox())!.y - 450)).toBe(
      view === plan ? 1 : -1,
    )
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(path).toHaveAttribute('d', original)
    await plan.click({ position: { x: 220, y: 450 } })
  }
})

/** page 用两个真实视口交替拖动，核对原墙、跨侧候选和结束时的历史 */
test('S3-2c 两侧圆点松手确认墙厚，撤销、Esc 和失焦恢复原墙', async ({ page }) => {
  await page.goto('/editor')
  const split = page.getByRole('button', { name: 'Split' })
  await split.click()
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  /* 在另一侧放置平行墙，后续从 A 面外拉时验证 B 面会碰到它 */
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 380 } })
  await page.keyboard.press('Escape')
  const neighbor = (await plan.locator('[data-plan-node-id]').getAttribute('data-plan-node-id'))!
  await tool.click()
  for (const x of [140, 355]) await plan.click({ position: { x, y: 450 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 220, y: 450 } })
  const thickness = scene.locator('[data-inspector-node-id] dd').nth(2)
  const path = plan.locator(`[data-plan-node-id]:not([data-plan-node-id="${neighbor}"]) path`)
  const original = (await path.getAttribute('d'))!
  const status = page.getByRole('status').filter({ hasText: '墙厚' })
  const a = plan.locator('[data-resize-face="A"]')
  const b = scene.locator('[data-resize-face="B"]')
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  await expect(scene.locator('[data-resize-face]')).toHaveCount(2)
  /** handle 是本轮选中的圆点，dy 为相对按下点的屏幕总位移 */
  async function pull(handle: typeof a, dy: number) {
    await expect(handle).toBeVisible()
    const rect = (await handle.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + dy, { steps: 3 })
    return { x, y }
  }
  /** 撤销会清空选中，按当前视口中的墙轴重新拾取，避开中点手柄 */
  async function reselectWall() {
    const bounds = (await path.boundingBox())!
    await page.mouse.click(bounds.x + bounds.width / 3, bounds.y + bounds.height / 2)
  }
  const start = await pull(a, 18)
  await expect(b).toHaveCount(0)
  await expect(tool).toBeEnabled()
  await expect(page.getByRole('button', { name: '放置 Box' })).toBeEnabled()
  await expect(split).toBeEnabled()
  await expect(page.getByLabel('2D 视图').getByRole('button', { name: '3D' })).toBeEnabled()
  await expect(scene.getByRole('button', { name: '2D' })).toBeEnabled()
  await expect(thickness).not.toHaveText('0.20 m')
  await expect(path).not.toHaveAttribute('d', original)
  await expect(status).toContainText('松手确认')
  await page.mouse.move(start.x, start.y + 78)
  await expect(status).toContainText('与同层构件重叠')
  await expect(status.locator('[data-conflict-node-id]')).toHaveAttribute(
    'data-conflict-node-id',
    neighbor,
  )
  await expect(plan.locator(`[data-plan-node-id="${neighbor}"]`)).toHaveAttribute(
    'stroke',
    'var(--editor-node-hover)',
  )
  await page.mouse.move(start.x, start.y + 10)
  await expect(status).toContainText('松手确认')
  await page.mouse.move(start.x, start.y - 12)
  await expect(status).toContainText('大于零')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(thickness).toHaveText('0.20 m')
  await expect(path).toHaveAttribute('d', original)
  await pull(b, -18)
  await expect(path).not.toHaveAttribute('d', original)
  await expect(status).toContainText('松手确认')
  await page.mouse.up()
  await expect(status).toHaveCount(0)
  await expect(path).not.toHaveAttribute('d', original)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(path).toHaveAttribute('d', original)
  await reselectWall()
  await expect(thickness).toHaveText('0.20 m')
  await pull(a, 14)
  await expect(path).not.toHaveAttribute('d', original)
  await a.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse', isPrimary: true })
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.up()
  await pull(b, -16)
  await expect(path).not.toHaveAttribute('d', original)
  await page.setViewportSize({ width: 1360, height: 900 })
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.up()
  await split.click()
  await pull(b, -12)
  await expect(thickness).not.toHaveText('0.20 m')
  await page.evaluate(/** 模拟窗口失焦 */ () => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  await expect(thickness).toHaveText('0.20 m')
  await page.getByRole('button', { name: '2D', exact: true }).click()
  await pull(a, 12)
  await expect(path).not.toHaveAttribute('d', original)
  await page.mouse.up()
  await expect(status).toHaveCount(0)
  await expect(path).not.toHaveAttribute('d', original)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(path).toHaveAttribute('d', original)
  await reselectWall()
  await pull(a, 12)
  await expect(path).not.toHaveAttribute('d', original)
  /* 保持鼠标捕获并用键盘切层，迟到的释放不应恢复旧预览 */
  await page.getByRole('button', { name: /^楼层/ }).press('Enter')
  await page.getByRole('button', { name: /^2 层/ }).press('Enter')
  await page.mouse.up()
  await expect(status).toHaveCount(0)
  await expect(plan.locator('[data-resize-face]')).toHaveCount(0)
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^1 层/ }).click()
  await expect(path).toHaveAttribute('d', original)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(path).toHaveCount(0)
})

/** page 选中被前墙挡住的后墙，验证三维手柄不能越过遮挡抢走点击 */
test('S3-2b 贴面圆盘只穿过宿主本身，前墙遮挡时让出拾取', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  for (const y of [450, 414]) {
    await tool.click()
    for (const x of [140, 355]) await plan.click({ position: { x, y } })
    await page.keyboard.press('Escape')
  }
  await plan.click({ position: { x: 220, y: 414 } })
  const marker = plan.locator('[data-wall-selection]')
  const back = (await marker.getAttribute('data-wall-selection'))!
  const handles = scene.locator('[data-resize-face]')
  await expect(handles).toHaveCount(2)
  await expect(handles.first()).toBeHidden()
  await expect(handles.last()).toBeHidden()
  /* 前墙只挡住后墙中部的圆点，顶部两支箭头仍在视线内 */
  await expect(scene.locator('[data-move-face="A"]')).toBeVisible()
  await expect(scene.locator('[data-move-face="B"]')).toBeVisible()
  await scene.locator('canvas').first().click({ position: { x: 247, y: 379 } })
  await expect(marker).not.toHaveAttribute('data-wall-selection', back)
  await expect(handles.first()).toBeVisible()
  await expect(handles.last()).toBeVisible()
})

/** page 以两面平行墙验证精确值、碰撞回改、取消及等值确认保留重做栈 */
test('S3-A10-6 独立直墙原位输入厚度，不吸附且不与弓高输入抢占', async ({ page }) => {
  const plan = await openMergeScene(page, {
    main: { start: [-2, 0], end: [2, 0] },
    obstacle: { start: [-2, 0.35], end: [2, 0.35] },
  })
  const wall = plan.locator('[data-plan-node-id="main"] path')
  await wall.click()
  const panel = page.locator('[data-inspector-node-id="main"]')
  const field = panel.getByRole('button', { name: /^厚度/ })
  const input = panel.getByRole('textbox', { name: '厚度 (m)' })
  const original = (await wall.getAttribute('d'))!
  await expect(field).toHaveText('0.20 m')
  await field.click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('0.2')
  for (const text of ['', '0', '-0.1', '1e999', '1e40', '1e-50', '2mm', '0.6']) {
    await input.fill(text)
    await input.press('Enter')
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await expect(input).toHaveValue(text)
  }
  await expect(page.getByRole('status').filter({ hasText: '与同层构件重叠' })).toBeVisible()
  await input.fill('0.237')
  await expect(wall).not.toHaveAttribute('d', original)
  const draft = (await wall.getAttribute('d'))!
  await plan.hover({ position: { x: 100, y: 200 } })
  await expect(wall).toHaveAttribute('d', draft)
  await input.press('Escape')
  await expect(wall).toHaveAttribute('d', original)
  await field.click()
  await input.fill('0.237')
  await input.blur()
  await expect(wall).toHaveAttribute('d', original)
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
  await field.click()
  await input.fill('0.237')
  await input.press('Enter')
  await expect(field).toHaveText('0.237 m')
  await expect(wall).toHaveAttribute('d', draft)
  await expect(panel.getByRole('button', { name: /^弓高/ })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(wall).toHaveAttribute('d', original)
  const bounds = (await wall.boundingBox())!
  await page.mouse.click(bounds.x + bounds.width / 4, bounds.y + bounds.height / 2)
  await field.click()
  await input.fill('0.200')
  await input.press('Enter')
  await expect(field).toHaveText('0.20 m')
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(wall).toHaveAttribute('d', draft)
})

/** page 输入共墙厚度，连续核对两侧四面邻墙和两条固定边 */
test('S3-A10-6 共墙精确输入共享接角，重新编辑保留完整精度', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-2, -3], end: [2, -3] },
    AC: { start: [-2, -3], end: [-2, 0] },
    BD: { start: [2, -3], end: [2, 0] },
    CD: { start: [-2, 0], end: [2, 0] },
    CE: { start: [-2, 0], end: [-2, 3] },
    DF: { start: [2, 0], end: [2, 3] },
    EF: { start: [-2, 3], end: [2, 3] },
  })
  const panel = page.locator('[data-inspector-node-id="CD"]')
  const field = panel.getByRole('button', { name: /^厚度/ })
  const input = panel.getByRole('textbox', { name: '厚度 (m)' })
  /** 每个正式 ID 对应当前帧的接角路径 */
  function outlines() {
    return plan.locator('[data-plan-node-id] path').evaluateAll(
      /** paths 是该层所有墙带 */ (paths) => Object.fromEntries(paths.map(
        /** path 的父组提供节点 ID */ (path) => [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')],
      )),
    )
  }
  await plan.locator('[data-plan-node-id="CD"]').click()
  const original = await outlines()
  await field.click()
  const status = page.getByRole('status').filter({ hasText: '墙厚预览' })
  await input.fill('0.0004')
  await expect(status).toContainText('0.0004 m')
  await input.fill('0.2376')
  await expect(status).toContainText('0.2376 m')
  await expect(page.locator('[data-resize-face]')).toHaveCount(0)
  await expect(panel.getByText(/^仅更新接缝/)).toHaveCount(4)
  const preview = await outlines()
  for (const id of ['AC', 'BD', 'CD', 'CE', 'DF']) expect(preview[id]).not.toBe(original[id])
  for (const id of ['AB', 'EF']) expect(preview[id]).toBe(original[id])
  await input.press('Enter')
  await expect.poll(outlines).toEqual(preview)
  await expect(field).toHaveText('0.2376 m')
  await field.click()
  await expect(input).toHaveValue('0.2376')
  await input.press('Escape')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect.poll(outlines).toEqual(original)
})

/** page 只选一次 AB，交替从两侧视口调厚、推墙和拖角，核对每一步的正式接角与历史 */
test('S3-A10-5 异厚矩形双视口连续编辑保持选中，按步撤销重做', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-3, -1], end: [3, -1], thickness: 0.2 },
    BC: { start: [3, 3], end: [3, -1], thickness: 0.15 },
    CD: { start: [3, 3], end: [-3, 3], thickness: 0.3 },
    DA: { start: [-3, -1], end: [-3, 3] },
  })
  const scene = page.getByLabel('3D 视图')
  const panel = scene.locator('[data-inspector-node-id="AB"]')
  /** 每次都按同一组正式 ID 对照墙带 */
  function geometry() {
    return plan.locator('[data-plan-node-id] path').evaluateAll(
      /** paths 是四面墙的实际轮廓 */ (paths) => Object.fromEntries(paths.map(
        /** path 归属原墙 */ (path) => [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')],
      )),
    )
  }
  await plan.locator('[data-plan-node-id="AB"]').click()
  await expect(panel).toContainText('0.20 m')
  const steps = [await geometry()]
  /** view 指定输入侧，handle 是该帧手柄，dy 为屏幕位移，label 校验动作，cancel 只回退当前拖动 */
  async function drag(view: typeof plan, handle: string, dy: number, label: string, cancel = false) {
    const grip = view.locator(handle)
    await expect(grip).toBeVisible()
    const box = (await grip.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + dy, { steps: 3 })
    const status = page.getByRole('status').filter({ hasText: label })
    await expect(status).toContainText('松手确认')
    await expect.poll(geometry).not.toEqual(steps.at(-1))
    const preview = await geometry()
    if (cancel) await page.keyboard.press('Escape')
    await page.mouse.up()
    await expect(status).toHaveCount(0)
    await expect(panel).toBeVisible()
    if (!cancel) steps.push(preview)
    await expect.poll(geometry).toEqual(steps.at(-1))
  }
  await drag(plan, '[data-resize-face="A"]', 5, '墙厚预览')
  const thickness = panel.locator('dd').nth(2)
  const thick = await thickness.innerText()
  expect(thick).not.toBe('0.20 m')
  await drag(scene, '[data-move-face="A"]', 15, '墙体平移')
  await expect(thickness).toHaveText(thick)
  await page.keyboard.down('Alt')
  await drag(plan, '[data-edit-endpoint="end"]', 9, '公共角')
  await page.keyboard.up('Alt')
  await expect(thickness).toHaveText(thick)
  await drag(scene, '[data-resize-face="B"]', 3, '墙厚预览', true)
  await drag(scene, '[data-resize-face="B"]', 3, '墙厚预览')
  const thin = await thickness.innerText()
  expect(Number.parseFloat(thin)).toBeLessThan(Number.parseFloat(thick))
  /* A10-6 斜墙切换到数值输入，下一次推移沿用精确厚度 */
  await panel.getByRole('button', { name: /^厚度/ }).click()
  const input = panel.getByRole('textbox', { name: '厚度 (m)' })
  await input.fill('0.237')
  await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toContainText('0.237 m')
  const precise = await geometry()
  await input.press('Enter')
  await expect(thickness).toHaveText('0.237 m')
  await expect.poll(geometry).toEqual(precise)
  steps.push(precise)
  await drag(plan, '[data-move-face="A"]', 18, '墙体平移')
  await expect(thickness).toHaveText('0.237 m')
  for (const action of ['撤销', '重做']) {
    const history = action === '撤销' ? steps.slice(0, -1).reverse() : steps.slice(1)
    for (const expected of history) {
      await page.getByRole('button', { name: action, exact: true }).click()
      await expect.poll(geometry).toEqual(expected)
    }
  }
})

/** page 复现四格左下、左上外墙分别加厚，检查相邻薄段的实际轮廓 */
test('S3-A10-4 四格外墙异厚台阶只出现在接点，横竖墙均保持等厚', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-4, -3], end: [0, -3] },
    BC: { start: [0, -3], end: [4, -3] },
    DE: { start: [-4, 0], end: [0, 0] },
    EF: { start: [0, 0], end: [4, 0] },
    GH: { start: [-4, 3], end: [0, 3] },
    HI: { start: [0, 3], end: [4, 3] },
    AD: { start: [-4, -3], end: [-4, 0] },
    DG: { start: [-4, 3], end: [-4, 0] },
    BE: { start: [0, -3], end: [0, 0] },
    EH: { start: [0, 3], end: [0, 0] },
    CF: { start: [4, -3], end: [4, 0] },
    FI: { start: [4, 0], end: [4, 3] },
  })
  for (const [id, neighbor, dimension] of [['DG', 'AD', 'width'], ['AB', 'BC', 'height']] as const) {
    const target = plan.locator(`[data-plan-node-id="${id}"] path`)
    const thin = plan.locator(`[data-plan-node-id="${neighbor}"] path`)
    const original = await thin.getAttribute('d')
    const before = await target.getAttribute('d')
    await target.click()
    const panel = page.locator(`[data-inspector-node-id="${id}"]`)
    await panel.getByRole('button', { name: /^厚度/ }).click()
    const input = panel.getByRole('textbox', { name: '厚度 (m)' })
    await input.fill('0.9')
    await expect(target).not.toHaveAttribute('d', before!)
    await expect(thin).toHaveAttribute('d', original!)
    const preview = await target.getAttribute('d')
    await input.press('Enter')
    await expect(target).toHaveAttribute('d', preview!)
    await expect(thin).toHaveAttribute('d', original!)
    expect(await target.evaluate(/** path 的局部包围盒按墙向读取厚度 */ (path, key) =>
      (path as SVGPathElement).getBBox()[key], dimension)).toBeCloseTo(0.9, 5)
    await page.getByRole('button', { name: '撤销', exact: true }).click()
    await expect(target).toHaveAttribute('d', before!)
  }
})

/** page 选中两个矩形共用的 CD，核对两侧收口、对墙、取消和单步历史 */
test('S3-A10-4 共墙双侧调厚，七个 ID 保持不变', async ({ page }) => {
  const plan = await openMergeScene(page, {
    AB: { start: [-2, -3], end: [2, -3] },
    AC: { start: [-2, -3], end: [-2, 0] },
    BD: { start: [2, -3], end: [2, 0] },
    CD: { start: [-2, 0], end: [2, 0] },
    CE: { start: [-2, 0], end: [-2, 3] },
    DF: { start: [2, 0], end: [2, 3] },
    EF: { start: [-2, 3], end: [2, 3] },
  })
  const scene = page.getByLabel('3D 视图')
  /** 以正式 ID 读取所有墙带，避免受预览绘制顺序影响 */
  function outlines() {
    return plan.locator('[data-plan-node-id] path').evaluateAll(
      /** paths 只含当前楼层墙体 */ (paths) => Object.fromEntries(paths.map(
        /** path 的父组持有墙 ID */ (path) => [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')],
      )),
    )
  }
  await plan.locator('[data-plan-node-id="CD"]').click()
  const original = await outlines()
  for (const view of [plan, scene]) {
    const grip = view.locator(view === plan ? '[data-resize-face="A"]' : '[data-resize-face="B"]')
    await expect(grip).toBeVisible()
    const box = (await grip.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + (view === plan ? 6 : -6), { steps: 3 })
    await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toContainText('松手确认')
    await expect(scene.getByText(/^仅更新接缝/)).toHaveCount(4)
    const preview = await outlines()
    expect(Object.keys(preview).sort()).toEqual(['AB', 'AC', 'BD', 'CD', 'CE', 'DF', 'EF'])
    for (const id of ['AC', 'BD', 'CD', 'CE', 'DF']) expect(preview[id]).not.toBe(original[id])
    for (const id of ['AB', 'EF']) expect(preview[id]).toBe(original[id])
    if (view === plan) await page.keyboard.press('Escape')
    await page.mouse.up()
    if (view === scene) {
      await expect.poll(outlines).toEqual(preview)
      await page.getByRole('button', { name: '撤销', exact: true }).click()
    }
    await expect.poll(outlines).toEqual(original)
  }
})

/** page 先画外凸 0.5 m 的双矩形，短墙加厚后再选 GH 检查回齐保护 */
test('S3-A10-4 短墙可以独立调厚，异厚时保留短墙并说明原因', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-2, -3], [2, 0])
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  for (const [x, y] of [[159, 450], [319, 557]] as const)
    await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 168, y: 450 } })
  const panel = page.locator('[data-inspector-node-id]')
  await expect(panel.locator('dd').nth(1)).toHaveText('0.50 m')
  const id = (await panel.getAttribute('data-inspector-node-id'))!
  const path = plan.locator(`[data-plan-node-id="${id}"] path`)
  const original = (await path.getAttribute('d'))!
  const a = (await plan.locator('[data-resize-face="A"]').boundingBox())!
  const b = (await plan.locator('[data-resize-face="B"]').boundingBox())!
  const x = a.x + a.width / 2
  const y = a.y + a.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + Math.sign(a.y - b.y) * 4, { steps: 2 })
  await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toContainText('松手确认')
  await page.mouse.up()
  await expect(path).not.toHaveAttribute('d', original)
  await plan.click({ position: { x: 159, y: 505 } })
  await expect(panel).toContainText(id)
  await expect(panel).toContainText('厚度不同')
  await expect(plan.locator('[data-move-face]')).toHaveCount(0)
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(8)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(path).toHaveAttribute('d', original)
})

for (const shape of ['T', 'X'] as const) {
  /** page 用正式分段从两侧调厚左段，同轴右段的两侧墙面均保持原位 */
  test(`S3-A10-3 ${shape} 分支调厚只改目标段，取消与撤销恢复接缝`, async ({ page }) => {
    const plan = await openMergeScene(page, {
      left: { start: [-4, 0], end: [0, 0] },
      right: { start: [0, 0], end: [4, 0] },
      down: { start: [0, 3], end: [0, 0] },
      ...(shape === 'X' ? { up: { start: [0, 0], end: [0, -3] } } : {}),
    })
    const scene = page.getByLabel('3D 视图')
    const panel = scene.locator('[data-inspector-node-id="left"]')
    /** 按墙 ID 记录墙带，避免依赖节点顺序 */
    function outlines() {
      return plan.locator('[data-plan-node-id] path').evaluateAll(
        /** paths 是分支各段的实际墙带 */ (paths) => Object.fromEntries(paths.map(
          /** path 的父组保留正式 ID */ (path) => [path.parentElement!.getAttribute('data-plan-node-id')!, path.getAttribute('d')],
        )),
      )
    }
    await plan.locator('[data-plan-node-id="left"]').click()
    await expect(panel).toContainText('0.20 m')
    const original = await outlines()
    for (const view of [plan, scene]) {
      const grip = view.locator(view === plan ? '[data-resize-face="A"]' : '[data-resize-face="B"]')
      await expect(grip).toBeVisible()
      const box = (await grip.boundingBox())!
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + (view === plan ? 8 : -8), { steps: 3 })
      await expect(panel.getByText(/^仅更新接缝/)).toHaveCount(shape === 'T' ? 2 : 3)
      await expect(panel.locator('dd').nth(2)).not.toHaveText('0.200 m')
      await expect.poll(outlines).not.toEqual(original)
      const preview = await outlines()
      expect(preview.left).not.toBe(original.left)
      expect(preview.down).not.toBe(original.down)
      expect(preview.right).toBe(original.right)
      if (shape === 'X') expect(preview.up).not.toBe(original.up)
      if (view === plan) await page.keyboard.press('Escape')
      await page.mouse.up()
      if (view === scene) {
        await expect.poll(outlines).toEqual(preview)
        await page.getByRole('button', { name: '撤销', exact: true }).click()
      }
      await expect.poll(outlines).toEqual(original)
    }
  })
}

/** page 调厚未拆斜 T 接，左右净长排序反转时活动圆点仍沿按下时的法线移动 */
test('S3-A10-3 斜 T 调厚期间圆点不跳到另一臂', async ({ page }) => {
  const plan = await openMergeScene(page, {
    main: { start: [-3.8, 0], end: [4, 0] },
    stem: { start: [0, 0], end: [2, 3] },
  })
  const main = plan.locator('[data-plan-node-id="main"] path')
  const bounds = (await main.boundingBox())!
  await page.mouse.click(bounds.x + bounds.width / 4, bounds.y + bounds.height / 2)
  const grip = plan.locator('[data-resize-face="A"]')
  await expect(grip).toBeVisible()
  const box = (await grip.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 6, { steps: 3 })
  await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toContainText('松手确认')
  const preview = (await grip.boundingBox())!
  expect(preview.y + preview.height / 2).toBeGreaterThan(y + 3)
  expect(preview.x + preview.width / 2).toBeCloseTo(x, 1)
  await page.mouse.up()
})

/** page 导入未拆的贯通 X，交叉墙遮挡中点时仍可从三维墙面抓取圆盘 */
test('S3-A10-3 贯通 X 的三维调厚避开墙身交点，整墙保持同一 ID', async ({ page }) => {
  const plan = await openMergeScene(page, {
    main: { start: [-4, 0], end: [4, 0], height: 2.7 },
    cross: { start: [0, -3], end: [0, 3], height: 2.7 },
  })
  const main = plan.locator('[data-plan-node-id="main"] path')
  const original = await main.getAttribute('d')
  const bounds = (await main.boundingBox())!
  await page.mouse.click(bounds.x + bounds.width / 4, bounds.y + bounds.height / 2)
  const scene = page.getByLabel('3D 视图')
  const panel = scene.locator('[data-inspector-node-id="main"]')
  await expect(panel).toContainText('8.00 m')
  const grip = scene.locator('[data-resize-face="A"]')
  await expect(grip).toBeVisible()
  const box = (await grip.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 8, { steps: 3 })
  await expect(page.getByRole('status').filter({ hasText: '墙厚预览' })).toContainText('松手确认')
  await page.mouse.up()
  await expect(main).not.toHaveAttribute('d', original!)
  await expect(plan.locator('[data-plan-node-id]')).toHaveCount(2)
  await expect(panel).toContainText('8.00 m')
})

for (const shape of ['L', 'U', '矩形'] as const) {
  const closed = shape === '矩形'
  const stage = closed ? 'A10-2 矩形' : `A10-1 ${shape} 形`
  /** page 从分屏的两侧调厚同一面 4 m 直墙，按原 ID 核对所有接角和一步历史 */
  test(`S3-${stage}墙双视口调厚、取消与撤销重做`, async ({ page }) => {
    const plan = await openMergeScene(page, {
      main: { start: [-2, 0], end: [2, 0] },
      right: { start: [2, 0], end: [2, 3] },
      ...(shape !== 'L' ? { left: { start: [-2, 3], end: [-2, 0] } } : {}),
      ...(closed ? { back: { start: [2, 3], end: [-2, 3] } } : {}),
    })
    const scene = page.getByLabel('3D 视图')
    const panel = scene.locator('[data-inspector-node-id="main"]')
    const status = page.getByRole('status').filter({ hasText: '墙厚预览' })
    const paths = plan.locator('[data-plan-node-id] path')
    /** 只比较实际墙带，选中轮廓和手柄不计入 */
    async function outlines() {
      return paths.evaluateAll(/** elements 对应导入时的主墙和一或两面邻墙 */ (elements) =>
        elements.map(/** path 是墙带 */ (path) => path.getAttribute('d')))
    }
    await plan.locator('[data-plan-node-id="main"]').click()
    await expect(panel).toContainText('0.20 m')
    const original = await outlines()
    expect(original).toHaveLength(closed ? 4 : shape === 'L' ? 2 : 3)
    await expect(scene.locator('[data-resize-face="B"]')).toBeVisible()
    const canvas = (await scene.locator('canvas').first().boundingBox())!
    /** 仅截图时隐藏属性面板，松手后恢复的限制说明会遮住右侧接缝，仍按相同区域逐像素比较 */
    async function cornerPixels() {
      const clip = { x: canvas.x + canvas.width / 2 + 63, y: canvas.y + canvas.height / 2 - 57, width: 22, height: 38 }
      return (await page.screenshot({ clip, style: '[data-inspector-node-id] { visibility: hidden !important }' })).toString('base64')
    }
    const before = await cornerPixels()
    for (const view of [plan, scene]) {
      const grip = view.locator(view === plan ? '[data-resize-face="A"]' : '[data-resize-face="B"]')
      await expect(grip).toBeVisible()
      const box = (await grip.boundingBox())!
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, y + (view === plan ? 12 : -12), { steps: 4 })
      await expect(status).toContainText('松手确认')
      await expect(panel.locator('dd').nth(1)).toHaveText('4.00 m')
      await expect(panel.getByText(/邻墙长$/).locator('..')).toContainText(
        shape === 'L' ? ['3.000 m'] : ['3.000 m', '3.000 m'],
      )
      await expect.poll(outlines).not.toEqual(original)
      const preview = await outlines()
      await expect.poll(cornerPixels).not.toBe(before)
      const corner = await cornerPixels()
      for (const [index, path] of preview.entries()) {
        if (closed && index === 3) expect(path).toEqual(original[index])
        else expect(path).not.toEqual(original[index])
      }
      if (view === plan) await page.keyboard.press('Escape')
      await page.mouse.up()
      await expect(status).toHaveCount(0)
      if (view === scene) {
        await expect.poll(outlines).toEqual(preview)
        await expect.poll(cornerPixels).toBe(corner)
        await page.keyboard.press('Control+z')
      } else await expect.poll(cornerPixels).toBe(before)
      await expect.poll(outlines).toEqual(original)
      if (view === scene) {
        await page.getByRole('button', { name: '重做', exact: true }).click()
        await expect.poll(outlines).toEqual(preview)
      }
    }
  })
}

/** page 在闭合 U 形中拖动外墙，凹口底边距主墙 0.5 m，回拖后仍能确认 */
test('S3-A10-2 凹口被封时拒绝松手，回拖恢复整组预览', async ({ page }) => {
  const plan = await openMergeScene(page, {
    main: { start: [-3, 0], end: [3, 0] },
    right: { start: [3, 0], end: [3, 4] },
    topRight: { start: [3, 4], end: [1, 4] },
    innerRight: { start: [1, 4], end: [1, 0.5] },
    inset: { start: [1, 0.5], end: [-1, 0.5] },
    innerLeft: { start: [-1, 0.5], end: [-1, 4] },
    topLeft: { start: [-1, 4], end: [-3, 4] },
    left: { start: [-3, 4], end: [-3, 0] },
  })
  const main = plan.locator('[data-plan-node-id="main"] path')
  const original = (await main.getAttribute('d'))!
  await main.click()
  const grip = plan.locator('[data-resize-face="A"]')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const blocked = page.getByRole('status').filter({ hasText: '非相邻墙面接触' })
  for (const recover of [false, true]) {
    const box = (await grip.boundingBox())!
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + 15, { steps: 3 })
    await expect(blocked).toBeVisible()
    if (recover) {
      await page.mouse.move(x, y + 5)
      await expect(blocked).toHaveCount(0)
      await expect(main).not.toHaveAttribute('d', original)
    }
    await page.mouse.up()
    if (recover) await undo.click()
    await expect(main).toHaveAttribute('d', original)
    await expect(undo).toBeDisabled()
  }
})

/** page 从 3 m 宽矩形选中横墙，核对实际面长、中心线和两侧编号 */
test('S3-1a 直角墙按真实内外角标注，中心线保持 3 m', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 141, y: 380 } })
  await plan.click({ position: { x: 248, y: 521 } })
  await page.keyboard.press('Escape')
  await plan.click({ position: { x: 194, y: 521 } })
  const panel = page.getByRole('complementary', { name: '构件属性' })
  await expect(panel.locator('dt').filter({ hasText: '中心线长度' })).toBeVisible()
  await expect(panel.locator('dd').nth(1)).toHaveText('3.00 m')
  const labels = plan.locator('[data-wall-dimension] text')
  await expect(labels).toHaveCount(2)
  await expect(plan.locator('[data-resize-face]')).toHaveCount(2)
  await expect(plan.locator('[data-move-face]')).toHaveCount(2)
  await expect(page.getByRole('button', { name: '移动', exact: true })).toBeDisabled()
  const values = await panel.locator('dd').allTextContents()
  expect(values.slice(3).sort()).toEqual(['2.80 m', '3.20 m'])
  await expect(labels).toHaveText([`A ${values[3]}`, `B ${values[4]}`])
  const inner = await labels.filter({ hasText: '2.80 m' }).boundingBox()
  const outer = await labels.filter({ hasText: '3.20 m' }).boundingBox()
  expect(inner!.y).toBeLessThan(outer!.y)
  /* 下移到外侧不足以容纳尺线时，内侧仍可见，外侧不翻到内侧 */
  await page.mouse.move(660, 270)
  await page.mouse.down()
  await page.mouse.move(660, 635, { steps: 8 })
  await page.mouse.up()
  await expect(labels).toHaveCount(2)
  await expect(labels.filter({ hasText: '2.80 m' })).toBeInViewport({ ratio: 1 })
  await expect(labels.filter({ hasText: '3.20 m' })).not.toBeInViewport()
})

/** page 在分屏两侧交替取点，导出正式场景检查取消、闭合和历史回放 */
test('M5-2d 三维矩形与平面逐墙、多边形闭合同步建房', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  const walls = plan.locator('[data-plan-node-id^="wall_"]')
  const undo = page.getByRole('button', { name: '撤销', exact: true })
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible())) await page.getByRole('button', { name: 'Build', exact: true }).click()
  /** 只从用户导出的 v3 文件读取房间 */
  async function rooms() {
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '导出 JSON' }).click()
    const data = JSON.parse(await readFile(await (await download).path(), 'utf8'))
    return Object.values<{ type: string }>(data.nodes).filter(
      /** node 为正式节点 */ (node) => node.type === 'architecture:room',
    )
  }
  await tool.click()
  await canvas.click({ position: { x: 160, y: 380 } })
  await canvas.hover({ position: { x: 320, y: 530 } })
  await page.keyboard.press('Escape')
  await expect(undo).toBeDisabled()
  await expect(walls).toHaveCount(0)
  await canvas.click({ position: { x: 160, y: 380 } })
  await canvas.click({ position: { x: 320, y: 530 } })
  await expect(walls).toHaveCount(4)
  await page.keyboard.press('Escape')
  const first = await rooms()
  expect(first).toMatchObject([{ number: 1, enclosureStatus: 'enclosed' }])
  await undo.click()
  await expect(walls).toHaveCount(0)
  expect(await rooms()).toEqual([])
  await page.getByRole('button', { name: '重做', exact: true }).click()
  expect(await rooms()).toEqual(first)
  await undo.click()
  for (const name of ['Polygon', 'Wall']) {
    await page.getByRole('button', { name, exact: true }).click()
    const points = [[141, 344], [354, 344], [354, 556], [141, 556], [141, 344]] as const
    for (const [i, [x, y]] of points.entries()) {
      await plan.click({ position: { x, y } })
      if (name === 'Wall' && i > 0 && i < 4) await plan.click({ position: { x, y } })
    }
    await page.keyboard.press('Escape')
    await expect(walls).toHaveCount(4)
    expect(await rooms()).toMatchObject([{ number: 1, enclosureStatus: 'enclosed' }])
    await undo.click()
    await expect(walls).toHaveCount(name === 'Wall' ? 3 : 0)
    expect(await rooms()).toEqual([])
  }
})

/* page 在同一个分屏平面图内借用旧外框绘制两条对角线，分别命中交点两侧 */
test('交叉的对角墙可逐段选中，另一半不跟随高亮', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-3, -3], [3, 3])
  const walls = plan.locator('[data-plan-node-id]')
  const tool = page.getByRole('button', { name: 'Wall', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  /* x、y 为固定测试视口内相对平面图左上角的落点 */
  async function pick(x: number, y: number) {
    await plan.click({ position: { x, y } })
  }
  await expect(walls).toHaveCount(4)
  await tool.click()
  await pick(141, 344)
  await pick(354, 556)
  await expect(walls).toHaveCount(5)
  await pick(141, 556)
  await pick(354, 344)
  await expect(walls).toHaveCount(8)
  await page.keyboard.press('Escape')
  const selected = plan.locator('[data-plan-node-id][stroke="var(--editor-node-selection)"]')
  const ids = new Set<string>()
  for (const x of [194, 301]) {
    for (const y of [397, 503]) {
      await pick(x, y)
      await expect(selected).toHaveCount(1)
      const id = await selected.getAttribute('data-plan-node-id')
      expect(id).toBeTruthy()
      await expect(plan.locator('[data-wall-selection]')).toHaveAttribute('data-wall-selection', id!)
      const panel = page.locator('[data-inspector-node-id]')
      await expect(panel).toContainText('接点有多条贯通轴，无法唯一确定滑动方向')
      await expect(panel).toContainText('多墙转角没有可滑动的贯通轴')
      await expect(page.getByRole('button', { name: '移动', exact: true })).toBeDisabled()
      ids.add(id!)
    }
  }
  expect(ids.size).toBe(4)
})

/* page 在分屏中从既有墙的两个角点追加相邻矩形，重复确认不得叠墙 */
test('Rectangle 相邻绘制只补三面墙，共墙只选中一个节点', async ({ page }) => {
  const plan = await openLegacyRectangle(page, [-4, -2.5], [0, 2.5])
  const walls = plan.locator('[data-plan-node-id]')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  /* x、y 均相对二维视口，第二个矩形从已有墙端点向右扩展 */
  async function pick(x: number, y: number) {
    await plan.click({ position: { x, y } })
  }
  await expect(walls).toHaveCount(4)
  const original = await walls.evaluateAll(
    /* nodes 为第一个矩形的四面墙 */ (nodes) =>
      nodes.map(
        /* 记录 node 的正式 ID，确认后不可被新矩形覆盖 */ (node) =>
          node.getAttribute('data-plan-node-id'),
      ),
  )
  await pick(248, 361)
  await plan.hover({ position: { x: 389, y: 538 } })
  const draft = plan.locator(
    'g[aria-hidden="true"] > path[vector-effect="non-scaling-stroke"][fill="none"][stroke-width="1"]',
  )
  await expect(draft).toHaveAttribute('d', /^(M[^M]+L[^M]+){3}$/)
  await pick(389, 538)
  await expect(walls).toHaveCount(7)
  await pick(248, 361)
  await pick(389, 538)
  await expect(walls).toHaveCount(7)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await pick(248, 450)
  const selected = plan.locator('[data-plan-node-id][stroke="var(--editor-node-selection)"]')
  await expect(selected).toHaveCount(1)
  expect(original).toContain(await selected.getAttribute('data-plan-node-id'))
})

/* 固定分屏取景下分别走直墙和 45° 斜墙，两种视口交替负责创建与移动 */
for (const diagonal of [false, true]) {
  const title = diagonal
    ? '斜墙旁允许包围盒相交，拦截实体穿透'
    : '贴墙 Box 优先命中，移动穿墙不提交'
  /* page 使用真实编辑工具，冲突时检查正式节点的数量和位置都未改变 */
  test(title, async ({ page }) => {
    await page.goto('/editor')
    await page.getByRole('button', { name: 'Split' }).click()
    const plan = page.getByRole('group', { name: '场地平面图' })
    const scene = page.getByLabel('3D 视图').locator('canvas').first()
    await expect(scene).toBeVisible({ timeout: 45000 })
    const tool = page.getByRole('button', { name: 'Wall', exact: true })
    if (!(await tool.isVisible()))
      await page.getByRole('button', { name: 'Build', exact: true }).click()
    await tool.click()
    /* 直墙从 (-4, 0) 到 (4, 0)，斜墙从 (-3, -3) 到 (3, 3) */
    await plan.click({ position: diagonal ? { x: 141, y: 344 } : { x: 106, y: 450 } })
    await plan.click({ position: diagonal ? { x: 354, y: 556 } : { x: 389, y: 450 } })
    await page.keyboard.press('Escape')
    const wall = plan.locator('[data-plan-node-id^="wall_"]')
    const box = plan.locator('[data-plan-node-id^="box_"]')
    const path = box.locator('path')
    /* 从正式平面轮廓读出楼层米制坐标，核对中心 (x, z)，排除画面位移但落点错误 */
    async function expectBoxCenter(x: number, z: number) {
      const center = await path.evaluate(
        /* element 仅指正式 Box，不含跟随指针的草稿 */
        (element: SVGPathElement) => {
          const bounds = element.getBBox()
          return [bounds.x + bounds.width / 2, bounds.y + bounds.height / 2]
        },
      )
      expect(center[0]).toBeCloseTo(x, 5)
      expect(center[1]).toBeCloseTo(z, 5)
    }
    const conflict = page.getByText('与同层构件重叠', { exact: true })
    await expect(wall).toHaveCount(1)
    const front = { x: 176, y: 444 }
    if (!diagonal) {
      /* 先证明同一条射线原本能命中直墙，再用贴墙 Box 遮住它 */
      await scene.hover({ position: front })
      await expect(wall).toHaveAttribute('stroke', 'var(--editor-node-hover)')
    }
    await page.getByRole('button', { name: '放置 Box' }).click()
    /* 网格从 0.5 m 切到 0.1 m。直墙 z=0.6 贴面，斜墙 z-x=1.2 仅包围盒相交 */
    await page.keyboard.press('Control')
    await page.keyboard.press('Control')
    const createView = diagonal ? scene : plan
    await createView.click({ position: diagonal ? { x: 265, y: 498 } : { x: 177, y: 468 } })
    await expect(conflict).toBeVisible()
    await expect(box).toHaveCount(0)
    await createView.click({ position: diagonal ? { x: 265, y: 501 } : { x: 177, y: 471 } })
    await expect(box).toHaveCount(1)
    await expect(conflict).toHaveCount(0)
    await expectBoxCenter(diagonal ? 0.5 : -2, diagonal ? 1.7 : 0.6)
    if (diagonal) {
      await box.click()
    } else {
      /* 平面选中后墙，三维悬停前景不改选择，点击后才将选择交给 Box */
      await plan.click({ position: { x: 248, y: 450 } })
      await scene.hover({ position: front })
      await expect(wall).toHaveAttribute('stroke', 'var(--editor-node-selection)')
      await expect(box).toHaveAttribute('stroke', 'var(--editor-node-hover)')
      await scene.click({ position: front })
      await expect(wall).not.toHaveAttribute('stroke', 'var(--editor-node-selection)')
    }
    await expect(box).toHaveAttribute('stroke', 'var(--editor-node-selection)')
    const id = await box.getAttribute('data-plan-node-id')
    const inspector = page.getByRole('complementary', { name: '构件属性' })
    await expect(inspector).toHaveAttribute('data-inspector-node-id', id!)
    await expect(inspector.getByRole('heading', { name: 'Block' })).toBeVisible()
    await expect(inspector.locator('dd')).toHaveText(['1.00 m', '1.00 m', '1.00 m'])
    await expect(plan.locator('[data-wall-selection]')).toHaveCount(0)
    const before = await path.getAttribute('d')
    if (!diagonal) {
      /* 贴墙时自由转动也要复核穿透，松手后保留原形状 */
      const knob = page
        .getByLabel('2D 视图', { exact: true })
        .getByRole('button', { name: '旋转手柄' })
      const rect = (await knob.boundingBox())!
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
      await page.keyboard.down('Alt')
      await page.mouse.down()
      await page.mouse.move(rect.x + rect.width / 2 + 32, rect.y + rect.height / 2)
      await expect(plan.locator('[data-plan-placement-preview="invalid"]')).toHaveCount(1)
      await page.mouse.up()
      await page.keyboard.up('Alt')
      await expect(path).toHaveAttribute('d', before!)
      await expect(conflict).toBeVisible()
    }
    await page.getByRole('button', { name: '移动', exact: true }).click()
    const moveView = diagonal ? plan : scene
    await moveView.click({ position: diagonal ? { x: 283, y: 524 } : { x: 211, y: 465 } })
    await expect(conflict).toBeVisible()
    await expect(path).toHaveAttribute('d', before!)
    await moveView.click({ position: diagonal ? { x: 283, y: 528 } : { x: 211, y: 468 } })
    await expect(conflict).toHaveCount(0)
    await expect(box).toBeVisible()
    await expect(box).toHaveAttribute('data-plan-node-id', id!)
    await expectBoxCenter(diagonal ? 1 : -1, diagonal ? 2.2 : 0.6)
  })
}

/* page 在同一分屏会话交替拖动两侧手柄，检查正式轮廓、取消、预览与选择 */
test('Block 上方移动、侧面旋转，Alt 即时切换 15° 吸附', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  await expect(scene.locator('canvas').first()).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await page.keyboard.press('Control')
  await page.keyboard.press('Control')
  await plan.click({ position: { x: 255, y: 450 } })
  const box = plan.locator('[data-plan-node-id^="box_"]')
  await box.click()
  const menu = page.getByRole('group', { name: '构件操作' })
  await expect(menu).toHaveCount(1)
  await expect(menu.getByRole('button', { name: '旋转' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '移动手柄' })).toHaveCount(0)
  const path = box.locator('path')
  const initial = await path.getAttribute('d')
  const preview = plan.locator('[data-plan-placement-preview]')
  /* view 决定手柄来源，name 提供动作名称，dx、dy 是相对抓取点的屏幕位移 */
  async function drag(view: string, name: string, dx: number, dy: number) {
    const handle = page.getByLabel(view, { exact: true }).getByRole('button', { name, exact: true })
    await expect(handle).toBeVisible()
    const rect = (await handle.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 5 })
    await expect(preview).toHaveAttribute('data-plan-placement-preview', 'valid')
    await expect(menu).toHaveCount(0)
    return { x, y }
  }
  const angles = page.locator('[data-rotation-angle]')
  await menu.getByRole('button', { name: '移动' }).click()
  await plan.click({ position: { x: 230, y: 450 } })
  await expect(path).not.toHaveAttribute('d', initial!)
  const moved = await path.getAttribute('d')
  /* angle 是相对抓取方向的角度，使用正式轮廓中心计算指针，避免依赖图标尺寸 */
  async function turn(angle: number) {
    const bounds = (await box.boundingBox())!
    const cx = bounds.x + bounds.width / 2
    const cy = bounds.y + bounds.height / 2
    const handle = page
      .getByLabel('2D 视图', { exact: true })
      .getByRole('button', { name: '旋转手柄' })
    const rect = (await handle.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    const start = Math.atan2(y - cy, x - cx)
    /* degrees 为本次手势相对起始方向扫过的角度 */
    async function move(degrees: number) {
      const radians = start - (degrees * Math.PI) / 180
      await page.mouse.move(cx + 100 * Math.cos(radians), cy + 100 * Math.sin(radians), {
        steps: 4,
      })
    }
    await page.mouse.move(x, y)
    await page.mouse.down()
    await move(angle)
    return move
  }
  await expect(scene.getByRole('button', { name: '侧面旋转手柄' })).toBeVisible()
  const move = await turn(27)
  await expect(angles).toHaveText(['30°', '30°'])
  await page.keyboard.down('Alt')
  await expect(page.getByText(/自由旋转 ·/)).toBeVisible()
  const free = Number(await angles.first().getAttribute('data-rotation-angle'))
  expect(free).toBeCloseTo(27, 0)
  await page.keyboard.up('Alt')
  await expect(angles).toHaveText(['30°', '30°'])
  await move(0)
  await expect(angles).toHaveText(['0°', '0°'])
  await expect(page.locator('[data-rotation-guide] path')).toHaveCount(0)
  await move(15)
  await expect(angles).toHaveText(['15°', '15°'])
  const styles = await angles.evaluateAll(
    /* 两侧角标应共用同一文字颜色、描边和绘制顺序 */
    (labels) =>
      labels.map(
        /* label 为各视口实际绘制角度的文字 */
        (label) => {
          const { fill, stroke, strokeWidth, paintOrder } = getComputedStyle(label)
          return { fill, stroke, strokeWidth, paintOrder }
        },
      ),
  )
  expect(styles[0]).toEqual(styles[1])
  expect(styles[0]?.paintOrder).toContain('stroke')
  expect(styles[0]?.strokeWidth).toBe('3px')
  expect(styles[0]?.stroke).not.toBe('none')
  expect(styles[0]?.stroke).not.toBe(styles[0]?.fill)
  const rings = page.locator('[data-rotation-guide] circle')
  await expect(rings).toHaveCount(1)
  for (const ring of await rings.all()) {
    await expect(ring).toBeVisible()
    /* 默认取景的中心线直径原为 76px，浏览器边界框还包含两侧各 1px 描边 */
    expect((await ring.boundingBox())!.width).toBeCloseTo(76 * 1.15 + 2, 0)
  }
  await page.mouse.up()
  await expect(path).not.toHaveAttribute('d', moved!)
  const rotated = await path.getAttribute('d')
  await drag('3D 视图', '侧面旋转手柄', 0, 30)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', rotated!)
  await page.keyboard.down('Alt')
  await drag('3D 视图', '侧面旋转手柄', 0, -25)
  await expect(page.getByText(/自由旋转 ·/)).toBeVisible()
  await page.keyboard.up('Alt')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', rotated!)
  await expect(angles).toHaveCount(0)
  await expect(menu).toHaveCount(1)
  await turn(-15)
  /* 反向拖动只改变扇形方向，两个视口都显示转角大小 */
  await expect(angles).toHaveText(['15°', '15°'], { timeout: 2000 })
  await page.evaluate(/* 模拟窗口失去焦点 */ () => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(menu).toHaveCount(1)
  /* 放大构件后在侧面箭头偏离中心的位置抓取，确保可见箭头两端也能命中 */
  await box.hover()
  await page.mouse.wheel(0, -1050)
  const base = scene.getByRole('button', { name: '侧面旋转手柄', exact: true })
  await expect
    .poll(/* 读取当前投影宽度 */ async () => (await base.boundingBox())?.height, { timeout: 3000 })
    .toBeGreaterThan(44)
  const hit = (await base.boundingBox())!
  await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2 + 19)
  await page.mouse.down()
  await page.mouse.move(hit.x + hit.width / 2, hit.y + hit.height / 2 + 94)
  await expect(angles).toHaveCount(2)
  await page.mouse.up()
  await expect(path).not.toHaveAttribute('d', rotated!)
  const afterDrag = await path.getAttribute('d')
  /* 跨过半圈后以最短夹角反馈，整圈后不累积圈数 */
  await page.keyboard.down('Alt')
  const sweep = await turn(45)
  await sweep(90)
  await sweep(160)
  await sweep(195)
  const values = await angles.allTextContents()
  expect(values[0]).toBe(values[1])
  expect(Number.parseFloat(values[0]!)).toBeCloseTo(165, 0)
  await sweep(270)
  await sweep(360)
  expect(Number(await angles.first().getAttribute('data-rotation-angle'))).toBeCloseTo(0, 0)
  await sweep(390)
  expect(Number(await angles.first().getAttribute('data-rotation-angle'))).toBeCloseTo(30, 0)
  await page.mouse.up()
  await page.keyboard.up('Alt')
  await expect(path).not.toHaveAttribute('d', afterDrag!)
  await plan.click({ position: { x: 100, y: 300 } })
  await expect(page.getByRole('button', { name: '旋转手柄' })).toHaveCount(0)
})

/* page 只显示三维视口，验证侧面拖动时浮层独立于底部手柄 */
test('单独三维视口显示侧面旋转角度和辅助圆环', async ({ page }) => {
  await page.goto('/editor')
  const scene = page.getByLabel('3D 视图')
  const canvas = scene.locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await canvas.click()
  await canvas.click()
  const handle = scene.getByRole('button', { name: '侧面旋转手柄' })
  await expect(handle).toBeVisible()
  const rect = (await handle.boundingBox())!
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 32, { steps: 5 })
  /* 真实三维投影应显示非零转角，且圆环不能停在未缩放的单位圆 */
  await expect(scene.locator('[data-rotation-angle]')).toHaveText(/^[1-9]\d*°$/)
  await expect(scene.locator('[data-rotation-angle]')).toBeVisible()
  /* 从实际合成的画面验证环带，避免只检查文字或已移除的 SVG */
  const shot = await canvas.screenshot()
  const coverage = await page.evaluate(
    /* data 是当前画布截图，只统计接近主题辅助色的像素范围 */
    async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(data)).blob())
      const { width, height } = bitmap
      const context = new OffscreenCanvas(width, height).getContext('2d')!
      context.fillStyle = getComputedStyle(document.documentElement)
        .getPropertyValue('--editor-alignment-line')
        .trim()
      context.fillRect(0, 0, 1, 1)
      const color = context.getImageData(0, 0, 1, 1).data
      context.drawImage(bitmap, 0, 0)
      bitmap.close()
      const pixels = context.getImageData(0, 0, width, height).data
      /* 默认取景下原点在画布中央，检查环的左右两翼，单个同色箭头不能覆盖两侧 */
      const counts = { left: 0, right: 0, outline: 0 }
      for (let y = height / 2 - 80; y < height / 2 + 60; y++) {
        for (let x = width / 2 - 70; x < width / 2 + 70; x++) {
          const i = (Math.floor(y) * width + Math.floor(x)) * 4
          const r = pixels[i]!,
            g = pixels[i + 1]!,
            b = pixels[i + 2]!
          if (Math.min(r, g, b) > 245) counts.outline++
          if (Math.abs(r - color[0]!) + Math.abs(g - color[1]!) + Math.abs(b - color[2]!) > 65)
            continue
          if (x < width / 2 - 25) counts.left++
          if (x > width / 2 + 25) counts.right++
        }
      }
      return counts
    },
    'data:image/png;base64,' + shot.toString('base64'),
  )
  expect(coverage.left).toBeGreaterThan(5)
  expect(coverage.right).toBeGreaterThan(5)
  expect(coverage.outline).toBeGreaterThan(100)
  await expect(scene.getByRole('button', { name: '旋转手柄', exact: true })).toHaveCount(0, {
    timeout: 1000,
  })
  await page.mouse.up()
  await expect(scene.locator('[data-rotation-angle]')).toHaveCount(0)
})

/** page 在窄屏检查属性面板不遮挡吸附档位，关闭面板同时退出组件选择 */
test('Block 属性面板避让网格吸附并支持清选', async ({ page }) => {
  await page.goto('/editor')
  const split = page.getByRole('button', { name: 'Split' })
  await split.click()
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 248, y: 450 } })
  await plan.locator('[data-plan-node-id]').click()
  await page.getByRole('button', { name: '编辑网格', exact: true }).click()
  await split.click()
  await page.setViewportSize({ width: 320, height: 812 })
  const snap = page.getByRole('group', { name: '组件位移吸附' })
  await snap.getByRole('button', { name: '关闭吸附' }).click()
  await snap.getByRole('button', { name: /^网格步长/ }).click()
  const panel = page.getByRole('complementary', { name: '构件属性' })
  const bar = (await snap.boundingBox())!
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height)
  await panel.getByRole('button', { name: '关闭构件属性' }).click()
  await expect(panel).toHaveCount(0)
  await expect(page.getByRole('group', { name: '网格操作' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: '编辑网格' })).toHaveCount(0)
})

/* page 让同一 Block 在单视口与分屏间切换，验证模式归属和退出后的对象身份 */
test('Block 网格会话切换点边面模式，完成、Esc、切层和换目标均清理旧状态', async ({ page }) => {
  await page.goto('/editor')
  const split = page.getByRole('button', { name: 'Split' })
  await split.click()
  const scene = page.getByLabel('3D 视图')
  const plan = page.getByRole('group', { name: '场地平面图' })
  await expect(scene.locator('canvas').first()).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  for (const x of [165, 330]) {
    await tool.click()
    await plan.click({ position: { x, y: 450 } })
  }
  const boxes = plan.locator('[data-plan-node-id^="box_"]')
  const first = boxes.first()
  const shape = await first.locator('path').getAttribute('d')
  const edit = page.getByRole('button', { name: '编辑网格', exact: true })
  const menu = page.getByRole('group', { name: '网格操作' })
  const done = menu.getByRole('button', { name: '完成网格编辑' })
  await first.click()
  const flat = page.getByLabel('2D 视图', { exact: true })
  /* 在平面选中 Block 后跨区悬停，整体操作栏始终只有三维这一份 */
  const objectMenu = scene.getByRole('group', { name: '构件操作' })
  await expect(objectMenu.getByRole('button', { name: '编辑网格' })).toBeVisible()
  await expect(edit).toHaveCount(1)
  await scene.locator('canvas').first().hover({ position: { x: 110, y: 470 } })
  await expect(objectMenu).toBeVisible()
  await plan.hover({ position: { x: 210, y: 325 } })
  await expect(objectMenu.getByRole('button', { name: '移动' })).toBeVisible()
  await expect(flat.getByRole('group', { name: '构件操作' })).toHaveCount(0)
  /* name 是按钮的无障碍名称，hint 是悬停展示的英文操作名 */
  async function checkHint(name:string,hint:string) {
    const button=scene.getByRole('button',{name,exact:true})
    await expect(button.locator('svg')).toHaveCount(1)
    await expect(button).toHaveText('')
    await button.hover()
    await expect(page.locator('[role="tooltip"]:not([data-state="closed"])')).toHaveText(hint,{timeout:3000})
  }
  await checkHint('移动','Move')
  await checkHint('编辑网格','Edit Mesh')
  await edit.focus()
  await page.keyboard.press('Enter')
  await expect(menu.getByRole('button', { name: '面', exact: true })).toBeFocused()
  await expect(menu).toHaveCount(1)
  /* 只有三维支持网格组件，鼠标回到二维也不能把菜单带走 */
  await plan.hover({ position: { x: 210, y: 325 } })
  await expect(scene.getByRole('group', { name: '网格操作' })).toBeVisible()
  await expect(flat.getByRole('group', { name: '网格操作' })).toHaveCount(0)
  await checkHint('点','Vertex')
  await checkHint('边','Edge')
  await checkHint('面','Face')
  await checkHint('完成网格编辑','Finish Editing')
  await checkHint('点','Vertex')
  await page.waitForTimeout(300)
  const bounds=(await menu.boundingBox())!
  await page.screenshot({
    path: 'test-results/mesh-icons.png',
    clip: { x: bounds.x - 54, y: bounds.y - 58, width: bounds.width + 108, height: bounds.height + 110 },
  })
  await expect(page.getByRole('button', { name: /旋转手柄|^移动$/ })).toHaveCount(0)
  await expect(menu.getByRole('button', { name: '面', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await menu.getByRole('button', { name: '点', exact: true }).click()
  await menu.getByRole('button', { name: 'Operations' }).click()
  await expect(page.getByRole('menuitem', { name: '挤出' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(menu).toBeVisible()
  await split.click()
  await expect(scene.getByRole('button', { name: '点', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await menu.getByRole('button', { name: '边', exact: true }).click()
  await menu.getByRole('button', { name: 'Operations' }).click()
  await expect(page.getByRole('menuitem', { name: '挤出' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(menu).toBeVisible()
  await split.click()
  await expect(menu.getByRole('button', { name: '边', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await done.click()
  await expect(edit).toBeFocused()
  await expect(menu).toHaveCount(0)
  await expect(first).toHaveAttribute('stroke', 'var(--editor-node-selection)')
  await expect(first.locator('path')).toHaveAttribute('d', shape!)
  await expect(page.getByRole('button', { name: /旋转手柄/ })).toHaveCount(2)
  await edit.click()
  await expect(menu.getByRole('button', { name: '面', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await checkHint('面','Face')
  await page.keyboard.press('Escape')
  await expect(edit).toBeVisible({timeout:2000})
  await edit.click()
  await tool.click()
  await expect(menu).toHaveCount(0)
  await expect(tool).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await edit.click()
  /* 网格模式在平面只读，必须从三维更换目标 */
  await boxes.last().click()
  await expect(menu).toHaveAttribute(
    'data-mesh-target',
    (await first.getAttribute('data-plan-node-id'))!,
  )
  const screen = (await scene.locator('canvas').first().boundingBox())!
  await page.mouse.click(screen.x + screen.width / 2 + 82, screen.y + screen.height / 2 - 16)
  await expect(menu).toHaveCount(0)
  await expect(boxes.last()).toHaveAttribute('stroke', 'var(--editor-node-selection)')
  await edit.click()
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^2 层/ }).click()
  await expect(menu).toHaveCount(0)
  await expect(edit).toHaveCount(0)
})

/* page 用两只相隔 1 m 的长方体核对实时轮廓、接触、冲突和取消恢复 */
test('网格预览只替换当前构件，冲突标红，无效与取消恢复原件', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  for (const y of [521, 450]) {
    await tool.click()
    await plan.click({ position: { x: 248, y } })
  }
  const boxes = plan.locator('[data-plan-node-id^="box_"]')
  const box = boxes.last()
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  const neighbor = (await boxes.first().locator('path').getAttribute('d'))!
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  await page.mouse.click(cx, cy + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await page.keyboard.press('Shift')
  await page.mouse.move(cx, cy + 11)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'z')
  const status = page.getByRole('status').filter({ hasText: '平移 Z' })
  /* 正好贴合邻居时沿 Z 扩展 1 m，候选仍在原节点位置 */
  await page.mouse.move(cx, cy + 41)
  await expect(status).toContainText('+1.000 m')
  await expect(status).not.toContainText('重叠')
  await expect(path).toHaveAttribute('d', 'M-0.5 -0.5 L0.5 -0.5 L0.5 1.5 L-0.5 1.5 Z')
  await expect(boxes).toHaveCount(2)
  await expect(boxes.first().locator('path')).toHaveAttribute('d', neighbor)
  /* 进入冲突时保留几何，越过对侧时只能显示正式模型 */
  await page.mouse.move(cx, cy + 56)
  await expect(status).toContainText('与同层构件重叠')
  await expect(path).toHaveAttribute('d', 'M-0.5 -0.5 L0.5 -0.5 L0.5 2 L-0.5 2 Z')
  const invalid = await page.evaluate(
    /* 从当前主题读取反馈色 */ () => getComputedStyle(document.documentElement).getPropertyValue('--editor-site-invalid').trim(),
  )
  await expect(box).toHaveAttribute('stroke', invalid)
  await page.mouse.move(cx, cy - 28)
  await expect(status).toContainText('整体朝内')
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.move(cx, cy + 41)
  await expect(path).not.toHaveAttribute('d', original)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')

  /* dy 指定终点高度，沿局部 Z 轴再次从同一源位置抓取 */
  async function dragSide(dy: number) {
    await page.mouse.move(cx, cy + 11)
    await page.mouse.down()
    await expect(menu).toHaveAttribute('data-mesh-constraint', 'z')
    await page.mouse.move(cx, cy + dy)
  }
  /* 改变选择方式先取消捕获，旧指针松开不能写入预览 */
  await dragSide(41)
  await expect(path).not.toHaveAttribute('d', original)
  await menu.getByRole('button', { name: '边', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.mouse.up()
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await expect(path).toHaveAttribute('d', original)
  await menu.getByRole('button', { name: '面', exact: true }).click()
  await page.mouse.click(cx, cy + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  /* 让最后一次移动仍然合法，只在原生释放事件进入冲突区，不能提交旧预览 */
  const input = await page.context().newCDPSession(page)
  await input.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: cx, y: cy + 11, button: 'left', buttons: 1, clickCount: 1,
  })
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'z')
  await input.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: cx, y: cy + 41, button: 'left', buttons: 1,
  })
  await expect(status).toContainText('+1.000 m')
  await input.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: cx, y: cy + 56, button: 'left', clickCount: 1,
  })
  await input.detach()
  await expect(path).toHaveAttribute('d', original)
  await expect(page.getByRole('status').filter({ hasText: '与同层构件重叠' })).toBeVisible()
  /* 再次拖动到贴合位置，松手后保留选择与形状。退出编辑后验证正式投影 */
  await dragSide(41)
  await page.mouse.up()
  await expect(menu).not.toHaveAttribute('data-mesh-constraint')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await page.keyboard.press('Escape')
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(path).toHaveAttribute('d', 'M-0.5 -0.5 L0.5 -0.5 L0.5 1.5 L-0.5 1.5 Z')
  await expect(boxes.first().locator('path')).toHaveAttribute('d', neighbor)
})

/* page 在单 3D 提交侧面，再用键盘完成按钮取消顶面草稿，切回 2D 读取正式轮廓 */
test('单三维松手保留侧面，完成按钮不提交尚未释放的手势', async ({ page }) => {
  await page.goto('/editor')
  const scene = page.getByLabel('3D 视图')
  const canvas = scene.locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await canvas.click()
  await canvas.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const x = bounds.x + bounds.width / 2
  const y = bounds.y + bounds.height / 2
  await page.mouse.click(x, y + 9)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await page.keyboard.press('Shift')
  await page.mouse.move(x, y + 21)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'z')
  await page.mouse.move(x, y + 76)
  await expect(page.getByRole('status').filter({ hasText: '平移 Z' })).toContainText('+1.000 m')
  await page.mouse.up()
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  /* 侧面拉长后菜单随顶部中心向下移动，从未被按钮遮挡的顶面内部重新选面 */
  await page.mouse.click(x, y - 15)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.mouse.move(x, y - 26)
  await page.mouse.down()
  await page.mouse.move(x, y - 55)
  await expect(page.getByRole('status').filter({ hasText: '平移 Y' })).toContainText('+0.500 m')
  await menu.getByRole('button', { name: '完成网格编辑' }).focus()
  await page.keyboard.press('Enter')
  await page.mouse.up()
  await expect(menu).toHaveCount(0)
  /* 高度 1.5 m 的顶面覆盖该点，取消后应位于 1 m 实体之外 */
  await page.getByRole('button', { name: '编辑网格' }).click()
  await page.mouse.click(x, y - 76)
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await scene.getByRole('button', { name: '2D', exact: true }).click()
  const path = page.locator('[data-plan-node-id^="box_"] path')
  await expect(path).toHaveAttribute('d', 'M-0.5 -0.5 L0.5 -0.5 L0.5 1.5 L-0.5 1.5 Z')
})

/* page 使用正对楼层的默认分屏相机，验证网格拾取独占三维输入 */
test('网格拾取只选可见组件，面内对角线不可选，平面不接管输入', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  const canvas = scene.locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 248, y: 450 } })
  const box = plan.locator('[data-plan-node-id^="box_"]')
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2,
    cy = bounds.y + bounds.height / 2
  await page.mouse.move(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-hovered', 'top', { timeout: 3000 })
  const operations = menu.getByRole('button', { name: 'Operations' })
  const extrude = page.getByRole('menuitem', { name: '挤出' })
  await expect(menu.getByRole('button', { name: '挤出' })).toHaveCount(0)
  /* 胶囊提示居中跟在网格菜单下方，不能遮挡同一位置的三维拾取 */
  const tip = menu.getByRole('status')
  await expect(tip).toContainText('选择面')
  await expect(tip).toHaveCSS('pointer-events', 'none')
  const bar = (await menu.boundingBox())!
  const pill = (await tip.boundingBox())!
  expect(Math.abs(pill.x + pill.width / 2 - bar.x - bar.width / 2)).toBeLessThan(1)
  expect(pill.y - bar.y - bar.height).toBeGreaterThan(0)
  expect(pill.y - bar.y - bar.height).toBeLessThan(6)
  await operations.click()
  await expect(extrude).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.keyboard.press('e')
  await expect(tip).toContainText('选择面')
  await page.mouse.click(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  /* 先验证下拉菜单独占 Esc，再从菜单项启动单次挤出 */
  await operations.click()
  await expect(extrude).toBeEnabled()
  await expect(extrude).toHaveAttribute('aria-keyshortcuts', 'E')
  /* 弹出操作菜单后，悬停旁边的按钮不能让提示层抢走 Esc */
  await menu.getByRole('button', { name: '面', exact: true }).hover()
  await page.waitForTimeout(350)
  await page.keyboard.press('Escape')
  await expect(extrude).toHaveCount(0)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await operations.click()
  await extrude.click()
  await expect(tip).toContainText('单面挤出')
  await expect(page.getByRole('group', { name: '组件位移吸附' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(tip).toContainText('已选中 1 个面')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  /* 组合键不触发命令，重复 E 不退出，Esc 恢复原顶面变换 */
  await page.keyboard.press('Shift+e')
  await expect(tip).not.toContainText('单面挤出')
  await page.keyboard.press('e')
  await expect(tip).toContainText('单面挤出')
  await page.keyboard.press('e')
  await expect(tip).toContainText('单面挤出')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  /* 楼层列表独占键盘输入，不能启动挤出或同时清掉顶面 */
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.keyboard.press('e')
  await expect(tip).toContainText('已选中 1 个面')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')

  /* 默认相机下顶面正上方是 Y 杆，捕获后移出并取消仍保留原选择 */
  await page.mouse.move(cx, cy - 26)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'y')
  /* 活动拖动独占输入，E 不能替换当前草稿 */
  await page.keyboard.press('e')
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'y')
  /* 以按下点为零，反向经过起点时符号跟随局部正轴变化 */
  const distance = page.getByRole('status').filter({ hasText: '平移 Y' })
  await expect(distance).toContainText('0.000 m')
  await page.mouse.move(cx, cy - 46)
  await expect(distance).toHaveText(/平移 Y \+\d+\.\d{3} m/)
  await page.mouse.move(cx, cy - 16)
  await expect(distance).toHaveText(/平移 Y -\d+\.\d{3} m/)
  await page.mouse.move(cx, cy - 26)
  await expect(distance).toHaveText(/平移 Y 0\.000 m/)
  await page.mouse.move(bounds.x - 10, cy + 50, { steps: 5 })
  await page.keyboard.press('Escape')
  await expect(menu).not.toHaveAttribute('data-mesh-constraint')
  await page.mouse.up()
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.mouse.move(cx, cy + 5)
  await expect(menu).toHaveAttribute('data-mesh-hovered', 'side-2')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  /* dx、dy 为相对画布中心的像素偏移，constraint 对应手柄，selected 在释放后应保持不变 */
  async function checkHandle(dx: number, dy: number, constraint: string, selected: string) {
    await page.mouse.move(cx + dx, cy + dy)
    await page.mouse.down()
    await expect(menu).toHaveAttribute('data-mesh-constraint', constraint)
    await page.mouse.up()
    await expect(menu).not.toHaveAttribute('data-mesh-constraint')
    await expect(menu).toHaveAttribute('data-mesh-selected', selected)
  }
  /* 顶面同样能接管横向移动和缩放 */
  await checkHandle(7, -21, 'x', 'top')
  await checkHandle(15, -21, 'scale-x', 'top')
  /* 侧面 X 旋转弧与 Z 杆投影重叠，分别命中前方弧线和外侧轴杆 */
  await page.mouse.click(cx, cy + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await checkHandle(0, 10, 'rotate-x', 'side-2')
  await checkHandle(0, 11, 'z', 'side-2')
  await checkHandle(7, 5, 'x', 'side-2')
  /* XZ 抓取点离网，切档和 Alt 都从同一份原始位移重算 */
  const snap = page.getByRole('group', { name: '组件位移吸附' })
  const plane = page.getByRole('status').filter({ hasText: '平移 XZ' })
  await page.mouse.move(cx + 3, cy + 7)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'xz')
  await expect(plane).toContainText('距离 0.000 m')
  await page.mouse.move(cx - 10, cy + 16)
  await expect(plane).toHaveText(/X -[\d.]+ m · Z \+[\d.]+ m · 距离 [\d.]+ m/)
  const raw = await plane.innerText()
  await page.keyboard.press('Shift')
  await expect(snap.getByRole('button', { name: '网格步长 0.5 米' })).toBeVisible()
  await expect(plane).toContainText('X -0.500 m · Z +0.500 m · 距离 0.707 m')
  await page.keyboard.down('Alt')
  await expect(plane).toHaveText(raw)
  await page.keyboard.up('Alt')
  await expect(plane).toContainText('距离 0.707 m')
  await page.keyboard.press('Control')
  await expect(snap.getByRole('button', { name: '网格步长 0.25 米' })).toBeVisible()
  await expect(plane).toContainText('距离 0.354 m')
  await page.mouse.move(cx + 3, cy + 7)
  await expect(plane).toContainText('距离 0.000 m')
  await page.mouse.up()
  await expect(menu).not.toHaveAttribute('data-mesh-constraint')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await page.keyboard.press('Shift')
  await menu.getByRole('button', { name: '边', exact: true }).click()
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await page.mouse.click(cx, cy - 21)
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await expect(plan.locator('[data-mesh-edge]')).toHaveCount(0)
  await page.mouse.click(cx, cy - 6)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top-2')
  /* 沿边自身方向平移会扭曲邻面，但仍可抓取原轴 */
  await checkHandle(7, -6, 'x', 'top-2')
  await checkHandle(15, -6, 'scale-x', 'top-2')
  await checkHandle(3, -3, 'xz', 'top-2')
  await checkHandle(0, -11, 'y', 'top-2')
  await box.click()
  await plan.click({ position: { x: 125, y: 300 } })
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top-2')
  await page.keyboard.press('Escape')
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await menu.getByRole('button', { name: '点', exact: true }).click()
  /* 背面底角投影在顶面之内，不能穿过顶面选到遮挡点 */
  await page.mouse.click(cx + 16, cy - 14)
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await page.mouse.click(cx + 18, cy - 6)
  await expect(menu).toHaveAttribute('data-mesh-selected', 't2', { timeout: 3000 })
  await expect(page.getByText(/已选中 1 个顶点/)).toBeVisible()
  /* 普通角点的三条轴都会破坏相邻面共面性，保留选中反馈，旧轴杆不能再捕获指针 */
  const issue = page.getByRole('status').filter({ hasText: '受相邻面约束' })
  await expect(issue).toContainText('改选相邻边或面')
  const outline = (await box.locator('path').getAttribute('d'))!
  await page.mouse.move(cx + 25, cy - 6)
  await page.mouse.down()
  await expect(menu).not.toHaveAttribute('data-mesh-constraint')
  await page.mouse.move(cx + 35, cy - 6)
  await page.mouse.up()
  await expect(box.locator('path')).toHaveAttribute('d', outline)
  await expect(menu).toHaveAttribute('data-mesh-selected', 't2')
  await page.keyboard.press('Escape')
  await expect(issue).toHaveCount(0)
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await menu.getByRole('button', { name: '完成网格编辑' }).click()
  await expect(menu).toHaveCount(0)
  await expect(box).toHaveAttribute('stroke', 'var(--editor-node-selection)')

  /* 单 2D 提供整体动作，进入网格时切换到 3D，返回单 2D 时结束网格会话 */
  await page.getByRole('button', { name: 'Split' }).click()
  await scene.getByRole('button', { name: '2D', exact: true }).click()
  const flat = page.getByLabel('2D 视图', { exact: true })
  await expect(flat.getByRole('button', { name: '移动', exact: true })).toBeVisible()
  await flat.getByRole('button', { name: '编辑网格' }).focus()
  await page.keyboard.press('Enter')
  await expect(scene.getByRole('group', { name: '网格操作' })).toBeVisible()
  await expect(flat).toBeHidden()
  await expect(scene.getByRole('button', { name: '面', exact: true })).toBeFocused({
    timeout: 2000,
  })
  /* 从菜单实际宽度和布局宽度读出缩放，拉近不超过原尺寸，拉远不小于一半 */
  function menuScale() {
    return menu.evaluate(
      /* element 是操作栏本身，不含下方提示 */
      (element) =>
        element.getBoundingClientRect().width / Number.parseFloat(getComputedStyle(element).width),
    )
  }
  await canvas.hover()
  /* 轨道相机限制单次滚轮步幅，连续滚动覆盖两端 */
  for (let i = 0; i < 18; i++) await page.mouse.wheel(0, -120)
  await expect.poll(menuScale).toBeCloseTo(1, 2)
  for (let i = 0; i < 32; i++) await page.mouse.wheel(0, 120)
  await expect.poll(menuScale).toBeCloseTo(0.5, 2)
  await scene.getByRole('button', { name: '2D', exact: true }).click()
  await expect(menu).toHaveCount(0)
  await expect(flat.getByRole('button', { name: '移动', exact: true })).toBeVisible()
  await expect(box).toHaveAttribute('stroke', 'var(--editor-node-selection)')
})

/* page 从顶面 XZ 拖动切回原件，再用 X 杆错移，核对分屏悬挑与斜面拾取 */
test('斜柱体提交后保留俯视投影和斜面标识', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 248, y: 450 } })
  const box = plan.locator('[data-plan-node-id^="box_"]')
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  await page.mouse.click(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.keyboard.press('Shift')
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  /* 先沿 Z 单轴预览，取消后再从同一锚点抓取 XZ 平面 */
  await page.mouse.move(cx, cy - 14)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'z', { timeout: 3000 })
  await page.mouse.move(cx, cy + 1)
  await expect(path).toHaveAttribute('d', 'M-0.5 -0.5 L0.5 -0.5 L0.5 1 L-0.5 1 Z')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.move(cx + 3, cy - 19)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'xz', { timeout: 3000 })
  const diagonal = 'M-0.5 -0.5 L0.5 -0.5 L1 0 L1 1 L0 1 L-0.5 0.5 Z'
  await page.mouse.move(cx + 21, cy - 4)
  await expect(path).toHaveAttribute('d', diagonal)
  await page.mouse.move(cx + 3, cy - 19)
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.move(cx + 21, cy - 4)
  await expect(path).toHaveAttribute('d', diagonal)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.mouse.move(cx + 7, cy - 21)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'x')
  await page.mouse.move(cx + 25, cy - 21)
  const outline = 'M-0.5 -0.5 L1 -0.5 L1 0.5 L-0.5 0.5 Z'
  await expect(path).toHaveAttribute('d', outline, { timeout: 3000 })
  await page.mouse.up()
  await expect(menu).not.toHaveAttribute('data-mesh-constraint')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.keyboard.press('Escape')
  await page.mouse.move(cx - 10, cy - 11)
  await expect(menu).toHaveAttribute('data-mesh-hovered', 'side-3', { timeout: 3000 })
  await page.mouse.click(cx - 10, cy - 11)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-3')
  await expect(path).toHaveAttribute('d', outline)
})

/* page 使用默认分屏与 1 m Box，沿顶面 X、Z 两个圆点各放大至 150% */
test('组件缩放按倍率吸附，取消和无效松手不发布，连续两轴生成倒棱台', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  /* 右侧邻居距中心 1.5 m，顶面放大至 150% 安全，250% 穿入 */
  for (const x of [301, 248]) {
    await tool.click()
    await plan.click({ position: { x, y: 450 } })
  }
  const box = plan.locator('[data-plan-node-id^="box_"]').last()
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  await page.mouse.click(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.keyboard.press('Shift')
  const feedback = page.getByRole('status').filter({ hasText: '缩放' })
  /* 按下 X 轴箭头外侧圆点，以按下位置为 100% */
  async function startX() {
    await page.mouse.move(cx + 15, cy - 21)
    await page.mouse.down()
    await expect(menu).toHaveAttribute('data-mesh-constraint', 'scale-x')
    await expect(feedback).toContainText('缩放 X 100%')
  }
  await startX()
  await expect(page.getByRole('button', { name: '倍率步长 50%' })).toBeVisible()
  await page.keyboard.press('Control')
  await expect(page.getByRole('button', { name: '倍率步长 25%' })).toBeVisible()
  for (const step of [10, 5, 50]) {
    await page.keyboard.press('Control')
    await expect(page.getByRole('button', { name: `倍率步长 ${step}%` })).toBeVisible()
  }
  await page.mouse.move(cx + 9, cy - 21)
  await expect(feedback).toContainText('缩放 X 50%')
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.move(cx + 15, cy - 21)
  await expect(feedback).toContainText('缩放 X 100%')
  await page.mouse.move(cx + 34, cy - 21)
  await expect(feedback).toContainText('与同层构件重叠')
  const invalid = await page.evaluate(
    /* 读取主题中的冲突颜色 */
    () =>
      getComputedStyle(document.documentElement).getPropertyValue('--editor-site-invalid').trim(),
  )
  await expect(box).toHaveAttribute('stroke', invalid)
  await page.mouse.move(cx + 21, cy - 21)
  const wider = 'M-0.75 -0.5 L0.75 -0.5 L0.75 0.5 L-0.75 0.5 Z'
  await expect(path).toHaveAttribute('d', wider, { timeout: 3000 })
  await expect(feedback).not.toContainText('重叠')
  await page.keyboard.down('Alt')
  await expect(feedback).not.toContainText('缩放 X 150%')
  await page.keyboard.up('Alt')
  await expect(feedback).toContainText('缩放 X 150%')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  await startX()
  await page.mouse.move(cx + 2, cy - 21)
  await expect(feedback).toContainText('不能压平或翻转')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  /* 最后一次移动合法，只有松手帧穿入，不能提交上一次预览 */
  const input = await page.context().newCDPSession(page)
  await input.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: cx + 15,
    y: cy - 21,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  })
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'scale-x')
  await input.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: cx + 21,
    y: cy - 21,
    button: 'left',
    buttons: 1,
  })
  await expect(path).toHaveAttribute('d', wider)
  await input.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: cx + 34,
    y: cy - 21,
    button: 'left',
    clickCount: 1,
  })
  await input.detach()
  await expect(path).toHaveAttribute('d', original)
  await expect(page.getByRole('status').filter({ hasText: '与同层构件重叠' })).toBeVisible()
  await startX()
  await page.mouse.move(cx + 21, cy - 21)
  await expect(feedback).toContainText('缩放 X 150%')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', wider)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.mouse.move(cx, cy - 8)
  await page.mouse.down()
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'scale-z', { timeout: 3000 })
  await page.mouse.move(cx, cy - 3)
  await expect(feedback).toContainText('缩放 Z 150%', { timeout: 3000 })
  await page.mouse.up()
  await menu.getByRole('button', { name: '完成网格编辑' }).click()
  await expect(path).toHaveAttribute('d', 'M-0.75 -0.75 L0.75 -0.75 L0.75 0.75 L-0.75 0.75 Z')
})

/* page 从正面选中竖直侧面，绕局部 Y 抓取旋转弧，分屏核对候选与松手结果 */
test('组件旋转拒绝顶面扭转，侧面吸附、反拖、取消与提交保持同步', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  /* 右前方放置贴面邻居，负向转动才会穿入 */
  for (const position of [{ x: 266, y: 485 }, { x: 248, y: 450 }]) {
    await tool.click()
    await plan.click({ position })
  }
  const box = plan.locator('[data-plan-node-id^="box_"]').last()
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  const status = page.getByRole('status').filter({ hasText: '旋转 Y' })
  /* y 是面中心相对于画布中心的垂直像素偏移 */
  async function grab(y: number) {
    await page.mouse.move(cx + 6, cy + y + 5)
    await page.mouse.down()
    await expect(menu).toHaveAttribute('data-mesh-constraint', 'rotate-y', { timeout: 2000 })
    await expect(status).toContainText('旋转 Y 0°')
  }
  await page.mouse.click(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  /* 顶面扭转允许抓取，拖动时由领域说明不能提交的原因 */
  await grab(-21)
  await page.mouse.move(cx + 13, cy - 15)
  await expect(status).toContainText('不共面', { timeout: 2500 })
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  await page.keyboard.press('Escape')
  await page.mouse.click(cx - 9, cy + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await grab(4)
  await page.mouse.move(cx + 6, cy + 15)
  await expect(status).toContainText('与同层构件重叠', { timeout: 2500 })
  const invalid = await page.evaluate(
    /* 与平移、缩放使用相同的冲突主题色 */
    () =>
      getComputedStyle(document.documentElement).getPropertyValue('--editor-site-invalid').trim(),
  )
  await expect(box).toHaveAttribute('stroke', invalid)
  await page.mouse.move(cx + 13, cy + 10)
  await expect(status).toContainText('旋转 Y 15°', { timeout: 2500 })
  await expect(status).not.toContainText('重叠')
  await expect(path).not.toHaveAttribute('d', original)
  const rotated = (await path.getAttribute('d'))!
  await page.keyboard.down('Alt')
  await expect(status).toContainText('自由旋转')
  await expect(path).not.toHaveAttribute('d', rotated)
  await page.keyboard.up('Alt')
  await expect(path).toHaveAttribute('d', rotated)
  await page.mouse.move(cx + 6, cy + 9)
  await expect(path).toHaveAttribute('d', original)
  await page.mouse.move(cx + 13, cy + 10)
  await expect(path).toHaveAttribute('d', rotated)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(path).toHaveAttribute('d', original)
  /* 按下后不发送中间移动事件，仅在松手时改变角度，验证最后一帧独立求解 */
  const input = await page.context().newCDPSession(page)
  await input.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: cx + 6,
    y: cy + 9,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  })
  await expect(menu).toHaveAttribute('data-mesh-constraint', 'rotate-y')
  await input.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: cx + 13,
    y: cy + 10,
    button: 'left',
    clickCount: 1,
  })
  await input.detach()
  await expect(menu).not.toHaveAttribute('data-mesh-constraint')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await menu.getByRole('button', { name: '完成网格编辑' }).click()
  await expect(path).toHaveAttribute('d', rotated)
})

/* page 以同层邻居限制 +Z 外挤，验证同一份候选的撤销、拒绝和正式确认 */
test('单面挤出跟随鼠标，Esc 恢复，冲突拒绝，确认后保留原端面', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  for (const y of [521, 450]) {
    await tool.click()
    await plan.click({ position: { x: 248, y } })
  }
  const boxes = plan.locator('[data-plan-node-id^="box_"]')
  const box = boxes.last()
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  await page.mouse.click(cx, cy + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  const status = menu.getByRole('status')
  /* 未产生鼠标位移时点击原地，不能按点击点和面中心的偏移量挤出 */
  await page.keyboard.press('e')
  await expect(status).toContainText('单面挤出')
  await page.mouse.down()
  await page.mouse.up()
  await expect(status).toContainText('正距离')
  await expect(path).toHaveAttribute('d', original)
  await page.keyboard.press('e')
  await expect(status).toContainText('单面挤出')
  await page.mouse.move(cx, cy + 21)
  await expect(path).not.toHaveAttribute('d', original)
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await expect(path).toHaveAttribute('d', original)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')

  /* 上一命令留下的松手与点击不能发布新命令的候选 */
  await page.keyboard.press('e')
  await expect(status).toContainText('单面挤出')
  await page.mouse.move(cx, cy + 27)
  await expect(path).not.toHaveAttribute('d', original)
  await page.mouse.up()
  await expect(status).toContainText('单面挤出', { timeout: 2000 })
  await page.keyboard.press('Escape')
  await expect(path).toHaveAttribute('d', original)

  await page.mouse.move(cx, cy + 5)
  await page.keyboard.press('e')
  await expect(status).toContainText('单面挤出')
  await page.mouse.move(cx, cy + 65)
  await expect(status).toContainText('重叠')
  await page.mouse.click(cx, cy + 65)
  await expect(path).toHaveAttribute('d', original)
  await expect(status).toContainText('重叠')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')

  await page.mouse.move(cx, cy + 5)
  await page.keyboard.press('e')
  await expect(status).toContainText('单面挤出')
  await page.mouse.move(cx, cy + 21)
  await expect(path).not.toHaveAttribute('d', original)
  const preview = (await path.getAttribute('d'))!
  await page.mouse.click(cx, cy + 21)
  await expect(status).toContainText('已选中 1 个面')
  await expect(status).not.toContainText('重叠')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await expect(path).toHaveAttribute('d', preview)
  /* 改变画布宽度会使旧投影失效，保留前一次已提交的拓扑 */
  await page.keyboard.press('e')
  await expect(status).toContainText('单面挤出')
  await page.mouse.move(cx, cy + 26)
  await expect(path).not.toHaveAttribute('d', preview)
  await page.getByRole('button', { name: '关闭 Build 面板' }).click()
  await expect(status).toContainText('已选中 1 个面', { timeout: 3000 })
  await expect(path).toHaveAttribute('d', preview)
  await menu.getByRole('button', { name: '完成网格编辑' }).click()
  await expect(path).toHaveAttribute('d', preview)
})

/** page 从顶面挤出，验证实际画面中的共面分段线，背面边线仍由实体遮挡 */
test('Block 顶面挤出后保留正面分段线，背面线不透出', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  await page.getByRole('button', { name: '放置 Box' }).click()
  await plan.click({ position: { x: 248, y: 450 } })
  await plan.locator('[data-plan-node-id^="box_"]').click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  await page.mouse.click(cx, cy - 21)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'top')
  await page.keyboard.press('e')
  await expect(menu.getByRole('status')).toContainText('单面挤出')
  /** 向右避开浮动菜单，沿顶面法线抬高，确认后移开鼠标 */
  await page.mouse.move(cx + 98, cy - 52)
  await page.mouse.click(cx + 98, cy - 52)
  await page.mouse.move(cx + 120, cy + 80)
  await expect(menu.getByRole('status')).toContainText('已选中 1 个面')

  /** 截取正面内部，排除轮廓与手柄，比较线条和上下相邻面之间的颜色差 */
  const shot = await canvas.screenshot({ scale: 'css' })
  const coverage = await page.evaluate(
    /** data 为真实画布截图，统计分段线横跨的像素列数 */
    async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(data)).blob())
      const context = new OffscreenCanvas(20, 50).getContext('2d')!
      context.drawImage(bitmap, 10 - Math.floor(bitmap.width / 2), 45 - bitmap.height / 2)
      bitmap.close()
      const pixels = context.getImageData(0, 0, 20, 50).data
      /** row 是默认相机下原顶边投影，容许上下两像素的取整误差 */
      function lineWidth(row: number) {
        let width = 0
        for (let x = 0; x < 20; x++) {
          for (let y = row - 2; y <= row + 2; y++) {
            const i = (y * 20 + x) * 4
            const above = i - 3 * 20 * 4
            const below = i + 3 * 20 * 4
            /** offset 是相邻面像素的起始位置，取 RGB 最大差值以兼容不同主题 */
            const contrast = (offset: number) =>
              Math.max(
                Math.abs(pixels[i]! - pixels[offset]!),
                Math.abs(pixels[i + 1]! - pixels[offset + 1]!),
                Math.abs(pixels[i + 2]! - pixels[offset + 2]!),
              )
            if (contrast(above) < 30 || contrast(below) < 30) continue
            width++
            break
          }
        }
        return width
      }
      return { front: lineWidth(45 - 6), back: lineWidth(45 - 36) }
    },
    'data:image/png;base64,' + shot.toString('base64'),
  )
  expect(coverage.front).toBeGreaterThanOrEqual(18)
  expect(coverage.back).toBe(0)
})

/* page 在三维连续选面外挤，再从平面图验证正式凹口的占用 */
test('新增侧壁可继续挤出 L 形，凹口穿入拒绝、贴边允许', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  /* 偏左放置，让默认相机同时看见 +X 和 +Z 侧壁 */
  await tool.click()
  await plan.click({ position: { x: 124, y: 450 } })
  const boxes = plan.locator('[data-plan-node-id^="box_"]')
  const path = boxes.first().locator('path')
  await boxes.first().click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const status = menu.getByRole('status')
  const bounds = (await canvas.boundingBox())!

  /* x、y 为画布内确认点，提交后选面身份和二维轮廓应与预览一致 */
  async function extrude(x: number, y: number) {
    const selected = (await menu.getAttribute('data-mesh-selected'))!
    const before = (await path.getAttribute('d'))!
    await page.keyboard.press('e')
    await expect(status).toContainText('单面挤出')
    await page.mouse.move(bounds.x + x, bounds.y + y)
    await expect(path).not.toHaveAttribute('d', before)
    const preview = (await path.getAttribute('d'))!
    await page.mouse.click(bounds.x + x, bounds.y + y)
    await expect(status).toContainText('已选中 1 个面')
    await expect(menu).toHaveAttribute('data-mesh-selected', selected)
    await expect(path).toHaveAttribute('d', preview)
    return preview
  }

  await canvas.click({ position: { x: 140, y: 445 } })
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-1')
  const firstOutline = await extrude(215, 445)
  await canvas.click({ position: { x: 175, y: 455 } })
  await expect(menu).toHaveAttribute('data-mesh-selected', /^extrude-\d+$/)
  const sideId = (await menu.getAttribute('data-mesh-selected'))!
  const outline = await extrude(175, 520)
  /** 撤销第二步保留有效侧壁，撤销第一步则清除消失的选面 */
  await page.keyboard.press('Control+z')
  await expect(path).toHaveAttribute('d', firstOutline)
  await expect(menu).toHaveAttribute('data-mesh-selected', sideId)
  await page.keyboard.press('Control+z')
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await page.keyboard.press('Control+y')
  await expect(path).toHaveAttribute('d', firstOutline)
  await page.keyboard.press('Control+y')
  await expect(path).toHaveAttribute('d', outline)
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await menu.getByRole('button', { name: '完成网格编辑' }).click()
  await expect(path).toHaveAttribute('d', outline)
  expect(outline.match(/[ML]/g)).toHaveLength(6)
  /* 退出后重新从三维命中端面，不能沿用上次会话中的选择 */
  await page.getByRole('button', { name: '编辑网格' }).click()
  await expect(menu).not.toHaveAttribute('data-mesh-selected')
  await canvas.click({ position: { x: 175, y: 520 } })
  await expect(menu).toHaveAttribute('data-mesh-selected', sideId)
  await menu.getByRole('button', { name: '完成网格编辑' }).click()

  /* 凹口内沿为 x=-3，先让新 Box 穿入 0.5 m，再退到贴边位置重试 */
  await tool.click()
  const conflict = page.getByText('与同层构件重叠', { exact: true })
  await plan.click({ position: { x: 142, y: 503 } })
  await expect(conflict).toBeVisible()
  await expect(boxes).toHaveCount(1)
  await plan.click({ position: { x: 124, y: 503 } })
  await expect(conflict).toHaveCount(0)
  await expect(boxes).toHaveCount(2)
  await expect(boxes.last().locator('path')).toHaveAttribute('d', 'M-4 1 L-3 1 L-3 2 L-4 2 Z')
  await expect(path).toHaveAttribute('d', outline)

  /* 切到单二维后移动整件，邻居保持不动 */
  await plan.click({ position: { x: 180, y: 450 } })
  await page.getByLabel('3D 视图').getByRole('button', { name: '2D', exact: true }).click()
  await page.getByRole('button', { name: '移动', exact: true }).click()
  const rect = (await plan.boundingBox())!
  await plan.click({ position: { x: rect.width / 2, y: rect.height / 2 } })
  await expect(path).not.toHaveAttribute('d', outline)
  /* 原点从 x=-3.5 移到 0，按六个转角逐一核对整个 L 形的平移量 */
  const before = outline.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
  const after = (await path.getAttribute('d'))!.match(/-?\d+(?:\.\d+)?/g)!.map(Number)
  expect(after).toHaveLength(12)
  for (const [i, coordinate] of before.entries()) {
    expect(after[i]).toBeCloseTo(coordinate + (i % 2 === 0 ? 3.5 : 0), 8)
  }
  await expect(boxes.last().locator('path')).toHaveAttribute('d', 'M-4 1 L-3 1 L-3 2 L-4 2 Z')
})

/* page 以同一侧面验证越界停留、松手拒绝、Esc 和回拖确认 */
test('连续旋转越界只显示安全预览，回拖后才提交', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 248, y: 450 } })
  const box = plan.locator('[data-plan-node-id^="box_"]')
  const path = box.locator('path')
  const original = (await path.getAttribute('d'))!
  await box.click()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const status = menu.getByRole('status')
  const bounds = (await canvas.boundingBox())!
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2
  await page.mouse.click(x, y + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  for (const action of ['release', 'cancel', 'recover']) {
    await page.mouse.move(x + 6, y + 9)
    await page.mouse.down()
    await expect(menu).toHaveAttribute('data-mesh-constraint', 'rotate-y', { timeout: 3000 })
    if (action === 'cancel') {
      /* 自由角仍在合法范围，15° 吸附会把同一指针位置推到 -120° */
      await page.mouse.move(x - 13, y + 9)
      await expect(status).toContainText('旋转 Y -120°', { timeout: 3000 })
      await expect(status).toContainText('预览停在')
      await page.keyboard.down('Alt')
      await expect(status).toContainText('自由旋转')
      await expect(status).not.toContainText('预览停在')
      await page.keyboard.up('Alt')
      await expect(status).toContainText('预览停在')
    }
    await page.mouse.move(x - 12, y - 1)
    await expect(status).toContainText('预览停在', { timeout: 3000 })
    await expect(path).not.toHaveAttribute('d', original)
    const limited = (await path.getAttribute('d'))!
    await page.mouse.move(x - 10, y - 3)
    await expect(path).toHaveAttribute('d', limited)
    if (action === 'cancel') await page.keyboard.press('Escape')
    if (action === 'recover') {
      /* 沿原弧反向跨回零点，直接跨过圆心会被识别为继续旋转一圈 */
      await page.mouse.move(x - 10, y + 12)
      await page.mouse.move(x + 6, y + 9)
      await page.mouse.move(x + 13, y + 10)
      await expect(status).toContainText('旋转 Y 15°')
      await expect(status).not.toContainText('预览停在')
      await expect(path).not.toHaveAttribute('d', limited)
    }
    const expected = action === 'recover' ? (await path.getAttribute('d'))! : original
    await page.mouse.up()
    await expect(menu).not.toHaveAttribute('data-mesh-constraint')
    await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
    await expect(path).toHaveAttribute('d', expected)
    if (action === 'release') await expect(status).toContainText('穿插')
  }
  await expect(path).not.toHaveAttribute('d', original)
})

/* page 先在平面转动整件，再用三维射线选面，核对外挤方向随构件旋转 */
test('S2-11 整件旋转后在三维拾取侧面并沿局部法线挤出', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  await expect(canvas).toBeVisible({ timeout: 45000 })
  const tool = page.getByRole('button', { name: '放置 Box' })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  await plan.click({ position: { x: 248, y: 450 } })
  const box = plan.locator('[data-plan-node-id^="box_"]')
  await box.click()
  const bounds = (await box.boundingBox())!
  const cx = bounds.x + bounds.width / 2,
    cy = bounds.y + bounds.height / 2
  const handle = page
    .getByLabel('2D 视图', { exact: true })
    .getByRole('button', { name: '旋转手柄' })
  const rect = (await handle.boundingBox())!
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  const target = Math.atan2(y - cy, x - cx) - Math.PI / 6
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(cx + 100 * Math.cos(target), cy + 100 * Math.sin(target), { steps: 5 })
  await expect(page.locator('[data-rotation-angle]')).toHaveText(['30°', '30°'])
  await page.mouse.up()
  await page.getByRole('button', { name: '编辑网格' }).click()
  const menu = page.getByRole('group', { name: '网格操作' })
  const path = box.locator('path')
  const before = (await path.getAttribute('d'))!
  const view = (await canvas.boundingBox())!
  const sx = view.x + view.width / 2,
    sy = view.y + view.height / 2
  await page.mouse.click(sx + 9, sy + 5)
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2', { timeout: 3000 })
  await page.keyboard.press('e')
  await expect(menu.getByRole('status')).toContainText('单面挤出')
  await page.mouse.move(sx + 27, sy + 35)
  await expect(path).not.toHaveAttribute('d', before)
  const preview = (await path.getAttribute('d'))!
  await page.mouse.click(sx + 27, sy + 35)
  await expect(menu.getByRole('status')).toContainText('已选中 1 个面')
  await expect(menu).toHaveAttribute('data-mesh-selected', 'side-2')
  await menu.getByRole('button', { name: '完成网格编辑' }).click()
  await expect(path).toHaveAttribute('d', preview)
  /* 原点处的矩形仅向一侧伸长，中心偏移应沿旋转后的局部 +Z */
  const [dx, dz] = await path.evaluate(
    /* element 为楼层坐标下的正式轮廓 */ (element: SVGPathElement) => {
      const b = element.getBBox()
      return [b.x + b.width / 2, b.y + b.height / 2] as const
    },
  )
  expect(dz).toBeGreaterThan(0)
  expect(dx / dz).toBeCloseTo(Math.tan(Math.PI / 6), 5)
})
