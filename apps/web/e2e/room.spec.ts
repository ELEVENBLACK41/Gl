/** 用真实绘墙与摆放手势复验房间底图、分室及历史 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import type { Mesh, MeshStandardMaterial, Scene } from 'three'

declare global {
  interface Window {
    roomScenes: Set<Scene>
  }
}

/** page 通过 Three 自带的观察事件收集真实场景，仅在当前测试页面安装 */
async function observeScenes(page: Page) {
  await page.addInitScript(
    /** 在画布创建前订阅场景，避免向业务组件注入测试状态 */
    () => {
      const scenes = new Set<Scene>()
      const tools = new EventTarget()
      tools.addEventListener(
        'observe',
        /** event 同时会报告渲染器，只收集场景 */ (event) => {
          const scene = (event as CustomEvent<Scene>).detail
          if (scene.isScene) scenes.add(scene)
        },
      )
      Object.assign(window, { __THREE_DEVTOOLS__: tools, roomScenes: scenes })
    },
  )
}

/** page 中应有 count 片地板，局部范围须与 SVG 净区吻合，且每米纹理密度相同 */
async function checkFloors(page: Page, count: number) {
  await expect(page.getByLabel('3D 视图').locator('canvas').first()).toBeVisible()
  await expect
    .poll(
      /** 等待异步画布和同一次提交的两侧几何全部更新 */
      () =>
        page.evaluate(
          /** 读取真实顶点及 UV，不依赖渲染顺序和房间编号 */
          () => {
            const floors: string[] = []
            const materials = new Set<MeshStandardMaterial>()
            /** 按厘米以下精度消除 SVG 和 GPU 单精度顶点差异 */
            function bounds(x: number, z: number, width: number, depth: number) {
              return [x, z, width, depth]
                .map(/** value 为米制位置或尺寸 */ (value) => value.toFixed(4))
                .join(',')
            }
            for (const scene of window.roomScenes) {
              scene.traverseVisible(
                /** object 为实际可见的三维构件 */ (object) => {
                  const mesh = object as Mesh
                  const material = mesh.material as MeshStandardMaterial
                  if (mesh.geometry?.type !== 'ShapeGeometry' || !material.map) return
                  materials.add(material)
                  const position = mesh.geometry.getAttribute('position')
                  const uv = mesh.geometry.getAttribute('uv')
                  for (let i = 0; i < position.count; i++) {
                    if (uv.getX(i) !== position.getX(i) || uv.getY(i) !== position.getY(i))
                      throw new Error('木纹原点随房间尺寸移动')
                  }
                  mesh.geometry.computeBoundingBox()
                  const { min, max } = mesh.geometry.boundingBox!
                  floors.push(bounds(min.x, -max.y, max.x - min.x, max.y - min.y))
                },
              )
            }
            const plan = Array.from(
              document.querySelectorAll<SVGPathElement>('[data-plan-underlay-id] path'),
              /** path 提供楼层局部净区，不受缩放影响 */ (path) => {
                const { x, y, width, height } = path.getBBox()
                return bounds(x, y, width, height)
              },
            )
            return {
              count: floors.length,
              aligned: floors.sort().join('|') === plan.sort().join('|'),
              repeats: Array.from(
                materials,
                /** 材质平铺周期以米为单位 */ (material) => material.map!.repeat.toArray(),
              ),
            }
          },
        ),
    )
    .toEqual({ count, aligned: true, repeats: [[1 / 2.4, 1 / 2.4]] })
}

/** page 从空楼层建立房间，确认只有宿主轮廓的底图不占用普通构件的命中层 */
test('M5-3a 矩形闭合铺地，贯通分室，撤销重做后仍可放置和选择 Block', async ({ page }) => {
  await observeScenes(page)
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const floors = plan.locator('[data-plan-underlay-id]')
  const rectangle = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await rectangle.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await rectangle.click()
  await plan.click({ position: { x: 105, y: 308 } })
  await expect(floors).toHaveCount(0)
  await plan.click({ position: { x: 390, y: 592 } })
  await page.keyboard.press('Escape')
  await expect(floors.locator('path')).toBeVisible()
  await expect(floors).toHaveCSS('pointer-events', 'none')
  await checkFloors(page, 1)
  const id = await floors.getAttribute('data-plan-underlay-id')
  const original = await floors.locator('path').getAttribute('d')
  await plan.click({ position: { x: 176, y: 308 } })
  const arrow = plan.locator('[data-move-face="A"]')
  await expect(arrow).toBeVisible()
  const { x, y, width, height } = (await arrow.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + height / 2 + 24, { steps: 3 })
  await page.mouse.up()
  await expect(floors.locator('path')).not.toHaveAttribute('d', original!)
  await checkFloors(page, 1)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(floors.locator('path')).toHaveAttribute('d', original!)
  await page.getByRole('button', { name: 'Wall', exact: true }).click()
  await plan.click({ position: { x: 247, y: 308 } })
  await plan.click({ position: { x: 247, y: 592 } })
  await page.keyboard.press('Escape')
  await expect(floors.locator('path')).toHaveCount(2)
  await checkFloors(page, 2)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(floors).toHaveAttribute('data-plan-underlay-id', id!)
  await expect(floors.locator('path')).toHaveAttribute('d', original!)
  await checkFloors(page, 1)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await expect(floors.locator('path')).toHaveCount(2)
  await checkFloors(page, 2)
  await page.getByRole('button', { name: 'Wall', exact: true }).click()
  await plan.click({ position: { x: 105, y: 450 } })
  await plan.click({ position: { x: 390, y: 450 } })
  await page.keyboard.press('Escape')
  await checkFloors(page, 4)
  await page.getByRole('button', { name: '放置 Box' }).click()
  await plan.click({ position: { x: 176, y: 379 } })
  await page.keyboard.press('Escape')
  const box = plan.locator('[data-plan-node-id^="box_"]')
  await box.click()
  await expect(page.getByRole('button', { name: '编辑网格' })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const buffer = await readFile(await (await download).path())
  await page.evaluate(
    /** 重开只观察新画布，旧场景的延迟卸载不能让断言提前通过 */ () => window.roomScenes.clear(),
  )
  page.once('dialog', /** dialog 确认替换当前场景 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: '导入 JSON' }).click()
  await (await chooser).setFiles({ name: 'rooms.json', mimeType: 'application/json', buffer })
  await expect(page.getByRole('button', { name: '撤销', exact: true })).toBeDisabled()
  if (!(await plan.isVisible())) await page.getByRole('button', { name: 'Split' }).click()
  await checkFloors(page, 4)
})
