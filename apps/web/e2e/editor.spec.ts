/** 验证双视口共用草稿、取消零写入与正式分段拾取 */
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
