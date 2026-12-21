/** 冻结单次拖动的相机和画布，统一轴与平面手柄的射线和精度判定 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { type Camera, Raycaster, Vector2, Vector3, Vector4 } from 'three'

export type DragPointer = Pick<PointerEvent, 'clientX' | 'clientY'>
export type DragBounds = Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>

/* 视线与轴或平面夹角不足 2° 时拒绝测量 */
export const minDragSin = Math.sin((2 * Math.PI) / 180)
/* 单个 CSS 像素引起超过 20 cm 的位移时，当前视角不适合精确编辑 */
export const maxMetersPerPixel = 0.2

/** camera 和 bounds 取自按下帧，origin 为世界空间手柄锚点或挤出面心 */
export function createDragProjection(camera: Camera, bounds: DragBounds, origin: Vector3) {
  const view = camera.clone()
  const { left, top, width, height } = bounds
  const raycaster = new Raycaster()
  const screen = new Vector2()
  const projected = new Vector3()

  /** 裁剪坐标 w 在透视下是观察深度，在正交下为 1。用画布 CSS 高度还原锚点处的米数 */
  const clip = new Vector4(origin.x, origin.y, origin.z, 1)
    .applyMatrix4(view.matrixWorldInverse)
    .applyMatrix4(view.projectionMatrix)
  const pixelSpan = (2 * clip.w) / (height * view.projectionMatrix.elements[5])
  /** 近景保留原精度，远景允许投影放大至正视的四倍。固定在起点，防止接近消失点时门槛跟着放宽 */
  const distanceLimit = Math.max(maxMetersPerPixel, 4 * pixelSpan)

  /* clientX、clientY 是客户端坐标，返回的射线由下一次调用复用 */
  function rayAt(clientX: number, clientY: number) {
    if (!width || !height) return null
    screen.set((2 * (clientX - left)) / width - 1, 1 - (2 * (clientY - top)) / height)
    raycaster.setFromCamera(screen, view)
    return raycaster.ray
  }

  /* point 是世界交点，只检查相机近远裁剪面，不限制画布横向范围 */
  function inDepth(point: Vector3) {
    return Math.abs(projected.copy(point).project(view).z) <= 1
  }

  return { rayAt, inDepth, distanceLimit }
}
