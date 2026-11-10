/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useLayoutEffect, useMemo, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Vector3 } from 'three'
import { type PlanPoint, type PlanReference, planToWorld } from './plan-reference'

interface PlanOverlayProps {
  point: PlanPoint
  reference: PlanReference
  interactive?: boolean
  children: ReactNode
}

/* 将 children 锚定到 reference 平面上的 point，interactive 指定浮层是否接收输入 */
export function PlanOverlay({
  point: [x, z],
  reference,
  interactive = false,
  children,
}: PlanOverlayProps) {
  const canvas = useThree(
    /* 只订阅浮层所属的画布 */
    (state) => state.gl.domElement,
  )
  const invalidate = useThree(
    /* 读取按需刷新视口的入口 */
    (state) => state.invalidate,
  )
  const overlay = useRef<{ element: HTMLDivElement; root: Root } | null>(null)
  const projected = useMemo(
    /* 复用保存屏幕投影结果的向量 */
    () => new Vector3(),
    [],
  )
  const position = useMemo(
    /* 把局部锚点转换到与三维轮廓相同的参考系 */
    () => planToWorld(reference, [x, z], 0.025),
    [reference, x, z],
  )

  useLayoutEffect(
    /* 将浮层挂在当前画布容器内，避免受其他视口的尺寸和状态影响 */
    () => {
      const parent = canvas.parentElement
      if (!parent) return
      const element = document.createElement('div')
      element.style.cssText = 'position:absolute;top:0;left:0;display:none'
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
    [canvas],
  )

  useLayoutEffect(
    /* 更新浮层内容，并在按需渲染模式下刷新锚点位置 */
    () => {
      const current = overlay.current
      if (!current) return
      current.element.style.pointerEvents = interactive ? 'auto' : 'none'
      current.element.style.zIndex = interactive ? '2' : '1'
      current.root.render(children)
      invalidate()
    },
    [canvas, children, interactive, invalidate, position],
  )

  useFrame(
    /* 根据当前 camera 和画布 size 将 XZ 锚点投影到浮层位置 */
    ({ camera, size }) => {
      const element = overlay.current?.element
      if (!element) return
      camera.updateMatrixWorld()
      projected.set(...position).project(camera)
      const visible = projected.z >= -1 && projected.z <= 1
      const screenX = ((projected.x + 1) * size.width) / 2
      const screenY = ((1 - projected.y) * size.height) / 2
      element.style.display = visible ? '' : 'none'
      element.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%)`
    },
  )

  return null
}
