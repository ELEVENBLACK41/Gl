/** 从启动时的选面投影测量挤出距离，隔离确认点击与普通场景拾取 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { useThree } from '@react-three/fiber'
import { type RefObject, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { type Group, Matrix4, Quaternion, Vector3 } from 'three'
import { createAxisDrag } from '../canvas/axis-drag'
import type { DragPointer } from '../canvas/drag-projection'
import type { MeshProps } from './mesh-picking'

/* root 继承楼层、构件和显示原点变换，props 提供正式面映射和当前命令 */
export function useFaceExtrusion(root: RefObject<Group | null>, props: MeshProps) {
  const { extrusion } = props.selection
  const canvas = useThree(/* 只接管所属三维画布 */ (state) => state.gl.domElement)
  const camera = useThree(/* 取命令开始时的视角 */ (state) => state.camera)
  const pointer = useRef<DragPointer | null>(null)

  useLayoutEffect(
    /* 快捷键和菜单都从启动时的实际鼠标位置开始计量 */
    () => {
      /* event 也可能来自挂载到页面的 Operations 菜单 */
      function remember(event: PointerEvent) {
        if (event.isPrimary) pointer.current = { clientX: event.clientX, clientY: event.clientY }
      }
      const events = new AbortController()
      const options = { capture: true, signal: events.signal }
      window.addEventListener('pointermove', remember, options)
      window.addEventListener('pointerdown', remember, options)
      window.addEventListener('pointerup', remember, options)
      return () => events.abort()
    },
    [],
  )

  /* bounds 固定起始画布范围，只读一次面法线，避免候选改变显示原点后重置测量 */
  const begin = useEffectEvent((bounds: DOMRect) => {
    const group = root.current
    const { geometry, faceAt, origin, selection } = props
    if (!group || !extrusion) return
    const normals = geometry.getAttribute('normal')
    for (let i = 0; i < normals.count; i += 3) {
      if (faceAt(geometry, i / 3) !== selection.selected) continue
      const normal = new Vector3().fromBufferAttribute(normals, i).normalize()
      const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal)
      group.updateWorldMatrix(true, false)
      const world = new Matrix4()
        .makeRotationFromQuaternion(rotation)
        .setPosition(new Vector3(...extrusion.anchor).sub(origin))
        .premultiply(group.matrixWorld)
      const center = new Vector3().setFromMatrixPosition(world).project(camera)
      const start = {
        clientX: bounds.left + ((1 + center.x) * bounds.width) / 2,
        clientY: bounds.top + ((1 - center.y) * bounds.height) / 2,
      }
      /* 将指针增量平移到面中心，避免从菜单启动时偏离法线投影 */
      let initial = pointer.current
      const axis = createAxisDrag('z', world, camera, bounds, start)
      /* event 是当前移动或确认位置，始终相对同一初始射线求值 */
      return (event: MouseEvent) => {
        initial ??= { clientX: event.clientX, clientY: event.clientY }
        return (
          axis.measure({
            clientX: start.clientX + (event.clientX - initial.clientX),
            clientY: start.clientY + (event.clientY - initial.clientY),
          })?.distance ?? null
        )
      }
    }
  })

  useLayoutEffect(
    /* 命令对象在预览期间稳定，切换选择或取消时统一释放临时监听 */
    () => {
      if (!extrusion) return
      const bounds = canvas.getBoundingClientRect()
      const measure = begin(bounds)
      if (!measure) return extrusion.finish(null)
      const events = new AbortController()
      const options = { capture: true, signal: events.signal }
      let pressed: number | undefined
      let release: PointerEvent | undefined
      /* event 只消费画布本身的事件，菜单和其他视口仍能独立操作 */
      function input(event: PointerEvent) {
        if (event.target !== canvas || !extrusion || !measure) return
        event.stopPropagation()
        if (!event.isPrimary) return
        if (event.type === 'pointermove') extrusion.update(measure(event))
        if (event.type === 'pointerdown') {
          pressed = event.button === 0 ? event.pointerId : undefined
          release = undefined
        }
        if (event.type === 'pointerup' && event.pointerId === pressed) {
          pressed = undefined
          if (event.button === 0) release = event
        }
      }
      /* click 的坐标可能被取整，使用同一次主键释放的亚像素坐标重算最终距离 */
      function confirm(event: MouseEvent) {
        if (event.target !== canvas || !extrusion || !measure) return
        event.stopPropagation()
        if (!release || event.button !== 0) return
        /* 点击可能先于尺寸观察回调到达，提交前同步核对起始投影 */
        if (cancelIfResized()) return
        const distance = measure(release)
        release = undefined
        if (distance === null) extrusion.update(null)
        else extrusion.finish(distance)
      }
      /* 失焦或画布范围变化时原始射线不再可靠 */
      function cancel() {
        extrusion?.finish(null)
      }
      /* Build 侧栏开合也会改变画布尺寸，不一定触发窗口 resize */
      function cancelIfResized() {
        const current = canvas.getBoundingClientRect()
        if (
          current.width === bounds.width &&
          current.height === bounds.height &&
          current.left === bounds.left &&
          current.top === bounds.top
        )
          return false
        cancel()
        return true
      }
      const observer = new ResizeObserver(cancelIfResized)
      observer.observe(canvas)
      window.addEventListener('pointermove', input, options)
      window.addEventListener('pointerdown', input, options)
      window.addEventListener('pointerup', input, options)
      canvas.addEventListener('pointercancel', cancel, options)
      window.addEventListener('click', confirm, options)
      window.addEventListener('blur', cancel, options)
      window.addEventListener('resize', cancel, options)
      return () => {
        observer.disconnect()
        events.abort()
      }
    },
    [canvas, extrusion],
  )
}
