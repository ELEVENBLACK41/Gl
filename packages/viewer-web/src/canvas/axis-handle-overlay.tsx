/** 在局部空间绘制侧面和端点手柄，分别投影命中区并检查遮挡 */
/* 最后修改时间：2026-12-24；Edit By 性感蟑螂-Sliye */

import { useThree } from '@react-three/fiber'
import { type ReactNode, useMemo, useRef, useState } from 'react'
import {
  type Camera,
  Color,
  DoubleSide,
  type Group,
  Matrix4,
  Quaternion,
  Raycaster,
  Shape,
  Vector2,
  Vector3,
} from 'three'
import { createAxisDrag } from './axis-drag'
import type { DragPointer } from './drag-projection'
import type { PlanPoint, PlanReference, PlanScreenDistance } from './plan-reference'
import { createPlaneDrag } from './plane-drag'
import { createSceneDistance } from './scene-pointer-events'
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

type HandleSource = { getSnapshot: () => { node: { id: string } } }

/** source 提供选中宿主，owners 只包含当前抓点共同所属的构件 */
function useHandleOcclusion(source: HandleSource, owners?: ReadonlySet<string>) {
  const get = useThree(/** state 提供当前场景 */ (state) => state.get)
  const [origin] = useState(/** 复用射线起点的投影 */ () => new Vector3())
  return useMemo(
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
            if (owners?.has(object.name)) return
            object.updateWorldMatrix(true, false)
            hidden = ray.intersectObject(object, false).length > 0
          },
        )
        return hidden
      }
    },
    [source, owners, get, origin],
  )
}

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
  source: HandleSource
  offset: number
  peer?: { y: number; offset: number }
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
  const blocked = useHandleOcclusion(source)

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
    for (let sign = -1; peer && !active && sign <= 1; sign += 2) {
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

/* 局部 XY 正六边形，给倒角留出外扩空间，使最终轮廓仍在单位圆内 */
const endpointShape = new Shape()
for (let i = 0; i < 6; i++) {
  const angle = (i * Math.PI) / 3
  const x = 0.86 * Math.cos(angle)
  const y = 0.86 * Math.sin(angle)
  if (i === 0) endpointShape.moveTo(x, y)
  else endpointShape.lineTo(x, y)
}
endpointShape.closePath()
const endpointExtrusion = { depth: 0.22, bevelSize: 0.11, bevelThickness: 0.1, bevelSegments: 1 }

/** camera 投影相机空间的 center，radius 是实体半径，width 和 height 是画布像素尺寸 */
export function getEndpointHitRadius(
  camera: Camera,
  center: Vector3,
  radius: number,
  width: number,
  height: number,
) {
  const m = camera.projectionMatrix.elements
  const sx = (m[0] * width) / 2
  const sy = (m[5] * height) / 2
  /* 正交时 w 恒为 1，透视时按观察深度缩放，并补入前侧倒角相对锚点的偏心量 */
  const w = m[11] * center.z + m[15]
  const depth =
    Math.abs(m[11]) * radius * (endpointExtrusion.depth / 2 + endpointExtrusion.bevelThickness)
  if (w <= depth) return 0
  const shift = (Math.hypot(sx * center.x, sy * center.y) * depth) / w
  return (radius * Math.max(sx, sy) + shift) / (w - depth)
}

/** reference 定位正式墙，source 和 owners 确定遮挡例外，point 和 peer 为楼层两端，color 为抓点颜色，active 保留捕获，children 使用按下时的平面测量器 */
export function EndpointHandleOverlay({
  source,
  owners,
  point,
  reference,
  peer,
  color,
  active,
  children,
}: {
  source: HandleSource
  owners?: ReadonlySet<string>
  point: PlanPoint
  reference: PlanReference
  peer: PlanPoint
  color: string
  active: boolean
  children: (
    begin: (start: DragPointer) => {
      measure: (pointer: DragPointer) => PlanPoint | null
      distance: (pointer: DragPointer) => PlanScreenDistance
    },
  ) => ReactNode
}) {
  const root = useRef<Group>(null)
  const get = useThree(/** state 提供相机与画布 */ (state) => state.get)
  const blocked = useHandleOcclusion(source, owners)

  const marker = useRef<Group>(null)
  const hit = useRef<HTMLDivElement>(null)
  const [opposite] = useState(/** 复用另一端的投影向量 */ () => new Vector3())
  const [cameraRotation] = useState(/** 复用相机世界朝向 */ () => new Quaternion())
  const rim = useMemo(
    /** 倒角沿用当前主题色 */ () => new Color(color).multiplyScalar(0.72),
    [color],
  )
  const [hovered, setHovered] = useState(false)
  const radius = active || hovered ? 0.23 : 0.15

  /** camera 将端点世界坐标投影到 target，其他构件遮挡时隐藏 */
  function project(camera: Camera, target: Vector3) {
    if (!root.current || !marker.current) return false
    root.current.getWorldPosition(target)
    marker.current.visible = active || !blocked(camera, target)
    if (!marker.current.visible) return false
    /* 只抵消可见抓点的父级旋转，根组保留楼层方向供拖动投影 */
    root.current.getWorldQuaternion(marker.current.quaternion)
    marker.current.quaternion.invert().multiply(camera.getWorldQuaternion(cameraRotation))
    const { width, height } = get().size
    target.applyMatrix4(camera.matrixWorldInverse)
    const hitRadius = Math.max(10, getEndpointHitRadius(camera, target, radius, width, height))
    target.applyMatrix4(camera.projectionMatrix)
    /* 近景覆盖整个六边形，静止时限制在两端投影的中线以内 */
    opposite
      .set(peer[0] - point[0], 0, peer[1] - point[1])
      .applyMatrix4(root.current.matrixWorld)
      .project(camera)
    const gap = Math.hypot((opposite.x - target.x) * width, (opposite.y - target.y) * height) / 2
    if (hit.current) {
      const scale = (active ? hitRadius : Math.min(hitRadius, gap / 2)) / 10
      hit.current.style.transform = `translate(-50%, -50%) scale(${scale})`
    }
    return true
  }

  /** start 冻结按下时的楼层方向、端点和抓取偏移 */
  function begin(start: DragPointer) {
    const { camera, gl } = get()
    const frame = { camera: camera.clone(), bounds: gl.domElement.getBoundingClientRect() }
    const distanceFrom = createSceneDistance(/** 只拾取当前楼层候选 */ () => get().scene)
    const drag = createPlaneDrag('xz', root.current!.matrixWorld, camera, frame.bounds, start)
    /** pointer 投影为相对原端点的楼层位移 */
    function measure(pointer: DragPointer): PlanPoint | null {
      const delta = drag.measure(pointer)?.local
      return delta ? [point[0] + delta[0], point[1] + delta[2]] : null
    }
    return {
      measure,
      distance: /** pointer 沿用按下帧的相机 */ (pointer: DragPointer) =>
        distanceFrom(pointer, frame, reference),
    }
  }

  return (
    <group ref={root} position={[point[0], 0, point[1]]}>
      {/* 六边形实体朝向相机，悬停或抓取时放大，拾取只交给投影命中区 */}
      <group ref={marker} scale={radius}>
        <mesh position-z={-endpointExtrusion.depth / 2} renderOrder={1002} raycast={skipPick}>
          {/* 前后端面与倒角分槽，浅色面保留墙角透视 */}
          <extrudeGeometry args={[endpointShape, endpointExtrusion]} />
          <meshBasicMaterial
            attach="material-0"
            color={color}
            transparent
            opacity={0.88}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
          />
          <meshBasicMaterial
            attach="material-1"
            color={rim}
            transparent
            opacity={0.97}
            depthTest={false}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
      {/* 端点命中区随相机和候选位置更新 */}
      <ViewportOverlay project={project} interactive>
        <div className="relative size-0">
          <div
            ref={hit}
            className="absolute left-0 top-0 flex rounded-full"
            onPointerEnter={/** 放大当前端点 */ () => setHovered(true)}
            onPointerLeave={/** 恢复默认尺寸 */ () => setHovered(false)}
          >
            {children(begin)}
          </div>
        </div>
      </ViewportOverlay>
    </group>
  )
}
