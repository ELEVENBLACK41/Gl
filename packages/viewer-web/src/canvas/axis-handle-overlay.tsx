/** 将调节圆盘贴在三维局部 Z 轴两侧，仅把透明命中区投影到画布 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { useThree } from '@react-three/fiber'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import { type Camera, DoubleSide, type Group, Matrix4, Raycaster, Vector2, Vector3 } from 'three'
import { createAxisDrag } from './axis-drag'
import type { DragPointer } from './drag-projection'
import { ViewportOverlay } from './viewport-overlay'

/** 可见圆盘不抢走本体射线，命中与捕获由独立的透明区域处理 */
function skipPick() {}

/** source 标识选中物和快照范围，offset 为有符号面偏移，active 表示抓取中，colors 提供圆盘与细环颜色，children 接收位移测量器工厂 */
export function AxisHandleOverlay({
  source,
  offset,
  active,
  colors,
  children,
}: {
  source: { getSnapshot: () => { node: { id: string } } }
  offset: number
  active: boolean
  colors: { dot: string; ring: string }
  children: (begin: (start: DragPointer) => (pointer: DragPointer) => number | null) => ReactNode
}) {
  const root = useRef<Group>(null)
  const disc = useRef<Group>(null)
  const hit = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const get = useThree(/** state 只提供画布当前相机与尺寸 */ (state) => state.get)
  const [origin] = useState(/** 复用手柄投影向量 */ () => new Vector3())
  const faceZ = offset + Math.sign(offset) * 0.006
  const blocked = useMemo(
    /** 只在空闲时按相机变化复核其他构件，拖动不扫描场景，抓取后保持命中 */
    () => {
      const owner = source.getSnapshot().node.id
      const ray = new Raycaster()
      const screen = new Vector2()
      const previous = new Matrix4()
      const view = new Matrix4()
      let hidden = false
      /** camera 为当前相机，point 为实际侧面锚点，忽略宿主自身的两侧 */
      return (camera: Camera, point: Vector3) => {
        view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        if (view.equals(previous)) return hidden
        previous.copy(view)
        origin.copy(point).project(camera)
        ray.setFromCamera(screen.set(origin.x, origin.y), camera)
        ray.far = ray.ray.origin.distanceTo(point)
        hidden = false
        get().scene.traverseVisible(
          /** object 复用正式构件以节点 ID 命名的网格，不拾取辅助线与手柄 */
          (object) => {
            if (hidden || object.type !== 'Mesh' || !object.name || object.name === owner) return
            object.updateWorldMatrix(true, false)
            hidden = ray.intersectObject(object, false).length > 0
          },
        )
        return hidden
      }
    },
    [source, get, origin],
  )

  /** camera 投影到 target，薄墙时仅将两块透明命中区分置在中线两侧 */
  function project(camera: Camera, target: Vector3) {
    const group = root.current
    if (!group || !disc.current) return false
    const { size, viewport } = get()
    const { width, height } = size
    group.updateWorldMatrix(true, false)
    target.set(0, 0, faceZ).applyMatrix4(group.matrixWorld)
    disc.current.visible = active || !blocked(camera, target)
    if (!disc.current.visible) return false
    /* 真实圆盘固定在面上，远景只补足最小可见尺寸 */
    const pixel = viewport.getCurrentViewport(get().camera, target, size).width / width
    const radius = Math.max(0.075, 4.5 * pixel)
    disc.current.scale.setScalar(radius * (active || hovered ? 1.18 : 1))
    origin.setFromMatrixPosition(group.matrixWorld).project(camera)
    target.project(camera)
    const dx = target.x - origin.x
    const dy = target.y - origin.y
    const pixels = Math.hypot(dx * width, dy * height) / 2
    if (!pixels) return false
    /* 两侧透明区域沿投影法向各占一个半平面，近景放大时也不会互抢 */
    const hitRadius = Math.max(10, (radius * 1.18) / pixel)
    if (hit.current) {
      const angle = Math.atan2(-dy * height, dx * width)
      hit.current.style.transform = `translate(-50%,-50%) rotate(${angle}rad) scale(${hitRadius / 10})`
    }
    if (pixels < hitRadius) {
      target.x = origin.x + (dx * hitRadius) / pixels
      target.y = origin.y + (dy * hitRadius) / pixels
    }
    return true
  }

  /** start 使用实际按下像素，同一轴上两侧共用原点，屏幕避让不会引入初始跳变 */
  function begin(start: DragPointer) {
    const { camera, gl } = get()
    const world = root.current!.matrixWorld
    const drag = createAxisDrag('z', world, camera, gl.domElement.getBoundingClientRect(), start)
    /** pointer 为当前画布内外的客户端坐标 */
    return (pointer: DragPointer) => drag.measure(pointer)?.distance ?? null
  }

  return (
    <group ref={root}>
      {/* 方向继承墙面局部坐标，背侧手柄也可看见，斜视时自然投影为椭圆 */}
      <group ref={disc} position={[0, 0, faceZ]} scale={0.075}>
        <mesh raycast={skipPick} renderOrder={1002}>
          <ringGeometry args={[1, 1.18, 48]} />
          <meshBasicMaterial
            color={colors.ring}
            side={DoubleSide}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh raycast={skipPick} renderOrder={1003}>
          <circleGeometry args={[1, 48]} />
          <meshBasicMaterial
            color={hovered && !active ? colors.ring : colors.dot}
            side={DoubleSide}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
      {/* 透明区域仅处理输入，不能让屏幕标记遮住真实圆盘 */}
      <ViewportOverlay project={project} interactive>
        <div className="relative size-0">
          <div
            ref={hit}
            className="absolute left-0 top-0 flex rounded-full"
            onPointerEnter={/** 悬停放大当前侧 */ () => setHovered(true)}
            onPointerLeave={/** 离开后恢复圆盘半径 */ () => setHovered(false)}
          >
            {children(begin)}
          </div>
        </div>
      </ViewportOverlay>
    </group>
  )
}
