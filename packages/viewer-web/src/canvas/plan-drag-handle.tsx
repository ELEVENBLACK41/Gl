/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { type Mesh, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { usePlanPointerDrag } from '../interaction/use-plan-pointer-drag'
import { type PlanPoint, type PlanReference, planToWorld, worldToPlan } from './plan-reference'

type PointerPosition = Pick<PointerEvent, 'clientX' | 'clientY'>

interface PlanDragHandleProps {
  point: PlanPoint
  reference: PlanReference
  label: string
  color: string
  disabled: boolean
  markerRadiusPixels?: number
  minMovePixels?: number
  onHoverChange?: (hovered: boolean) => void
  onStart: () => boolean | void
  onMove: (point: PlanPoint) => void
  onEnd: (point: PlanPoint | null) => void
}

/*
 * 在 reference 上的 point 显示以 label 命名的拖动手柄，color 是可见颜色
 * disabled 用于让出输入，命中区域使用独立 Mesh
 * markerRadiusPixels 调整可见半径，minMovePixels 指定开始拖动所需的像素位移
 * onHoverChange 将手柄的悬停状态交给宿主
 * onStart 和 onMove 提供预览事件，onEnd 提供释放坐标，取消时传 null
 */
export function PlanDragHandle({
  point,
  reference,
  label,
  color,
  disabled,
  markerRadiusPixels = 6,
  minMovePixels,
  onHoverChange,
  onStart,
  onMove,
  onEnd,
}: PlanDragHandleProps) {
  const get = useThree(
    /* 在手势事件中读取画布状态 */
    (state) => state.get,
  )
  const raycaster = useMemo(
    /* 为当前手柄复用从相机投向地面的射线 */
    () => new Raycaster(),
    [],
  )
  const startPlanDrag = usePlanPointerDrag()
  const marker = useRef<Mesh>(null)
  const hitArea = useRef<Mesh>(null)
  const position = planToWorld(reference, point, 0.025)
  const height = reference.origin[1]
  const plane = useMemo(
    /* 根据参考系的标高建立用于拖动的水平面 */
    () => new Plane(new Vector3(0, 1, 0), -height),
    [height],
  )

  /* 将 event 的屏幕坐标投射到 reference，再转回局部米制坐标 */
  function projectPointer(event: PointerPosition): PlanPoint | null {
    const { gl, camera } = get()
    const rect = gl.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
    const y = 1 - ((event.clientY - rect.top) / rect.height) * 2
    raycaster.setFromCamera(new Vector2(x, y), camera)
    const hit = raycaster.ray.intersectPlane(plane, new Vector3())
    return hit && worldToPlan(reference, hit)
  }

  /* 暂停当前相机控制并返回恢复函数 */
  function pauseControls() {
    const { controls } = get()
    if (!controls || !('enabled' in controls)) return
    const enabled = controls.enabled
    controls.enabled = false

    /* 将相机恢复到手势前的控制状态 */
    return () => {
      controls.enabled = enabled
    }
  }

  /* Mesh 命中后用 event 的原始指针锁定手势，并暂停相机 */
  function startDrag(event: ThreeEvent<PointerEvent>) {
    const accepted = startPlanDrag(event.nativeEvent, get().gl.domElement, {
      point,
      minMovePixels,
      projectPointer,
      onStart,
      onMove,
      onEnd,
      pauseControls,
    })
    if (accepted) {
      event.stopPropagation()
      event.nativeEvent.stopImmediatePropagation()
    }
  }

  /* 阻止 event 继续命中手柄后方的边 */
  function stopClick(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
  }

  /* 用 event 确认指针位于手柄，保持宿主显示与手柄相连的边 */
  function hover(event: ThreeEvent<PointerEvent>) {
    if (event.buttons || event.pointerType === 'touch') return
    event.stopPropagation()
    onHoverChange?.(true)
  }

  /* 告知宿主指针已离开手柄的命中区域 */
  function leave() {
    onHoverChange?.(false)
  }

  useFrame(
    /* 根据视口像素密度调整可见手柄和命中区域 */
    ({ camera, size, viewport }) => {
      if (!size.width) return
      const pixel = viewport.getCurrentViewport(camera, position, size).width / size.width
      marker.current?.scale.setScalar(pixel * markerRadiusPixels)
      hitArea.current?.scale.setScalar(pixel * 12)
    },
  )

  return (
    <group position={position}>
      {/* 三维场地角点的可见手柄 */}
      <mesh ref={marker} scale={0.1}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {/* 独立的角点拾取区域，留出比显示手柄更宽的命中范围 */}
      <mesh
        ref={hitArea}
        name={label}
        scale={0.2}
        userData={{ planVertex: true }}
        onPointerDown={disabled ? undefined : startDrag}
        onClick={disabled ? undefined : stopClick}
        onPointerMove={!disabled && onHoverChange ? hover : undefined}
        onPointerOut={!disabled && onHoverChange ? leave : undefined}
      >
        <sphereGeometry args={[1, 12, 8]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
    </group>
  )
}
