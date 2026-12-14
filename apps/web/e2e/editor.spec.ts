/** 验证双视口共用草稿、正式墙拾取、遮挡和 Box 贴墙摆放 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import { expect, test } from '@playwright/test'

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

/* page 在同一个分屏平面图内绘制外框与两条对角线，分别命中交点两侧 */
test('交叉的对角墙可逐段选中，另一半不跟随高亮', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const walls = plan.locator('[data-plan-node-id]')
  const rectangle = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await rectangle.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  /* x、y 为固定测试视口内相对平面图左上角的落点 */
  async function pick(x: number, y: number) {
    await plan.click({ position: { x, y } })
  }
  await rectangle.click()
  await pick(141, 344)
  await pick(354, 556)
  await expect(walls).toHaveCount(4)
  await page.getByRole('button', { name: 'Wall', exact: true }).click()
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
      ids.add(id!)
    }
  }
  expect(ids.size).toBe(4)
})

/* page 在分屏中从既有墙的两个角点追加相邻矩形，重复确认不得叠墙 */
test('Rectangle 相邻绘制只补三面墙，共墙只选中一个节点', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const walls = plan.locator('[data-plan-node-id]')
  const tool = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await tool.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await tool.click()
  /* x、y 均相对二维视口，第二个矩形从已有墙端点向右扩展 */
  async function pick(x: number, y: number) {
    await plan.click({ position: { x, y } })
  }
  await pick(106, 361)
  await pick(248, 538)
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
    const before = await path.getAttribute('d')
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
