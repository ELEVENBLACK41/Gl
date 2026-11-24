/* 最后修改时间：2026-11-24；Edit By 性感蟑螂-Sliye */

'use client'

import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { Canvas, type RootState, type RootStore } from '@react-three/fiber'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { trackShortClicks } from '../interaction/short-click'
import type { PlanReference } from './plan-reference'
import { createScenePointerEvents, type ScenePointerOptions } from './scene-pointer-events'

const gridSize = 20

interface ViewerProps {
  referenceOrigin: [number, number, number]
  referenceRotation: number
  cameraOffset?: [number, number, number]
  groundColor?: string
  gridStep?: number
  onPointerMissed?: (event: MouseEvent) => void
  planPointer?: NonNullable<ScenePointerOptions['planPointer']> & { reference?: PlanReference }
  children?: ReactNode
}

/*
 * 以 referenceOrigin 和 referenceRotation 定位网格，cameraOffset 指定初始相机相对参考点的偏移
 * groundColor 控制场景基准面颜色，children 由宿主提供场景内容
 * gridStep 指定楼层参考面上的可见网格间距
 * onPointerMissed 由宿主处理未命中场景对象的点击
 * planPointer 接收参考面落点和主键短点击，可独立指定工具参考面
 */
export function Viewer({
  referenceOrigin,
  referenceRotation,
  cameraOffset,
  groundColor,
  gridStep = 1,
  onPointerMissed,
  planPointer,
  children,
}: ViewerProps) {
  const [x, y, z] = referenceOrigin
  const [dx, dy, dz] = cameraOffset ?? [4, 3, 5]
  const pointerOptions: ScenePointerOptions = {
    reference: planPointer?.reference ?? { origin: referenceOrigin, rotation: referenceRotation },
    planPointer,
    onPointerMissed,
  }
  const optionsRef = useRef(pointerOptions)
  useLayoutEffect(
    /* 工具切换时只更新输入配置，视口继续沿用同一个事件管理器 */
    () => {
      optionsRef.current = pointerOptions
    },
    [pointerOptions],
  )
  const [sceneInput] = useState(
    /* 将手势和命中分发绑定到同一个画布实例 */
    () => {
      const shortClicks = trackShortClicks(
        /* 主指针离开或取消时收起预览 */
        () => optionsRef.current.planPointer?.onMove(null),
      )
      return {
        ...shortClicks.handlers,
        /* store 持有当前画布的相机和拾取状态 */
        events(store: RootStore) {
          return createScenePointerEvents(
            store,
            /* 在事件到来时读取最新参考面和回调 */
            () => optionsRef.current,
            shortClicks.acceptClick,
          )
        },
      }
    },
  )

  /* 使用 Canvas 的初始 size 放宽窄屏取景，保持 camera 的观察方向 */
  function frameInitialView({ camera, size }: RootState) {
    const scale = Math.max(1, size.height / size.width)
    camera.position.set(x + dx * scale, y + dy * scale, z + dz * scale)
    camera.lookAt(x, y, z)
  }

  return (
    <Canvas
      {...sceneInput}
      frameloop="demand"
      dpr={[1, 2]}
      camera={{
        position: [x + dx, y + dy, z + dz],
        fov: 45,
        near: 0.1,
        far: 100,
      }}
      onCreated={cameraOffset ? frameInitialView : undefined}
      fallback={<p>当前浏览器无法显示三维场景，请启用 WebGL。</p>}
    >
      <color attach="background" args={['#edf1f4']} />
      {/* 构件材质的基础环境光 */}
      <ambientLight intensity={0.7} />
      {/* 用侧上方的光线区分构件的各个表面 */}
      <directionalLight position={[4, 8, 5]} intensity={2} />
      {groundColor && (
        <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          {/* 默认场景地面 */}
          <planeGeometry args={[1000, 1000]} />
          <meshBasicMaterial color={groundColor} />
        </mesh>
      )}
      {/* 按当前楼层参考和步长绘制可见网格 */}
      <gridHelper
        position={groundColor ? [x, y + 0.006, z] : referenceOrigin}
        rotation={[0, referenceRotation, 0]}
        args={[gridSize, gridSize / gridStep, '#9aaab8', '#cdd6de']}
      />
      {children}

      {/* 以参考面为观察中心，限制距离和俯仰角 */}
      <OrbitControls
        makeDefault
        target={referenceOrigin}
        enablePan={true}
        minDistance={2}
        maxDistance={50}
        // maxPolarAngle={Math.PI / 2 - 0.05}
      />
    </Canvas>
  )
}
