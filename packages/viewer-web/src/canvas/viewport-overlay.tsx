/** 按相机投影挂载三维视口的可交互浮层和辅助标注 */
/* 最后修改时间：2026-12-25；Edit By 性感蟑螂-Sliye */

import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Box3, type Camera, type Object3D, OrthographicCamera, Vector3 } from 'three'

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

/* project 写入标准坐标，objectMenu 使用世界锚点统一投影与缩放，interactive 控制输入 */
export function ViewportOverlay({
  project,
  objectMenu = false,
  interactive,
  children,
}: {
  project: (camera: Camera, target: Vector3) => boolean
  objectMenu?: boolean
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
      element.style.pointerEvents = interactive ? 'auto' : 'none'
      element.style.zIndex = interactive ? '2' : '1'
      if (interactive) {
        for (const name of overlayEvents) element.addEventListener(name, stopViewportInput)
      }
      const root = createRoot(element)
      parent.appendChild(element)
      overlay.current = { element, root }

      /* 先移除元素，等待 R3F 的当前提交结束后再卸载 DOM 根 */
      return () => {
        overlay.current = null
        element.remove()
        queueMicrotask(
          /* 避免在另一个 React 渲染器提交期间同步卸载 */
          () => root.unmount(),
        )
      }
    },
    [canvas, interactive],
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
      const anchored = size.width > 0 && size.height > 0 && project(camera, projected)
      let scale = 1
      if (anchored && objectMenu) {
        /* 先按世界距离计算大小，再投影同一锚点，菜单和提示共用缩放上下限 */
        const ratio =
          camera instanceof OrthographicCamera
            ? camera.zoom / 20
            : 12 / camera.position.distanceTo(projected)
        scale = Math.min(1, Math.max(0.5, ratio))
        projected.project(camera)
      }
      const visible =
        anchored &&
        Math.abs(projected.z) <= 1 &&
        (objectMenu || !interactive || (Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1))
      element.style.display = visible ? '' : 'none'
      if (!visible) return
      const screenX = ((projected.x + 1) * size.width) / 2
      const screenY = ((1 - projected.y) * size.height) / 2
      element.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%) scale(${scale})`
    },
  )

  return null
}

/** objectRef 是选中对象或整组轮廓，单选传 nodeId 排除手柄，clearance 为手柄伸出距离 */
export function ObjectOverlay({
  objectRef,
  nodeId,
  clearance = 0,
  interactive,
  children,
}: {
  nodeId?: string
  clearance?: number
  objectRef: RefObject<Object3D | null>
  interactive: boolean
  children: ReactNode
}) {
  const [bounds] = useState(
    /* 相机更新时复用构件包围盒 */
    () => new Box3(),
  )

  /** target 保存顶部中心上方的世界锚点，单选、多选和网格编辑共用同一投影规则 */
  function project(_camera: Camera, target: Vector3) {
    const object = objectRef.current
    if (!object) return false
    const body = nodeId ? (object.getObjectByName(nodeId) ?? object) : object
    body.updateWorldMatrix(true, false)
    bounds.setFromObject(body)
    if (bounds.isEmpty()) return false
    const { min, max } = bounds
    const extent = Math.max(max.x - min.x, max.y - min.y, max.z - min.z)
    /* Pascal 的标准手柄伸出 0.84 m，较短的 GL 手柄也为菜单和提示保留相同净空 */
    const lift = Math.max(Math.min(1.4, extent * 0.25), Math.max(0.84, clearance) + 0.31)
    const x = (min.x + max.x) / 2
    const z = (min.z + max.z) / 2
    target.set(x, max.y + lift, z)
    return true
  }

  return (
    /* 视口浮层接收对象投影并统一管理 DOM 挂载 */
    <ViewportOverlay project={project} interactive={interactive} objectMenu>
      {children}
    </ViewportOverlay>
  )
}
