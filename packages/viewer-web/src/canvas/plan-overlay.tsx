/* 最后修改时间：2026-11-17；Edit By 性感蟑螂-Sliye */
/**
 * 此文件为 PlanOverlay 组件的实现，提供将 DOM 元素锚定到三维场地平面上的功能
 * 用于多处 场景中需要在三维视口上显示的 UI 元素，如构件尺寸标注、构件端点标记、构件间距辅助线等
 */
import { type ReactNode, useMemo } from 'react'
import type { Camera, Vector3 } from 'three'
import { type PlanPoint, type PlanReference, planToWorld } from './plan-reference'
import { ViewportOverlay } from './viewport-overlay'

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
  const position = useMemo(
    /* 把局部锚点转换到与三维轮廓相同的参考系 */
    () => planToWorld(reference, [x, z], 0.025),
    [reference, x, z],
  )

  /* 根据 camera 将场地锚点投影到 target，交给通用视口浮层 */
  function project(camera: Camera, target: Vector3) {
    target.set(...position).project(camera)
    return true
  }

  return (
    /* 视口浮层统一处理 DOM 挂载和屏幕定位 */
    <ViewportOverlay project={project} interactive={interactive}>
      {children}
    </ViewportOverlay>
  )
}
