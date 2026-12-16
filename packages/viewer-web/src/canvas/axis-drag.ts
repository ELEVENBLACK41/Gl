/** 以按下时的局部坐标系和相机投影求单轴手柄的累计米制位移 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { type Camera, type Matrix4, Raycaster, Vector2, Vector3 } from 'three'

type Pointer = Pick<PointerEvent, 'clientX' | 'clientY'>
type Bounds = Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>

/* 视线与轴夹角小于 2° 时，指针噪声会被放大约 29 倍以上 */
const minSinSquared = Math.sin((2 * Math.PI) / 180) ** 2
/* 指针移动一个 CSS 像素就会产生超过 20 cm 的位移时，当前投影不适合精确编辑 */
const maxMetersPerPixel = 0.2

/*
 * axis 为局部正轴，world 是手柄锚点的世界矩阵，camera 与 bounds 固定按下时的投影
 * start 使用画布内外一致的客户端坐标，返回的参数以世界米计，测量结果回到局部坐标
 */
export function createAxisDrag(
  axis: 'x' | 'y' | 'z',
  world: Matrix4,
  camera: Camera,
  bounds: Bounds,
  start: Pointer,
) {
  const index = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
  const origin = new Vector3().setFromMatrixPosition(world)
  const direction = new Vector3().setFromMatrixColumn(world, index)
  const scale = direction.length()
  direction.normalize()
  const view = camera.clone()
  const { left, top, width, height } = bounds
  const raycaster = new Raycaster()
  const screen = new Vector2()
  const offset = new Vector3()
  const transverse = new Vector3()
  const projected = new Vector3()

  /* clientX、clientY 投射到当前轴，取两条直线最近点在轴上的参数 */
  function parameterAt(clientX: number, clientY: number) {
    screen.set((2 * (clientX - left)) / width - 1, 1 - (2 * (clientY - top)) / height)
    raycaster.setFromCamera(screen, view)
    const ray = raycaster.ray
    const cosine = direction.dot(ray.direction)
    const denominator = 1 - cosine * cosine
    if (denominator < minSinSquared) return null
    /* 先取射线垂直于轴的分量求前向深度，避免两个较大的投影相减误判零深度 */
    offset.subVectors(origin, ray.origin)
    transverse.copy(ray.direction).addScaledVector(direction, -cosine)
    const depth = transverse.dot(offset) / denominator
    if (!(depth > 0)) return null
    const t = cosine * depth - direction.dot(offset)
    projected.copy(origin).addScaledVector(direction, t).project(view)
    return Number.isFinite(t) && Math.abs(projected.z) <= 1 ? t : null
  }

  /* 指针偏离轴投影时也要检查真实求解结果，用四个相邻像素估计最大局部变化率 */
  function parameter({ clientX: x, clientY: y }: Pointer) {
    if (!width || !height || !scale) return null
    const t = parameterAt(x, y)
    if (t === null) return null
    const leftT = parameterAt(x - 1, y)
    const rightT = parameterAt(x + 1, y)
    const topT = parameterAt(x, y - 1)
    const bottomT = parameterAt(x, y + 1)
    if (leftT === null || rightT === null || topT === null || bottomT === null) return null
    const dx = Math.max(Math.abs(leftT - t), Math.abs(rightT - t))
    const dy = Math.max(Math.abs(topT - t), Math.abs(bottomT - t))
    return Math.hypot(dx, dy) <= maxMetersPerPixel ? t : null
  }

  const initialParameter = parameter(start)

  /* pointer 每次都与按下点比较，忽略中间帧，松手时也按最终位置重新求解 */
  function measure(pointer: Pointer) {
    if (initialParameter === null) return null
    const current = parameter(pointer)
    if (current === null) return null
    const distance = (current - initialParameter) / scale
    if (!Number.isFinite(distance)) return null
    const local: [number, number, number] = [0, 0, 0]
    local[index] = distance
    return { local, distance }
  }

  return { initialParameter, measure }
}
