/** 将楼层标注投影到三维画布，不根据实体遮挡剔除标注 */
/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */

import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { type Camera, Matrix4, Vector3 } from 'three'
import { type PlanPoint, type PlanReference, planToWorld } from './plan-reference'
import { ViewportOverlay } from './viewport-overlay'

export interface PlanProjection {
  kind: '2d' | '3d'
  width: number
  height: number
  project: (point: PlanPoint, lift: number) => PlanPoint | undefined
}

/** camera 的标准坐标左上角作为整批 DOM 标注的像素原点，target 由视口复用 */
function topLeft(_camera: Camera, target: Vector3) {
  target.set(-1, 1, 0)
  return true
}

/** reference 给出活动层变换，render 同步消费本帧投影，只有相机或尺寸变化时可返回上次的浮层内容 */
export function ScenePlanOverlay({
  reference,
  render,
}: {
  reference: PlanReference
  render: (view: PlanProjection, previous?: ReactNode) => ReactNode
}) {
  const invalidate = useThree(/** 仅更新所属视口 */ (state) => state.invalidate)
  const [content, setContent] = useState<ReactNode>(null)
  const previous = useRef<{ matrix: Matrix4; width: number; height: number; content: ReactNode } | null>(null)
  useLayoutEffect(
    /** 切层和手势预览可在相机静止时改变布局和内容 */
    () => {
      previous.current = null
      invalidate()
    },
    [reference, render, invalidate],
  )
  useFrame(
    /** camera 和 size 来自本画布，不把屏幕位置写回楼层 */
    ({ camera, size: { width, height } }) => {
      camera.updateMatrixWorld()
      const matrix = new Matrix4().multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      )
      const last = previous.current
      if (last?.width === width && last.height === height && last.matrix.equals(matrix)) return
      const ndc = new Vector3()
      /** point 与 lift 以楼层局部米计，轮廓允许超出画布 */
      function project(point: PlanPoint, lift: number): PlanPoint | undefined {
        const { x, y, z } = ndc.set(...planToWorld(reference, point, lift)).applyMatrix4(matrix)
        if (Math.abs(z) > 1) return
        return [((x + 1) * width) / 2, ((1 - y) * height) / 2]
      }
      /** 坐标由本帧同步定位。只在浮层结构或业务内容变化时提交给独立的 DOM 根 */
      const next = render({ kind: '3d', width, height, project }, last?.content)
      previous.current = { matrix, width, height, content: next }
      if (!last || next !== last.content) setContent(next)
    },
  )
  return (
    /** 共用一个浮层根，只有标注自身接收指针 */
    <ViewportOverlay project={topLeft} interactive={false}>
      {content}
    </ViewportOverlay>
  )
}
