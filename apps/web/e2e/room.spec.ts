/** 用真实编辑手势复验房间完成面、标签及历史 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { readFile } from 'node:fs/promises'
import { expect, type Page, test } from '@playwright/test'
import type { Mesh, MeshStandardMaterial, Scene, WebGLRenderer } from 'three'

declare global {
  interface Window {
    roomScenes: Set<Scene>
    roomRenderer: WebGLRenderer
  }
}

/** page 通过 Three 观察事件收集真实场景，fallback 仅在降级用例中模拟大气预计算失败 */
async function observeScenes(page: Page, fallback = false) {
  await page.addInitScript(
    /** 在画布创建前订阅场景，failReadback 指定是否中断首次纹理读回 */
    (failReadback) => {
      const scenes = new Set<Scene>()
      const tools = new EventTarget()
      tools.addEventListener(
        'observe',
        /** event 同时报告渲染器，保留它以便核对实际送入 GPU 的夜灯权重 */ (event) => {
          const target = (event as CustomEvent<Scene | WebGLRenderer>).detail
          if ('isScene' in target) scenes.add(target)
          if (!('getContext' in target)) return
          window.roomRenderer = target
          if (failReadback) {
            const read = target.readRenderTargetPixelsAsync
            /** 只使第一次读回失败，后续绘制恢复真实接口 */
            target.readRenderTargetPixelsAsync = async () => {
              target.readRenderTargetPixelsAsync = read
              throw new Error('模拟大气预计算读回失败')
            }
          }
        },
      )
      Object.assign(window, { __THREE_DEVTOOLS__: tools, roomScenes: scenes })
    },
    fallback,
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
                  const ceiling = mesh.parent!.children.find(
                    /** 天花和地板复用同一三角网，重开和分室后每间仍有一对完成面 */
                    (other) => other !== mesh && (other as Mesh).geometry === mesh.geometry,
                  ) as Mesh | undefined
                  const finish = ceiling?.material as MeshStandardMaterial
                  if (!ceiling || ceiling.matrixWorld.determinant() >= 0 || finish.side !== 0 ||
                    finish.shadowSide !== 1 || finish.transparent || !finish.depthWrite ||
                    !ceiling.castShadow || ceiling.raycast !== mesh.raycast ||
                    Math.abs(ceiling.matrixWorld.elements[13] - mesh.matrixWorld.elements[13] - 4) > 1e-6)
                    throw new Error('四米层高的天花须只绘制下表面、写深度、投影且不抢拾取')
                  materials.add(material)
                  const position = mesh.geometry.getAttribute('position')
                  const uv = mesh.geometry.getAttribute('uv')
                  for (let i = 0; i < position.count; i++) {
                    if (uv.getX(i) !== position.getX(i) || uv.getY(i) !== position.getY(i))
                      throw new Error('木纹原点随房间尺寸移动')
                  }
                  mesh.geometry.computeBoundingBox()
                  const { min, max } = mesh.geometry.boundingBox!
                  /** 矩形推墙和分室后，四米层高的灯仍在各自净区中心，离地 3.6 米 */
                  const offset = mesh.geometry.getAttribute('roomLightOffset')
                  for (let i = 0; i < position.count; i++) {
                    if (Math.abs(position.getX(i) - offset.getX(i) * 3.6 - (min.x + max.x) / 2) > 1e-5 ||
                      Math.abs(position.getY(i) + offset.getY(i) * 3.6 - (min.y + max.y) / 2) > 1e-5)
                      throw new Error('自动灯未跟随房间净区')
                  }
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

/** page 在单室切换时间，fallback 区分基础照明和真实日照，核对日夜变化不占用撤销步骤 */
async function checkRoomNight(page: Page, fallback: boolean) {
  await observeScenes(page, fallback)
  await page.goto('/editor')
  /** name 为工具栏上的操作 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 105, y: 308 } })
  await plan.click({ position: { x: 390, y: 592 } })
  await page.keyboard.press('Escape')
  await checkFloors(page, 1)
  await expect(page.getByText('天空光照加载失败，已使用基础照明')).toHaveCount(fallback ? 1 : 0)
  /** 读取两个完成面的实际绘制参数，编译失败或着色器没有消费权重时断言不能通过 */
  const weight = () => page.evaluate(
    /** 仅检查房间完成面，跳过天空和预览 */
    () => {
      const renderer = window.roomRenderer
      const gl = renderer.getContext()
      const weights: number[] = []
      for (const scene of window.roomScenes) {
        for (const object of scene.getObjectsByProperty('type', 'Mesh')) {
          const mesh = object as Mesh
          if (mesh.geometry.type !== 'ShapeGeometry' || !mesh.geometry.hasAttribute('roomLightOffset')) continue
          const state = renderer.properties.get(mesh.material) as { currentProgram?: { program: WebGLProgram } }
          const program = state.currentProgram?.program
          if (!program) continue
          const location = gl.getUniformLocation(program, 'roomNightWeight')
          if (location) weights.push(gl.getUniform(program, location) as number)
        }
      }
      return weights.length === 2 && weights[0] === weights[1] ? weights[0] : undefined
    },
  )
  await expect.poll(weight).toBe(0)
  await page.getByRole('button', { name: /^天空，/ }).click()
  const arc = page.getByRole('slider', { name: '太阳轨迹' })
  await arc.press('End')
  await expect.poll(weight).toBe(1)
  for (let i = 0; i < 7; i++) await arc.press('PageDown')
  await expect(arc).toHaveAttribute('aria-valuetext', '16:59')
  /** 北京示例日 16:59 的实际太阳高度与日落后七分钟的回退曲线应可区分 */
  await expect.poll(weight).toBeCloseTo(fallback ? 0.138 : 0.275, 3)
  await arc.press('PageDown')
  await expect.poll(weight).toBe(0)
  await arc.press('Home')
  await expect.poll(weight).toBe(1)
  for (let i = 0; i < 7; i++) await arc.press('PageUp')
  await expect.poll(weight).toBeLessThan(1)
  await expect.poll(weight).toBeGreaterThan(0)
  await arc.press('PageUp')
  await expect.poll(weight).toBe(0)
  await button('关闭天空面板').click()
  await button('撤销').click()
  await expect(plan.locator('[data-plan-underlay-id]')).toHaveCount(0)
}

/** page 使用正常大气预计算 */
test('M5-3d-1 单室夜灯随太阳高度往返，不写历史', ({ page }) => checkRoomNight(page, false))

/** page 在大气预计算失败后继续调节时刻 */
test('M5-3d-1 基础照明按示例日出日落交接夜灯', ({ page }) => checkRoomNight(page, true))

/** page 重开四房样例后切到深夜，确认十六片内墙和室内 Block 实际绑定共用夜间权重 */
async function checkNightSurfaces(page: Page) {
  await page.getByRole('button', { name: /^天空，/ }).click()
  await page.getByRole('slider', { name: '太阳轨迹' }).press('End')
  await page.getByRole('button', { name: '关闭天空面板' }).click()
  await expect.poll(
    /** 等待真实绘制完成，排除只有几何数据而没有绑定材质的情况 */
    () => page.evaluate(
      /** 统计带光照的墙面顶点，每片内墙含两个三角形 */
      () => {
        const renderer = window.roomRenderer
        const gl = renderer.getContext()
        let walls = 0
        let blocks = 0
        for (const scene of window.roomScenes) {
          for (const object of scene.getObjectsByProperty('type', 'Mesh')) {
            const mesh = object as Mesh
            const offsets = mesh.geometry.getAttribute('roomLightOffset')
            if (!offsets || mesh.geometry.type === 'ShapeGeometry') continue
            const material = Array.isArray(mesh.material) ? mesh.material[1] : mesh.material
            const state = renderer.properties.get(material) as { currentProgram?: { program: WebGLProgram } }
            const program = state.currentProgram?.program
            if (!program) continue
            const location = gl.getUniformLocation(program, 'roomNightWeight')
            if (!location || gl.getUniform(program, location) !== 1) continue
            if (mesh.geometry.userData.blockFaceIds) blocks++
            else for (let i = 0; i < offsets.count; i++) walls += offsets.getW(i)
          }
        }
        return { walls, blocks }
      },
    ),
  ).toEqual({ walls: 16 * 6, blocks: 1 })
}

/** page 用真实折线围合 U 形，包围盒中心落在室外，分别从标签投影与地板顶点回推锚点 */
test('M5-4a 凹室双视口显示同一房间，标签和夜灯避开凹口', async ({ page }) => {
  await observeScenes(page)
  await page.goto('/editor')
  /** name 指定工具栏中的操作 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  if (!(await button('Polygon').isVisible())) await button('Build').click()
  await button('Polygon').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  for (const [x, y] of [
    [105, 308], [390, 308], [390, 592], [301, 592], [301, 397],
    [194, 397], [194, 592], [105, 592], [105, 308],
  ] as const) await plan.click({ position: { x, y } })
  await page.keyboard.press('Escape')
  const path = plan.locator('[data-plan-underlay-id] path')
  await expect(path).toBeVisible()
  const flat = page.getByLabel('2D 视图').locator('[data-room-label]')
  const scene = page.getByLabel('3D 视图').locator('[data-room-label]')
  await expect(flat).toBeVisible()
  await expect(scene).toHaveAttribute('data-room-label', (await flat.getAttribute('data-room-label'))!)
  await expect.poll(
    /** 将屏幕标签中心还原到 SVG 净区，灯位用实际地板顶点的归一化偏移独立计算 */
    () => flat.evaluate(/** label 为二维标签，区域与三维楼层均以米计 */ (label) => {
      const ring = document.querySelector<SVGPathElement>('[data-plan-underlay-id] path')!
      const box = ring.getBBox()
      if (ring.isPointInFill(new DOMPoint(box.x + box.width / 2, box.y + box.height / 2))) return false
      const rect = label.getBoundingClientRect()
      const center = new DOMPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        .matrixTransform(ring.getScreenCTM()!.inverse())
      if (!ring.isPointInFill(center)) return false
      for (const item of window.roomScenes) {
        for (const object of item.getObjectsByProperty('type', 'Mesh')) {
          const mesh = object as Mesh
          if (mesh.geometry.type !== 'ShapeGeometry' || !(mesh.material as MeshStandardMaterial).map) continue
          const position = mesh.geometry.getAttribute('position')
          const offset = mesh.geometry.getAttribute('roomLightOffset')
          const x = position.getX(0) - offset.getX(0) * 3.6
          const z = -position.getY(0) - offset.getY(0) * 3.6
          return ring.isPointInFill(new DOMPoint(x, z)) && Math.hypot(center.x - x, center.y - z) < 0.05
        }
      }
      return false
    }),
  ).toBe(true)
})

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
  await checkNightSurfaces(page)
})

/** page 在分屏画出中心位于原点的四米层高房间，在相机运动帧内检查标签，不等静止后补帧 */
test('M5-3b 三维平移、旋转和缩放时标签中心与当帧锚点对齐', async ({ page }) => {
  await observeScenes(page)
  await page.goto('/editor')
  /** name 为工具栏操作 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 105, y: 308 } })
  await plan.click({ position: { x: 390, y: 592 } })
  await page.keyboard.press('Escape')
  const scene = page.getByLabel('3D 视图')
  const label = scene.locator('[data-room-label]')
  await expect(label).toBeVisible()
  const samples = await label.evaluateHandle(
    /** element 是当前三维标签，使用主场景绘制时的相机独立计算屏幕位置 */
    (element) => {
      const renderer = window.roomRenderer
      const main = [...window.roomScenes].find(
        /** 只有楼层场景包含正式地板 */
        (item) => item.getObjectsByProperty('type', 'Mesh').some(
          /** object 为真实场景网格 */ (object) => (object as Mesh).geometry.type === 'ShapeGeometry',
        ),
      )!
      const initial = element.getBoundingClientRect()
      const frames = [{ x: initial.left + initial.width / 2, y: initial.top + initial.height / 2, error: 0 }]
      /** camera 取自本次前景绘制，锚点在默认层高的 65% 处 */
      main.onBeforeRender = (_renderer, _scene, camera) => {
        const canvas = renderer.domElement.getBoundingClientRect()
        const p = camera.position.clone().set(0, 2.6, 0).project(camera)
        const x = canvas.left + (1 + p.x) * canvas.width / 2
        const y = canvas.top + (1 - p.y) * canvas.height / 2
        const rect = element.getBoundingClientRect()
        frames.push({ x, y, error: Math.hypot(rect.left + rect.width / 2 - x, rect.top + rect.height / 2 - y) })
      }
      return frames
    },
  )
  const box = (await scene.locator('canvas').first().boundingBox())!
  const x = box.x + box.width * 0.7
  const y = box.y + box.height * 0.65
  /** minimum 为本次手势要求的最小屏幕位移，防止静止帧误通过 */
  async function checkMotion(minimum: number) {
    await expect.poll(
      /** 慢帧可能合并多个输入，等主场景实际移动后再读取全部误差 */
      () => samples.evaluate(/** list 首项为上一手势结束时的基准 */ (list) => {
        const first = list[0]!
        const last = list.at(-1)!
        return Math.hypot(last.x - first.x, last.y - first.y)
      }),
    ).toBeGreaterThan(minimum)
    const error = await samples.evaluate(/** 保留末帧供下一次手势对照 */ (list) => {
      const maximum = Math.max(...list.map(/** frame 对应主场景一次绘制 */ (frame) => frame.error))
      list.splice(0, list.length - 1)
      return maximum
    })
    expect(error).toBeLessThan(1)
  }
  for (const button of ['right', 'left'] as const) {
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.move(x - 90, y + 30, { steps: 16 })
    await page.mouse.up({ button })
    await checkMotion(button === 'right' ? 30 : 2)
  }
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 120)
  await checkMotion(2)
})

/** page 在分屏给八米方室改名，再正反向画同一条对角线。两次都由左下三角形保留原房间 */
test('M5-4d 等分落墙时切换视口、重开和反向绘制不改变继承者', async ({ page }) => {
  await page.goto('/editor')
  /** name 为绘制、布局或历史命令 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const floors = plan.locator('[data-plan-underlay-id]')
  const a = { x: 105, y: 308 }
  const b = { x: 390, y: 592 }
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  await plan.click({ position: a })
  await plan.click({ position: b })
  await page.keyboard.press('Escape')
  const id = await floors.getAttribute('data-plan-underlay-id')
  const kept = plan.locator(`[data-plan-underlay-id="${id}"] path`)
  const label = page.getByLabel('2D 视图').locator(`[data-room-label="${id}"]`)
  await label.click()
  const input = page.getByRole('combobox', { name: '房间名称' })
  await input.fill('书房')
  await input.press('Enter')
  await button('关闭构件属性').click()
  await expect(label).toHaveAccessibleName('Room 1 · 书房 · 60.8 m²')
  const download = page.waitForEvent('download')
  await button('导出 JSON').click()
  const buffer = await readFile(await (await download).path())
  for (const reverse of [false, true]) {
    if (reverse) {
      await page.getByLabel('3D 视图').getByRole('button', { name: '2D', exact: true }).click()
      page.once('dialog', /** 确认重新打开分割前的文件 */ (dialog) => dialog.accept())
      const chooser = page.waitForEvent('filechooser')
      await button('导入 JSON').click()
      await (await chooser).setFiles({ name: 'square.json', mimeType: 'application/json', buffer })
      await expect(button('撤销')).toBeDisabled()
      if (!(await plan.isVisible())) await button('Split').click()
      await expect(floors).toHaveCount(1)
    }
    if (!(await button('Wall').isVisible())) await button('Build').click()
    await button('Wall').click()
    await plan.click({ position: reverse ? b : a })
    await plan.click({ position: reverse ? a : b })
    await page.keyboard.press('Escape')
    await expect(floors).toHaveCount(2)
    await expect(label).toHaveAccessibleName('Room 1 · 书房 · 29.3 m²')
    await expect(page.getByLabel('3D 视图').getByRole('button', { name: 'Room 2 · 29.3 m²' })).toBeVisible()
    expect(await kept.evaluate(/** 检查旧 ID 对应的真实净区 */ (path: SVGPathElement) =>
      path.isPointInFill(new DOMPoint(-2, 2)) && !path.isPointInFill(new DOMPoint(2, -2)))).toBe(true)
    await button('撤销').click()
    await expect(label).toHaveAccessibleName('Room 1 · 书房 · 60.8 m²')
    await button('重做').click()
    await expect(label).toHaveAccessibleName('Room 1 · 书房 · 29.3 m²')
  }
})

/** page 从空场景围合两个同心矩形，逐三角形核对三维地板、天花和二维孔洞 */
test('M5-4c 内室单独铺地，外间扣除整圈外墙皮，撤销重做恢复孔洞', async ({ page }) => {
  await observeScenes(page)
  await page.goto('/editor')
  /** name 是工具栏或历史操作的可见名称 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const floors = plan.locator('[data-plan-underlay-id]')
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  await plan.click({ position: { x: 105, y: 308 } })
  await plan.click({ position: { x: 390, y: 592 } })
  await expect(floors).toHaveCount(1)
  const id = await floors.getAttribute('data-plan-underlay-id')
  const outer = plan.locator(`[data-plan-underlay-id="${id}"] path`)
  const before = await outer.getAttribute('d')
  await plan.click({ position: { x: 176, y: 379 } })
  await plan.click({ position: { x: 319, y: 521 } })
  await page.keyboard.press('Escape')
  await expect(floors).toHaveCount(2)
  await expect(outer).toHaveAttribute('d', /M.*Z.*M.*Z/)
  const flat = page.getByLabel('2D 视图').locator(`[data-room-label="${id}"]`)
  await expect(flat).toHaveAccessibleName('Room 1 · 43.2 m²')
  await expect.poll(
    /** 按楼层局部米制坐标读取实际三角网，验证孔中点仅被一个二维路径覆盖 */
    () => page.evaluate(/** 核对当前帧地板的三角形面积与天花几何引用 */ () => {
      const areas: number[] = []
      for (const scene of window.roomScenes) {
        for (const object of scene.getObjectsByProperty('type', 'Mesh')) {
          const mesh = object as Mesh
          const geometry = mesh.geometry
          if (geometry.type !== 'ShapeGeometry' || !(mesh.material as MeshStandardMaterial).map) continue
          if (!mesh.parent!.children.some(/** 天花应共享整份带孔网格 */ (item) =>
            item !== mesh && (item as Mesh).geometry === geometry)) continue
          const index = geometry.index!
          const points = geometry.getAttribute('position')
          let area = 0
          for (let i = 0; i < index.count; i += 3) {
            const a = index.getX(i)
            const b = index.getX(i + 1)
            const c = index.getX(i + 2)
            const x = points.getX(a)
            const y = points.getY(a)
            area += Math.abs((points.getX(b) - x) * (points.getY(c) - y) -
              (points.getX(c) - x) * (points.getY(b) - y)) / 2
          }
          areas.push(Number(area.toFixed(3)))
        }
      }
      const paths = document.querySelectorAll<SVGPathElement>('[data-plan-underlay-id] path')
      const center = Array.from(paths).filter(/** 同心矩形的中心是楼层原点 */ (path) =>
        path.isPointInFill(new DOMPoint(0, 0)))
      return { areas: areas.sort(), count: center.length }
    }),
  ).toEqual({ areas: [14.44, 43.2], count: 1 })
  await flat.click()
  await expect(page.getByText('48 m', { exact: true })).toBeVisible()
  await button('撤销').click()
  await expect(floors).toHaveCount(1)
  await expect(outer).toHaveAttribute('d', before!)
  await button('重做').click()
  await expect(floors).toHaveCount(2)
  await expect(outer).toHaveAttribute('d', /M.*Z.*M.*Z/)
})

/** page 在分屏中弯曲上边，预览只改标签读数，确认后两侧完成面和历史仍属于原房间 */
test('M5-4b 房间弧墙预览、取消、确认和拉直同步两侧净区', async ({ page }) => {
  await observeScenes(page)
  await page.goto('/editor')
  /** name 对应绘墙或历史命令 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 105, y: 308 } })
  await plan.click({ position: { x: 390, y: 592 } })
  await page.keyboard.press('Escape')
  const labels = page.locator('[data-room-label]')
  const floor = plan.locator('[data-plan-underlay-id]')
  const id = await floor.getAttribute('data-plan-underlay-id')
  const original = await floor.locator('path').getAttribute('d')
  await expect(labels).toHaveCount(2)
  await plan.click({ position: { x: 176, y: 308 } })
  const panel = page.getByLabel('3D 视图').locator('[data-inspector-node-id]')
  const input = panel.getByRole('textbox', { name: '弓高 (m)' })
  const field = panel.getByRole('button', { name: /^弓高/ })
  await field.click()
  await input.fill('1')
  await expect(labels.first()).not.toHaveAccessibleName('Room 1 · 60.8 m²')
  const bent = (await labels.first().getAttribute('aria-label'))!
  await expect(labels.last()).toHaveAccessibleName(bent)
  await expect(floor.locator('path')).toHaveAttribute('d', original!)
  await input.press('Escape')
  await expect(labels.first()).toHaveAccessibleName('Room 1 · 60.8 m²')
  await field.click()
  await input.fill('1')
  await input.press('Enter')
  await expect(floor.locator('path')).not.toHaveAttribute('d', original!)
  await expect(floor).toHaveAttribute('data-plan-underlay-id', id!)
  await expect(labels.last()).toHaveAccessibleName(bent)
  await expect.poll(
    /** 顶面和地板共用弧边三角网，不允许仅二维更新 */
    () => page.evaluate(/** 在正式场景里核对三维完成面 */ () => {
      for (const scene of window.roomScenes)
        for (const object of scene.getObjectsByProperty('type', 'Mesh')) {
          const mesh = object as Mesh
          if (mesh.geometry.type !== 'ShapeGeometry' || !(mesh.material as MeshStandardMaterial).map) continue
          return mesh.geometry.getAttribute('position').count > 4 &&
            mesh.parent!.children.some(/** 同一室的天花 */ (other) =>
              other !== mesh && (other as Mesh).geometry === mesh.geometry)
        }
      return false
    }),
  ).toBe(true)
  await field.click()
  await input.fill('0')
  await input.press('Enter')
  await expect(floor.locator('path')).toHaveAttribute('d', original!)
  await button('撤销').click()
  await expect(labels.first()).toHaveAccessibleName(bent)
  await button('重做').click()
  await expect(labels.last()).toHaveAccessibleName('Room 1 · 60.8 m²')
})

/** page 在分屏创建房间，验证手势草稿与正式改名始终按原 ID 同步 */
test('M5-3b 标签同步改名、推墙预览、取消与切层', async ({ page }) => {
  await page.goto('/editor')
  /** name 是工具或历史命令的可见名称 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 105, y: 308 } })
  await plan.click({ position: { x: 390, y: 592 } })
  await page.keyboard.press('Escape')
  const labels = page.locator('[data-room-label]')
  const flat = page.getByLabel('2D 视图').locator('[data-room-label]')
  const scene = page.getByLabel('3D 视图').locator('[data-room-label]')
  await expect(labels).toHaveCount(2)
  await expect(scene).toBeVisible()
  await expect(flat).toHaveAccessibleName('Room 1 · 60.8 m²')
  const id = await flat.getAttribute('data-room-label')
  await expect(scene).toHaveAttribute('data-room-label', id!)
  await scene.click()
  const input = page.getByRole('combobox', { name: '房间名称' })
  await input.click()
  const living = page.getByRole('option', { name: 'Living room', exact: true })
  await living.click()
  await expect(flat).toHaveAccessibleName('Room 1 · Living room · 60.8 m²')
  await input.fill('Living room 2')
  await input.press('Enter')
  await expect(scene).toHaveAccessibleName('Room 1 · Living room 2 · 60.8 m²')
  for (const label of [flat, scene]) {
    await expect(label).toHaveAttribute('data-tier', 'full')
    await expect(label).toHaveCSS('white-space', 'nowrap')
    await expect(label).toHaveCSS('flex-direction', 'row')
    await expect(label.getByText('Living room 2', { exact: true })).toBeVisible()
    await expect(label.getByText('60.8 m²', { exact: true })).toBeVisible()
  }
  await button('选择常用房间名称').click()
  await expect(living).toHaveAttribute('aria-selected', 'true')
  await input.fill('Kit')
  await expect(page.getByRole('option')).toHaveCount(2)
  await input.press('ArrowDown')
  await input.press('Enter')
  await expect(input).toHaveValue('Kitchen')
  await input.fill('不保存')
  await input.press('Escape')
  await expect(input).toHaveValue('Kitchen')
  await input.fill('')
  await input.press('Enter')
  await input.fill('起居室')
  await button('Split').click()
  await button('2D').click()
  await expect(input).toHaveValue('起居室')
  await button('Split').click()
  await expect(input).toHaveCount(1)
  await input.press('Enter')
  await expect(flat).toHaveAccessibleName('Room 1 · 起居室 · 60.8 m²')
  await expect(scene).toHaveAccessibleName('Room 1 · 起居室 · 60.8 m²')
  await button('撤销').click()
  await expect(flat).toHaveAccessibleName('Room 1 · 60.8 m²')
  await button('重做').click()
  await expect(input).toHaveValue('起居室')
  await button('关闭构件属性').click()
  await plan.click({ position: { x: 176, y: 308 } })
  const arrow = plan.locator('[data-move-face="A"]')
  const { x, y, width, height } = (await arrow.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + height / 2 + 24, { steps: 3 })
  await expect(flat).not.toHaveAccessibleName('Room 1 · 起居室 · 60.8 m²')
  await expect(scene).toHaveAccessibleName((await flat.getAttribute('aria-label'))!)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(scene).toHaveAccessibleName('Room 1 · 起居室 · 60.8 m²')
  await expect(flat).toHaveAccessibleName('Room 1 · 起居室 · 60.8 m²')
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^2 层/ }).click()
  await expect(labels).toHaveCount(0)
  await page.getByRole('button', { name: /^楼层/ }).click()
  await page.getByRole('button', { name: /^1 层/ }).click()
  await expect(scene).toHaveAttribute('data-room-label', id!)
  const canvas = page.getByLabel('3D 视图').locator('canvas').first()
  const bounds = (await canvas.boundingBox())!
  const cx = bounds.x + bounds.width / 2 - 85
  const cy = bounds.y + bounds.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx, cy - 120, { steps: 10 })
  await page.mouse.up()
  await expect(scene).toBeVisible()
  await expect(scene).toHaveAttribute('data-tier', 'full')
  await expect(flat).toBeVisible()
})

/** page 在窄房间内验证按钮缩成色点后不会越过墙体或拦截手柄 */
test('M5-3b 窄房间的色点让出推墙手柄', async ({ page }) => {
  await page.goto('/editor')
  await page.getByRole('button', { name: 'Split' }).click()
  const rectangle = page.getByRole('button', { name: 'Rectangle', exact: true })
  if (!(await rectangle.isVisible()))
    await page.getByRole('button', { name: 'Build', exact: true }).click()
  await rectangle.click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 212, y: 380 } })
  await plan.click({ position: { x: 247, y: 521 } })
  await page.keyboard.press('Escape')
  const label = plan.locator('[data-room-label]')
  await expect(label).toHaveAttribute('data-tier', 'dot')
  await label.hover()
  await expect(label).toHaveAttribute('data-tier', 'dot')
  await expect(label).toHaveText('')
  await expect(page.getByRole('tooltip')).toHaveText((await label.getAttribute('aria-label'))!)
  await plan.click({ position: { x: 212, y: 405 } })
  const arrows = plan.locator('[data-move-face]')
  await expect(arrows).toHaveCount(2)
  for (const arrow of await arrows.all()) await arrow.click({ trial: true, timeout: 3500 })
})

/** page 载入名称含空格的旧档，验证 Esc 不产生改名历史，窄屏按钮仍可点击 */
test('M5-3b 取消标题编辑保留原文和历史，窄屏可关闭面板', async ({ page }) => {
  await page.goto('/editor')
  /** name 是宿主工具栏的准确按钮文本 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  await button('Rectangle').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  await plan.click({ position: { x: 105, y: 308 } })
  await plan.click({ position: { x: 390, y: 592 } })
  await page.keyboard.press('Escape')
  const id = (await plan.locator('[data-room-label]').getAttribute('data-room-label'))!
  const download = page.waitForEvent('download')
  await button('导出 JSON').click()
  const doc = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  doc.nodes[id].name = '  Kitchen  '
  page.once('dialog', /** dialog 确认导入旧档 */ (dialog) => dialog.accept())
  const chooser = page.waitForEvent('filechooser')
  await button('导入 JSON').click()
  await (await chooser).setFiles({
    name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)),
  })
  await expect(button('撤销')).toBeDisabled()
  if (!(await plan.isVisible())) await button('Split').click()
  await plan.locator('[data-room-label]').click()
  const input = page.getByRole('combobox', { name: '房间名称' })
  await input.fill('临时值')
  await input.press('Escape')
  await expect(button('撤销')).toBeDisabled({ timeout: 2000 })
  await expect(input).toHaveValue('  Kitchen  ')
  await page.setViewportSize({ width: 640, height: 800 })
  await button('折叠构件属性').click({ timeout: 3500 })
  await button('关闭构件属性').click({ timeout: 3500 })
})

/** page 在上下层重合的净区俯视取点，确认天花不拦截上层摆放 */
test('M5-3c 上下层天花不拦截二层俯视摆放', async ({ page }) => {
  await page.goto('/editor')
  /** name 为当前工具或命令 */
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Split').click()
  const plan = page.getByRole('group', { name: '场地平面图' })
  const scene = page.getByLabel('3D 视图')
  if (!(await button('Rectangle').isVisible())) await button('Build').click()
  for (const floor of [1, 2]) {
    if (floor === 2) {
      await page.getByRole('button', { name: /^楼层/ }).click()
      await page.getByRole('button', { name: /^2 层/ }).click()
    }
    await button('Rectangle').click()
    await plan.click({ position: { x: 105, y: 308 } })
    await plan.click({ position: { x: 390, y: 592 } })
    await page.keyboard.press('Escape')
    await expect(plan.locator('[data-plan-underlay-id]')).toHaveCount(1)
  }
  const canvas = scene.locator('canvas').first()
  await expect(canvas).toBeVisible()
  await button('放置 Box').click()
  await canvas.click()
  await page.keyboard.press('Escape')
  await expect(plan.locator('[data-plan-node-id^="box_"]')).toHaveCount(1)
  await button('撤销').click()
  await expect(plan.locator('[data-plan-node-id^="box_"]')).toHaveCount(0)
  await expect(plan.locator('[data-plan-underlay-id]')).toHaveCount(1)
})
