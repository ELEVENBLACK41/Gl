/* 最后修改时间：2026-12-15；Edit By 性感蟑螂-Sliye */
/**
 * 此文件为 PlanOverlay 组件的实现，提供将 DOM 元素锚定到三维场地平面上的功能
 * 用于多处 场景中需要在三维视口上显示的 UI 元素，如构件尺寸标注、构件端点标记、构件间距辅助线等
 */
import { useThree } from '@react-three/fiber'
import { type ReactNode, useMemo } from 'react'
import { type Camera, Vector3 } from 'three'
import { createPlanPointerProjection } from './plan-pointer-projection'
import { type PlanPoint, type PlanReference, planToWorld } from './plan-reference'
import { ViewportOverlay } from './viewport-overlay'

interface PlanOverlayProps {
  point: PlanPoint
  reference: PlanReference
  lift?: number
  interactive?: boolean
  /* project 返回工作面点的屏幕像素坐标，size 为当前画布尺寸 */
  screenPosition?: (
    project: (point: PlanPoint, lift?: number) => PlanPoint,
    size: { width: number; height: number },
  ) => PlanPoint
  children:
    | ReactNode
    | ((
        projectPointer: (pointer: Pick<PointerEvent, 'clientX' | 'clientY'>) => PlanPoint | null,
      ) => ReactNode)
}

/* 将 children 锚定到 reference 平面上的 point，lift 控制显示高度，interactive 控制输入，screenPosition 可调整屏幕位置 */
export function PlanOverlay({
  point: [x, z],
  reference,
  lift = 0.025,
  interactive = false,
  screenPosition,
  children,
}: PlanOverlayProps) {
  const getState = useThree(/* 按帧读取当前画布尺寸 */ (state) => state.get)
  const projectToPlane = useMemo(createPlanPointerProjection, [])
  /* pointer 是浮层捕获的屏幕坐标，沿用当前镜头和锚点实际标高 */
  function projectPointer(pointer: Pick<PointerEvent, 'clientX' | 'clientY'>) {
    const { gl, camera } = getState()
    return projectToPlane(pointer, gl.domElement.getBoundingClientRect(), camera, {
      ...reference,
      origin: [reference.origin[0], position[1], reference.origin[2]],
    })
  }
  const relative = useMemo(/* 复用辅助投影向量 */ () => new Vector3(), [])
  const position = useMemo(
    /* 把局部锚点转换到与三维轮廓相同的参考系 */
    () => planToWorld(reference, [x, z], lift),
    [reference, x, z, lift],
  )

  /* 根据 camera 将场地锚点投影到 target，交给通用视口浮层 */
  function project(camera: Camera, target: Vector3) {
    target.set(...position).project(camera)
    if (screenPosition) {
      const { width, height } = getState().size
      const [left, top] = screenPosition(
        /* point 与锚点共用 reference，抬高 lift 后超出视锥时回到工作面 */
        (point, lift = 0) => {
          relative.set(...planToWorld(reference, point, lift + 0.025)).project(camera)
          if (
            lift &&
            Math.max(Math.abs(relative.x), Math.abs(relative.y), Math.abs(relative.z)) > 1
          ) {
            relative.set(...planToWorld(reference, point, 0.025)).project(camera)
          }
          return [((relative.x + 1) * width) / 2, ((1 - relative.y) * height) / 2]
        },
        { width, height },
      )
      target.x = (2 * left) / width - 1
      target.y = 1 - (2 * top) / height
    }
    return true
  }

  return (
    /* 视口浮层统一处理 DOM 挂载和屏幕定位 */
    <ViewportOverlay project={project} interactive={interactive}>
      {typeof children === 'function' ? children(projectPointer) : children}
    </ViewportOverlay>
  )
}
