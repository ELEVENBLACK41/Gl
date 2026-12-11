/* 最后修改时间：2026-12-11；Edit By 性感蟑螂-Sliye */
/** 分发三维视口的指针事件，将悬停和短点击投影到工具参考面 */

import {
  events as createPointerEvents,
  type EventManager,
  type RootStore,
} from '@react-three/fiber'
import { type Object3D, Raycaster, Vector2, Vector4 } from 'three'
import { createPlanPointerProjection } from './plan-pointer-projection'
import {
  type PlanPoint,
  type PlanReference,
  type PlanScreenDistance,
  planToWorld,
  worldToPlan,
} from './plan-reference'

interface PlanPointerHandlers {
  /* 绘制时跟随取景重算落点，导航手势不取点 */
  drawing?: boolean
  onMove: (point: PlanPoint | null, screenDistance?: PlanScreenDistance) => void
  onClick?: (point: PlanPoint | null, screenDistance?: PlanScreenDistance) => void
}

export interface ScenePointerOptions {
  reference: PlanReference
  planPointer?: PlanPointerHandlers
  onPointerMissed?: (event: MouseEvent) => void
}

/* 为 store 适配命中和投影，readOptions 提供参考面，acceptClick 提供视口手势的判定结果 */
export function createScenePointerEvents(
  store: RootStore,
  readOptions: () => ScenePointerOptions,
  acceptClick: (event: MouseEvent) => boolean,
) {
  const manager = createPointerEvents(store)
  const handlers = manager.handlers!
  const projectToPlan = createPlanPointerProjection()
  let hoverPointer: MouseEvent | null = null
  let viewChangedSincePress = false
  let hasHit = false

  /* 用 event 的位置读取当前画布范围与相机，捕获期间移出视口时返回空值 */
  function pointerFrame({ clientX, clientY }: MouseEvent) {
    const { gl, camera } = store.getState()
    const bounds = gl.domElement.getBoundingClientRect()
    if (
      clientX < bounds.left ||
      clientX >= bounds.right ||
      clientY < bounds.top ||
      clientY >= bounds.bottom
    ) {
      return null
    }
    return { bounds, camera }
  }

  const surfaceRay = new Raycaster()
  const screen = new Vector2()
  const base = new Vector4()
  const top = new Vector4()
  const outside = { pixels: Infinity, depth: Infinity }

  /* 将 reference 上的候选投影到 frame，计算到本次 event 的 CSS 像素距离 */
  function distanceFrom(
    event: MouseEvent,
    frame: NonNullable<ReturnType<typeof pointerFrame>>,
    reference: PlanReference,
  ) {
    const { bounds, camera } = frame
    /* candidate 为楼层端点，height 指定可命中的竖边高度，零高度用于草稿首点 */
    function measure(candidate: PlanPoint, height = 0) {
      base.set(...planToWorld(reference, candidate), 1)
      top.copy(base)
      top.y += height
      base.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix)
      top.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix)

      /* 在透视除法前按六个视锥面裁剪，只计算画面中实际可见的线段 */
      let from = 0
      let to = 1
      for (let axis = 0; axis < 3; axis++) {
        for (const sign of [-1, 1]) {
          const a = base.w + sign * base.getComponent(axis)
          const b = top.w + sign * top.getComponent(axis)
          if (a < 0 && b < 0) return outside
          if (a < 0) from = Math.max(from, a / (a - b))
          if (b < 0) to = Math.min(to, a / (a - b))
        }
      }
      if (from > to) return outside
      top.sub(base)
      const w0 = base.w + from * top.w
      const w1 = base.w + to * top.w
      const x0 = bounds.left + ((1 + (base.x + from * top.x) / w0) * bounds.width) / 2
      const y0 = bounds.top + ((1 - (base.y + from * top.y) / w0) * bounds.height) / 2
      const dx = bounds.left + ((1 + (base.x + to * top.x) / w1) * bounds.width) / 2 - x0
      const dy = bounds.top + ((1 - (base.y + to * top.y) / w1) * bounds.height) / 2 - y0
      const px = event.clientX - x0
      const py = event.clientY - y0
      const lengthSq = dx * dx + dy * dy
      const t = lengthSq ? Math.min(1, Math.max(0, (px * dx + py * dy) / lengthSq)) : 0
      const z0 = (base.z + from * top.z) / w0
      const z1 = (base.z + to * top.z) / w1
      return { pixels: Math.hypot(px - t * dx, py - t * dy), depth: z0 + t * (z1 - z0) }
    }
    /* accepts 提供活动层候选 ID，正式构件网格的 name 对应文档 ID，使用最近的真实表面交点 */
    measure.pickSurface = (accepts: (nodeId: string) => boolean) => {
      const meshes: Object3D[] = []
      store.getState().scene.traverseVisible(
        /* object 仅收集当前工具认可的具名构件网格 */
        (object) => {
          if (object.type === 'Mesh' && accepts(object.name)) meshes.push(object)
        },
      )
      screen.set(
        (2 * (event.clientX - bounds.left)) / bounds.width - 1,
        1 - (2 * (event.clientY - bounds.top)) / bounds.height,
      )
      surfaceRay.setFromCamera(screen, camera)
      const hit = surfaceRay.intersectObjects(meshes, false).find(
        /* 射线可能穿过相机近裁面之前的墙，沿命中顺序选择视锥内的墙面 */
        ({ point }) => {
          base
            .set(point.x, point.y, point.z, 1)
            .applyMatrix4(camera.matrixWorldInverse)
            .applyMatrix4(camera.projectionMatrix)
          return Math.abs(base.z) <= base.w
        },
      )
      return hit ? { nodeId: hit.object.name, point: worldToPlan(reference, hit.point) } : null
    }
    return measure
  }

  /* 将通过手势判定的 event 交给当前平面工具或 R3F 命中分发 */
  function click(event: Event) {
    if (!(event instanceof MouseEvent) || !acceptClick(event)) return
    const frame = pointerFrame(event)
    if (!frame) return

    const { planPointer, reference, onPointerMissed } = readOptions()
    if (planPointer) {
      if (!planPointer.onClick || (planPointer.drawing && viewChangedSincePress)) return
      /* 后续相机变化沿用本次点击位置，避免回到上次移动的落点 */
      if (planPointer.drawing) hoverPointer = event
      const point = projectToPlan(event, frame.bounds, frame.camera, reference)
      if (point || planPointer.drawing)
        planPointer.onClick(
          point,
          planPointer.drawing ? distanceFrom(event, frame, reference) : undefined,
        )
      return
    }

    hasHit = false
    handlers.onClick(event)
    if (!hasHit) onPointerMissed?.(event)
  }

  /* 保留 R3F 悬停，并将主指针 event 的平面落点交给预览 */
  function move(event: Event) {
    handlers.onPointerMove(event)
    const { planPointer, reference } = readOptions()
    if (!planPointer || !(event instanceof PointerEvent) || !event.isPrimary) return
    hoverPointer = planPointer.drawing ? event : null
    const frame = pointerFrame(event)
    planPointer.onMove(
      frame && projectToPlan(event, frame.bounds, frame.camera, reference),
      frame && planPointer.drawing ? distanceFrom(event, frame, reference) : undefined,
    )
  }

  const events: EventManager<HTMLElement> = {
    ...manager,
    /* 复用同一次 R3F 查询的 hits 判断点击是否落在可交互对象上 */
    filter(hits) {
      hasHit = hits.length > 0
      return hits
    },
    handlers: {
      ...handlers,
      /* 从主指针按下的 event 开始区分本次取点与相机导航 */
      onPointerDown(event) {
        if (event instanceof PointerEvent && event.isPrimary) viewChangedSincePress = false
        handlers.onPointerDown(event)
      },
      onClick: click,
      onPointerMove: move,
    },
  }

  return {
    events,
    /* 工具或工作范围变化后释放旧指针 */
    forgetHover() {
      hoverPointer = null
    },
    /* 相机变化后重新投影仍在视口内的悬停位置 */
    refreshHover() {
      /* 轨道相机在短点击阈值内也能旋转，取景改变后只刷新绘制光标 */
      viewChangedSincePress = true
      const { planPointer, reference } = readOptions()
      if (!hoverPointer || !planPointer?.drawing) return
      const frame = pointerFrame(hoverPointer)
      frame?.camera.updateMatrixWorld()
      planPointer.onMove(
        frame && projectToPlan(hoverPointer, frame.bounds, frame.camera, reference),
        frame ? distanceFrom(hoverPointer, frame, reference) : undefined,
      )
    },
  }
}
