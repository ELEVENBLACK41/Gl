/* 最后修改时间：2026-12-04；Edit By 性感蟑螂-Sliye */
/** 在三维轨道相机和楼层平面之间同步焦点、朝向与短边跨度 */

import type { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { useThree } from '@react-three/fiber'
import { type ComponentRef, type RefObject, useEffectEvent, useLayoutEffect, useRef } from 'react'
import type { PerspectiveCamera } from 'three'
import { type PlanPoint, type PlanReference, planToWorld, worldToPlan } from './plan-reference'

export interface PlanNavigationPose {
  readonly center: PlanPoint
  readonly heading: number
  readonly span: number
}

export interface PlanNavigation {
  readonly getPose: () => PlanNavigationPose
  readonly subscribe: (notify: (fromPeer: boolean) => void) => () => void
  readonly publish: (pose: PlanNavigationPose) => void
  readonly minSpan: number
  readonly maxSpan: number
  /* maxSpan 为三维相机在当前视口下能显示的最大短边跨度，单位为米 */
  readonly setMaxSpan?: (maxSpan: number) => void
}

type OrbitControl = ComponentRef<typeof OrbitControls>

/* 轨道相机距目标点的最远距离，单位为米 */
export const maxOrbitDistance = 5000

/* 按 width、height 与 camera 的有效视场角换算单位目标距离对应的短边跨度 */
function getSpanFactor(camera: PerspectiveCamera, width: number, height: number) {
  return 2 * Math.tan((camera.getEffectiveFOV() * Math.PI) / 360) * Math.min(1, width / height)
}

/*
 * 用 controlsRef 将 navigation 的楼层局部取景和透视相机互相换算
 * reference 定位活动楼层，blocked 指示编辑手势正在使用固定投影
 */
export function useOrbitNavigation(
  controlsRef: RefObject<OrbitControl | null>,
  reference: PlanReference,
  navigation: PlanNavigation | undefined,
  blocked: boolean,
) {
  const { width, height } = useThree(
    /* 读取当前画布尺寸，用实际宽高比换算共同尺度 */
    (state) => state.size,
  )
  const invalidate = useThree(
    /* 从共享取景应用新相机时按需请求绘制 */
    (state) => state.invalidate,
  )
  const applying = useRef(false)
  const activeInputs = useRef(0)
  const {
    origin: [x, y, z],
    rotation,
  } = reference

  const applyPose = useEffectEvent(
    /* 应用当前共享取景并保留相机俯仰，程序化更新不回写 */
    () => {
      const controls = controlsRef.current
      const camera = controls?.object as PerspectiveCamera | undefined
      if (!controls || !camera?.isPerspectiveCamera || !navigation || blocked || !width || !height)
        return

      const spanFactor = getSpanFactor(camera, width, height)
      /* 平面缩放先按相机的实际取景上限约束跨度，再计算指针锚点 */
      navigation.setMaxSpan?.(maxOrbitDistance * spanFactor)
      const pose = navigation.getPose()
      const distance = pose.span / spanFactor
      const polar = Math.atan2(
        Math.hypot(camera.position.x - controls.target.x, camera.position.z - controls.target.z),
        camera.position.y - controls.target.y,
      )
      const horizontalDistance = Math.sin(polar) * distance
      const heading = pose.heading + rotation
      const [targetX, targetY, targetZ] = planToWorld(reference, pose.center)

      controls.minDistance = navigation.minSpan / spanFactor
      /* 自带固定跨度限制的导航入口也需遵守相机上限 */
      controls.maxDistance = Math.min(maxOrbitDistance, navigation.maxSpan / spanFactor)

      applying.current = true
      controls.target.set(targetX, targetY, targetZ)
      camera.position.set(
        targetX + Math.sin(heading) * horizontalDistance,
        targetY + Math.cos(polar) * distance,
        targetZ + Math.cos(heading) * horizontalDistance,
      )
      controls.update()
      applying.current = false
      invalidate()
    },
  )

  useLayoutEffect(
    /* 在尺寸或楼层参考变化后重算投影，并接收平面视口发布的取景 */
    () => {
      if (!navigation || blocked) return
      applyPose()
      return navigation.subscribe(
        /* 只应用另一侧发布的取景，连续输入直接更新相机 */
        (fromPeer) => {
          if (fromPeer) applyPose()
        },
      )
    },
    [navigation, blocked, width, height, x, y, z, rotation],
  )

  /* 记录一次 OrbitControls 输入，滚轮与按住鼠标的手势可能重叠 */
  function beginNavigation() {
    activeInputs.current += 1
  }

  /* 结束一项输入，保留其间仍在进行的其他手势 */
  function endNavigation() {
    activeInputs.current = Math.max(0, activeInputs.current - 1)
  }

  /* 将 OrbitControls 本地操作后的焦点、朝向和尺度发布给平面视口 */
  function publishNavigation() {
    const controls = controlsRef.current
    const camera = controls?.object as PerspectiveCamera | undefined
    if (
      !controls ||
      !camera?.isPerspectiveCamera ||
      !navigation ||
      activeInputs.current === 0 ||
      applying.current ||
      blocked ||
      !width ||
      !height
    )
      return

    const { position } = camera
    const { target } = controls
    const dx = position.x - target.x
    const dz = position.z - target.z
    const heading =
      Math.hypot(dx, dz) > 1e-8 ? Math.atan2(dx, dz) - rotation : navigation.getPose().heading
    navigation.publish({
      center: worldToPlan(reference, target),
      heading,
      span: position.distanceTo(target) * getSpanFactor(camera, width, height),
    })
  }

  return { beginNavigation, endNavigation, publishNavigation }
}
