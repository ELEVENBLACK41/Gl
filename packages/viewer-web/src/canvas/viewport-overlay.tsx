/** 按相机投影挂载三维视口的可交互浮层和辅助标注 */
/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */

import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Box3, type Camera, type Object3D, Vector3 } from 'three'

const overlayEvents = [
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'click',
  'dblclick',
  'contextmenu',
  'wheel',
]

/* 让浮层内的 event 留在 DOM 交互层，避免触发同一视口的相机或拾取 */
function stopViewportInput(event: Event) {
  event.stopPropagation()
}

/* project 将锚点写成视口标准坐标，interactive 允许 children 接收独立输入，above 将完整命中框放在锚点上方，clearance 预留辅助图形的世界高度 */
export function ViewportOverlay({
  project,
  above = false,
  clearance = 0,
  interactive,
  children,
}: {
  above?: boolean
  clearance?: number
  project: (camera: Camera, target: Vector3) => boolean
  interactive: boolean
  children: ReactNode
}) {
  const canvas = useThree(
    /* 只订阅浮层所属的画布 */
    (state) => state.gl.domElement,
  )
  const invalidate = useThree(
    /* 读取按需刷新视口的入口 */
    (state) => state.invalidate,
  )
  const overlay = useRef<{ element: HTMLDivElement; root: Root } | null>(null)
  const [projected] = useState(
    /* 复用保存屏幕投影结果的向量 */
    () => new Vector3(),
  )

  useLayoutEffect(
    /* 将浮层挂在当前画布容器内，避免受其他视口的尺寸和状态影响 */
    () => {
      const parent = canvas.parentElement
      if (!parent) return
      const element = document.createElement('div')
      element.style.cssText = 'position:absolute;top:0;left:0;display:none'
      if (above) element.style.top = 'var(--view-tools, 0px)'
      element.style.pointerEvents = interactive ? 'auto' : 'none'
      element.style.zIndex = interactive ? '2' : '1'
      if (interactive) {
        for (const name of overlayEvents) element.addEventListener(name, stopViewportInput)
      }
      const root = createRoot(element)
      parent.appendChild(element)
      overlay.current = { element, root }
      /* 独立 React 根的按钮可能晚于首帧挂载，尺寸变化后重新计算完整命中框 */
      const observer = above ? new ResizeObserver(() => invalidate()) : undefined
      observer?.observe(element)

      /* 先移除元素，等待 R3F 的当前提交结束后再卸载 DOM 根 */
      return () => {
        observer?.disconnect()
        overlay.current = null
        element.remove()
        queueMicrotask(
          /* 避免在另一个 React 渲染器提交期间同步卸载 */
          () => root.unmount(),
        )
      }
    },
    [canvas, interactive, above, invalidate],
  )

  useLayoutEffect(
    /* 更新浮层内容，并在按需渲染模式下刷新锚点位置 */
    () => {
      overlay.current?.root.render(children)
      invalidate()
    },
    [canvas, children, interactive, invalidate, project],
  )

  useFrame(
    /* 根据当前 camera 和画布 size 更新仅属于视口的 DOM 坐标 */
    ({ camera, size }) => {
      const element = overlay.current?.element
      if (!element) return
      camera.updateMatrixWorld()
      const visible =
        size.width > 0 &&
        size.height > 0 &&
        project(camera, projected) &&
        Math.abs(projected.z) <= 1 &&
        (above || !interactive || (Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1))
      element.style.display = visible ? '' : 'none'
      if (!visible) return
      const screenX = ((projected.x + 1) * size.width) / 2
      const screenY = ((1 - projected.y) * size.height) / 2
      if (above) {
        /* 一起移动容器和按钮，透明外框不能挡住构件拾取，越界时贴近视口内侧 */
        const minTop = element.offsetTop
        /* 由锚点的标准深度还原透视缩放，菜单留白跟随构件一起缩放 */
        const inverse = camera.projectionMatrixInverse.elements
        const inverseW = inverse[11] * projected.z + inverse[15]
        const gap = clearance * inverseW * camera.projectionMatrix.elements[5] * size.height / 2
        const desiredTop = screenY - element.offsetHeight - gap - 8
        /* 顶栏挤占手柄空间时，让菜单移到较宽一侧，保留轴尖与平面柄 */
        const side = screenX < size.width / 2 ? 1 : -1
        const shift = clearance && desiredTop < minTop
          ? side * (gap + element.offsetWidth / 2 + 8)
          : 0
        const left = Math.max(
          8,
          Math.min(size.width - element.offsetWidth - 8, screenX + shift - element.offsetWidth / 2),
        )
        const top = Math.max(
          8,
          Math.min(size.height - element.offsetHeight - 8, desiredTop),
        )
        /* 保留视口顶部的楼层与视图切换工具区 */
        element.style.transform = `translate3d(${left}px, ${Math.max(0, top - minTop)}px, 0)`
        return
      }
      element.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%)`
    },
  )

  return null
}

/* 将 children 锚定到 objectRef 的屏幕包围范围上沿，interactive 控制输入接收，clearance 为上方留白（米） */
export function ObjectOverlay({
  objectRef,
  clearance,
  interactive,
  children,
}: {
  clearance?: number
  objectRef: RefObject<Object3D | null>
  interactive: boolean
  children: ReactNode
}) {
  const [bounds] = useState(
    /* 在相机更新时复用同一世界包围盒 */
    () => new Box3(),
  )

  /* 用 camera 投影对象的包围范围，将屏幕上沿中心写入 target */
  function project(camera: Camera, target: Vector3) {
    const object = objectRef.current
    if (!object) return false
    object.updateWorldMatrix(true, false)
    bounds.setFromObject(object)
    if (bounds.isEmpty()) return false

    bounds.getCenter(target).project(camera)
    const depth = target.z
    if (Math.abs(depth) > 1) return false

    let left = Infinity
    let right = -Infinity
    let top = -Infinity
    const { min, max } = bounds
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) {
          target.set(x, y, z).project(camera)
          if (Math.abs(target.z) > 1) continue
          left = Math.min(left, target.x)
          right = Math.max(right, target.x)
          top = Math.max(top, target.y)
        }
      }
    }
    target.set((left + right) / 2, top, depth)
    return Number.isFinite(top)
  }

  return (
    /* 视口浮层接收对象投影并统一管理 DOM 挂载 */
    <ViewportOverlay project={project} interactive={interactive} above clearance={clearance}>
      {children}
    </ViewportOverlay>
  )
}
