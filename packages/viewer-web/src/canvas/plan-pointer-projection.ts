/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

import { type Camera, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { type PlanPoint, type PlanReference, worldToPlan } from './plan-reference'

/* 为调用方创建可在连续指针事件中复用的投影计算 */
export function createPlanPointerProjection() {
  const raycaster = new Raycaster()
  const plane = new Plane(new Vector3(0, 1, 0))
  const screenPoint = new Vector2()
  const intersection = new Vector3()

  /*
   * 用 bounds 将 pointer 的屏幕坐标转换为 camera 的射线
   * reference 提供水平面的标高与局部 XZ 参考系，无交点时返回 null
   */
  return function projectPointerToPlan(
    pointer: Pick<PointerEvent, 'clientX' | 'clientY'>,
    bounds: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
    camera: Camera,
    reference: PlanReference,
  ): PlanPoint | null {
    const { left, top, width, height } = bounds
    if (!width || !height) return null

    screenPoint.set(
      ((pointer.clientX - left) / width) * 2 - 1,
      1 - ((pointer.clientY - top) / height) * 2,
    )
    raycaster.setFromCamera(screenPoint, camera)
    plane.constant = -reference.origin[1]
    const hit = raycaster.ray.intersectPlane(plane, intersection)
    return hit && worldToPlan(reference, hit)
  }
}
