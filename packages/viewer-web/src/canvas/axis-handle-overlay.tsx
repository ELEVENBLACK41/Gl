/** 在局部 Z 轴两侧绘制贴面圆盘和立体箭头，分别投影命中区并检查遮挡 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */

import { useThree } from '@react-three/fiber'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import {
  type Camera,
  Color,
  DoubleSide,
  type Group,
  Matrix4,
  Raycaster,
  Shape,
  Vector2,
  Vector3,
} from 'three'
import { createAxisDrag } from './axis-drag'
import type { DragPointer } from './drag-projection'
import { ViewportOverlay } from './viewport-overlay'

/** 可见圆盘不抢走本体射线，命中与捕获由独立的透明区域处理 */
function skipPick() {}

/* 箭头沿局部 Y 指向尖端，挤出后将轮廓转到水平面，尺寸单位为米 */
const arrowShape = new Shape()
arrowShape.moveTo(-0.052, -0.18)
arrowShape.lineTo(0.052, -0.18)
arrowShape.lineTo(0.052, -0.015)
arrowShape.lineTo(0.15, -0.015)
arrowShape.lineTo(0, 0.18)
arrowShape.lineTo(-0.15, -0.015)
arrowShape.lineTo(-0.052, -0.015)
arrowShape.closePath()
const extrusion = { depth: 0.06, bevelEnabled: false }

/** source 标识选中物，offset 确定局部位置和朝向，peer 提供另一组手柄的相对高度和偏移，active 表示抓取中，colors 提供主题色，arrow 区分立体箭头和圆盘，children 接收轴向测量器 */
export function AxisHandleOverlay({
  source,
  offset,
  peer,
  active,
  colors,
  arrow = false,
  children,
}: {
  source: { getSnapshot: () => { node: { id: string } } }
  offset: number
  peer: { y: number; offset: number }
  active: boolean
  colors: { dot: string; ring: string }
  arrow?: boolean
  children: (begin: (start: DragPointer) => (pointer: DragPointer) => number | null) => ReactNode
}) {
  const root = useRef<Group>(null)
  const disc = useRef<Group>(null)
  const hit = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const get = useThree(/** state 只提供画布当前相机与尺寸 */ (state) => state.get)
  const [origin] = useState(/** 复用手柄投影向量 */ () => new Vector3())
  const neighbor = useMemo(/** 复用另一组手柄的投影坐标 */ () => new Vector3(), [])
  const color = hovered && !active ? colors.ring : colors.dot
  const sideColor = useMemo(
    /** 侧面沿用当前主题色，降低明度表现挤出深度 */
    () => new Color(color).multiplyScalar(0.68),
    [color],
  )
  const blocked = useMemo(
    /** 只在空闲时按相机变化复核其他构件，拖动不扫描场景，抓取后保持命中 */
    () => {
      const owner = source.getSnapshot().node.id
      const ray = new Raycaster()
      const screen = new Vector2()
      const previous = new Matrix4()
      const lastPoint = new Vector3()
      const view = new Matrix4()
      let hidden = false
      /** camera 为当前相机，point 为实际侧面锚点，忽略宿主自身的两侧 */
      return (camera: Camera, point: Vector3) => {
        view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        if (view.equals(previous) && lastPoint.equals(point)) return hidden
        lastPoint.copy(point)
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
    target.set(0, 0, offset).applyMatrix4(group.matrixWorld)
    disc.current.visible = active || !blocked(camera, target)
    if (!disc.current.visible) return false
    /* 可见几何按米随相机缩放，透明命中区按可用空间放大 */
    const pixel = viewport.getCurrentViewport(get().camera, target, size).width / width
    const radius = arrow ? 0.18 : 0.075
    disc.current.scale.setScalar((arrow ? 1 : radius) * (active || hovered ? 1.18 : 1))
    origin.setFromMatrixPosition(group.matrixWorld).project(camera)
    target.project(camera)
    const dx = target.x - origin.x
    const dy = target.y - origin.y
    const pixels = Math.hypot(dx * width, dy * height) / 2
    if (!pixels) {
      disc.current.visible = false
      return false
    }
    /* 投影过密时优先保留调厚圆点，拖动期间锁定当前手柄 */
    let hitRadius = Math.max(10, (radius * 1.18) / pixel)
    for (let sign = -1; !active && sign <= 1; sign += 2) {
      neighbor
        .set(0, peer.y, sign * peer.offset)
        .applyMatrix4(group.matrixWorld)
        .project(camera)
      const separation =
        Math.hypot((neighbor.x - target.x) * width, (neighbor.y - target.y) * height) / 2
      if (separation < 8) {
        if (!arrow) continue
        disc.current.visible = false
        return false
      }
      /* 命中半径连同向外避让的距离最多占两组中心间距的一半 */
      const limit = separation / 2
      hitRadius = Math.min(hitRadius, limit, (limit + pixels) / 2)
    }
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
      <group ref={disc} position={[0, 0, offset]} scale={arrow ? 1 : 0.075}>
        {arrow ? (
          <mesh
            raycast={skipPick}
            renderOrder={1003}
            rotation={[(Math.sign(offset) * Math.PI) / 2, 0, 0]}
            position={[0, (Math.sign(offset) * extrusion.depth) / 2, 0]}
          >
            {/* 顶底面与侧面分别使用原色和同色系阴影 */}
            <extrudeGeometry args={[arrowShape, extrusion]} />
            <meshBasicMaterial
              attach="material-0"
              color={color}
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
            <meshBasicMaterial
              attach="material-1"
              color={sideColor}
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        ) : (
          <>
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
                color={color}
                side={DoubleSide}
                depthTest={false}
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          </>
        )}
      </group>
      {/* 透明区域仅处理输入，视觉由三维几何提供 */}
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
