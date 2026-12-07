/* 最后修改时间：2026-12-07；Edit By 性感蟑螂-Sliye */
/** 管理双视口共享的楼层取景和缩放范围 */

import type { PlanNavigation, PlanNavigationPose, PlanPoint, PlanReference } from '@gl/viewer-web'
import { createStore } from 'zustand/vanilla'

type NavigationSource = 'plan' | 'scene'

const minSpan = 2
const poseTolerance = 1e-6

/* 用 boundary 生成场地中心和初始取景跨度，坐标单位为米 */
function frameBoundary(boundary: readonly PlanPoint[] | undefined) {
  if (!boundary?.length) return { center: [0, 0] as PlanPoint, span: 14 }
  const first = boundary[0]!

  let [minX, minZ] = first
  let [maxX, maxZ] = first
  for (const [x, z] of boundary) {
    minX = Math.min(minX, x)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxZ = Math.max(maxZ, z)
  }

  const center: PlanPoint = [(minX + maxX) / 2, (minZ + maxZ) / 2]
  return { center, span: Math.max(maxX - minX, maxZ - minZ) + 4 }
}

/*
 * 为单个编辑会话创建取景状态，reference 存在时以活动楼层为初始焦点
 * boundary 提供初始跨度和场地模式下的焦点，两个视口各自订阅需要的更新
 */
export function createViewportNavigation(
  reference: PlanReference | undefined,
  boundary: readonly PlanPoint[] | undefined,
) {
  const frame = frameBoundary(boundary)
  let maxSpan: number | undefined
  const store = createStore<{ pose: PlanNavigationPose; source: NavigationSource }>()(
    /* 保存初始楼层局部焦点、朝向和短边跨度 */
    () => ({
      pose: {
        center: reference ? [0, 0] : frame.center,
        heading: -(reference?.rotation ?? 0),
        span: frame.span,
      },
      source: 'plan',
    }),
  )

  /* 读取当前取景快照，供视口订阅和连续输入使用 */
  function getPose() {
    return store.getState().pose
  }

  /* 发布 source 产生的 pose，过滤数值抖动和跨整周的等价朝向 */
  function publish(source: NavigationSource, pose: PlanNavigationPose) {
    const previous = getPose()
    const turn = pose.heading - previous.heading
    if (
      Math.abs(previous.center[0] - pose.center[0]) < poseTolerance &&
      Math.abs(previous.center[1] - pose.center[1]) < poseTolerance &&
      Math.abs(previous.span - pose.span) < poseTolerance &&
      Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < poseTolerance
    ) {
      return
    }

    store.setState({ pose, source })
  }

  /* nextMaxSpan 随视口宽高比变化，已拉到最远时保持最远距离，其余取景仅在超限时收拢 */
  function setMaxSpan(nextMaxSpan: number) {
    if (maxSpan === nextMaxSpan) return
    const pose = getPose()
    const atLimit = maxSpan !== undefined && Math.abs(pose.span - maxSpan) < poseTolerance
    maxSpan = nextMaxSpan
    if (atLimit || pose.span > maxSpan) publish('scene', { ...pose, span: maxSpan })
  }

  /* 给 source 建立取景入口，订阅者可以区分本地输入与另一侧接管 */
  function bind(source: NavigationSource): PlanNavigation {
    return {
      getPose,
      minSpan,
      /* 两侧共用相机换算的上限，尚未挂载三维视口时沿用平面场地范围 */
      get maxSpan() {
        return maxSpan ?? frame.span * 10
      },
      setMaxSpan,
      /* notify 接收本次取景是否来自另一侧，视口再按需要读取最新快照 */
      subscribe(notify) {
        return store.subscribe(
          /* 将更新来源转换成当前视口是否收到外部取景 */
          (state) => notify(state.source !== source),
        )
      },
      /* 用同一会话记录当前视口产生的 pose */
      publish(pose) {
        publish(source, pose)
      },
    }
  }

  return {
    plan: bind('plan'),
    scene: bind('scene'),
    /* 跨楼栋时把焦点移到新的楼层局部原点，保留取景尺度和相对朝向 */
    resetFocus() {
      publish('plan', { ...getPose(), center: [0, 0] })
    },
  }
}
