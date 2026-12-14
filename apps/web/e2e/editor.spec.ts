/** 验证双视口共用草稿并且取消不写入正式场景 */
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
