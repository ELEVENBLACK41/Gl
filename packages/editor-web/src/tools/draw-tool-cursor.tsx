/* 最后修改时间：2026-12-01；Edit By 性感蟑螂-Sliye */
/**
 * 此文件为 DrawToolCursor 组件及其状态管理的实现，提供绘制工具的光标显示和网格吸附功能。
 */
import { snapPointToGrid } from '@gl/core'
import { PlacementGrid, PlanOverlay, type PlanPoint, type PlanReference } from '@gl/viewer-web'
import type { ReactNode } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'

import { getNextGridStep, listenForSnappingShortcuts } from './use-node-placement'

const stemHeight = 2.5

/* 用工具的 step 同步吸附和网格，连续移动只通知光标 */
export function createDrawToolCursor(step: number) {
  const store = createStore<{ point: PlanPoint | null; step: number }>(
    /* 激活时使用工具默认步长 */
    () => ({ point: null, step }),
  )
  let rawPoint: PlanPoint | null = null

  /* point 为原始楼层交点，保留它以便静止切档时重新吸附 */
  function onMove(point: PlanPoint | null) {
    rawPoint = point
    const previous = store.getState()
    const snapped = point && snapPointToGrid(point, previous.step)
    if (previous.point?.[0] === snapped?.[0] && previous.point?.[1] === snapped?.[1]) return
    store.setState({ point: snapped })
  }

  /* 使用 Box 的快捷键判定，在一次更新内切换格距和落点 */
  function listenForGridStep() {
    return listenForSnappingShortcuts(
      /* key 是单独轻按后释放的修饰键 */
      (key) => {
        if (key !== 'Control') return
        const next = getNextGridStep(store.getState().step)
        store.setState({ step: next, point: rawPoint && snapPointToGrid(rawPoint, next) })
      },
    )
  }

  return { store, onMove, listenForGridStep }
}

/* source 提供吸附点，reference 定位工作面，icon、color 和 gridColor 由宿主提供 */
export function DrawToolCursor({
  source,
  reference,
  icon,
  color,
  gridColor,
}: {
  source: ReturnType<typeof createDrawToolCursor>
  reference: PlanReference
  icon: ReactNode
  color: string
  gridColor: string
}) {
  const { point, step } = useStore(source.store)
  if (!point) return null
  const [x, z] = point
  const [ox, oy, oz] = reference.origin
  return (
    <>
      <group position={reference.origin} rotation={[0, reference.rotation, 0]}>
        {/* 共享局部渐隐网格 */}
        <PlacementGrid position={[x, 0, z]} step={step} color={gridColor} />
        <group position={[x, 0, z]}>
          <mesh position-y={0.012} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.2, 32]} />
            <meshBasicMaterial color={color} transparent opacity={0.25} depthWrite={false} />
          </mesh>
          <mesh position-y={0.016} rotation-x={-Math.PI / 2}>
            <circleGeometry args={[0.06, 24]} />
            <meshBasicMaterial color={color} />
          </mesh>
          <mesh position-y={stemHeight / 2}>
            <cylinderGeometry args={[0.009, 0.009, stemHeight, 8]} />
            <meshBasicMaterial color={color} />
          </mesh>
        </group>
      </group>
      {/* 徽标在引线上端再抬高 36 像素，俯视时以短线保留落点与徽标的间隔 */}
      <PlanOverlay
        point={point}
        reference={{ origin: [ox, oy + stemHeight, oz], rotation: reference.rotation }}
      >
        <span
          className="pointer-events-none relative flex size-[36px] -translate-y-[36px] items-center justify-center rounded-xl bg-foreground shadow-md after:absolute after:top-full after:h-[18px] after:w-px after:bg-current"
          style={{ color }}
          aria-hidden="true"
        >
          {icon}
        </span>
      </PlanOverlay>
    </>
  )
}
