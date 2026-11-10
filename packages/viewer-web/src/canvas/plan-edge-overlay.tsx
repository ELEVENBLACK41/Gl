/* 最后修改时间：2026-11-10；Edit By 性感蟑螂-Sliye */

import { type ThreeEvent, useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import type { Mesh } from 'three'
import { type PlanPoint, type PlanReference, planToWorld } from './plan-reference'

/*
 * 为 reference 上 start 到 end 的线段提供三维拾取
 * label 标识命中对象，highlightColor 控制选中描边，onSelect 接收短点击
 * onHoverChange 将命中区域的进入和离开交给宿主处理
 */
export function PlanEdgeOverlay({
  start,
  end,
  reference,
  label,
  highlightColor,
  onSelect,
  onHoverChange,
}: {
  start: PlanPoint
  end: PlanPoint
  reference: PlanReference
  label: string
  highlightColor?: string
  onSelect?: () => void
  onHoverChange?: (hovered: boolean) => void
}) {
  const stroke = useRef<Mesh>(null)
  const hitArea = useRef<Mesh>(null)
  const dx = end[0] - start[0]
  const dz = end[1] - start[1]
  const length = Math.hypot(dx, dz)
  const center = planToWorld(reference, [start[0] + dx / 2, start[1] + dz / 2], 0.025)

  /* 由 event 确认边的短点击，重叠区域优先留给拖动手柄 */
  function select(event: ThreeEvent<MouseEvent>) {
    const hitVertex = event.intersections.some(
      /* 只在实际命中手柄拾取区域时让出点击 */
      ({ object }) => object.userData.planVertex === true,
    )
    if (event.button !== 0 || event.delta > 4 || hitVertex) return
    event.stopPropagation()
    onSelect?.()
  }

  /* 用 event 确认当前命中边，忽略相机手势和触屏经过 */
  function hover(event: ThreeEvent<PointerEvent>) {
    if (event.buttons || event.pointerType === 'touch') return
    event.stopPropagation()
    onHoverChange?.(true)
  }

  /* 告知宿主指针已离开边的命中区域 */
  function leave() {
    onHoverChange?.(false)
  }

  useFrame(
    /* 按当前视图的像素密度更新线宽与拾取宽度 */
    ({ camera, size, viewport }) => {
      if (!size.width) return
      const pixel = viewport.getCurrentViewport(camera, center, size).width / size.width
      stroke.current?.scale.set(length, 0.005, pixel * 3)
      hitArea.current?.scale.set(length, pixel * 12, pixel * 12)
    },
  )

  return (
    <group position={center} rotation={[0, reference.rotation + Math.atan2(-dz, dx), 0]}>
      {/* 独立描边显示两侧共享的选中状态 */}
      {highlightColor && (
        <mesh ref={stroke} scale={[length, 0.005, 0.05]}>
          <boxGeometry />
          <meshBasicMaterial color={highlightColor} />
        </mesh>
      )}
      {/* 沿整条边布置透明的命中区域 */}
      <mesh
        ref={hitArea}
        name={label}
        scale={[length, 0.2, 0.2]}
        onClick={onSelect ? select : undefined}
        onPointerMove={onHoverChange ? hover : undefined}
        onPointerOut={onHoverChange ? leave : undefined}
      >
        <boxGeometry />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
      </mesh>
    </group>
  )
}
