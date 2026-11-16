/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

'use client'

import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { Canvas, type RootState } from '@react-three/fiber'
import type { ReactNode } from 'react'

interface ViewerProps {
  referenceOrigin: [number, number, number]
  referenceRotation: number
  cameraOffset?: [number, number, number]
  groundColor?: string
  onPointerMissed?: (event: MouseEvent) => void
  children?: ReactNode
}

/*
 * 以 referenceOrigin 和 referenceRotation 定位网格，cameraOffset 指定初始相机相对参考点的偏移
 * groundColor 控制场景基准面颜色，children 由宿主提供场景内容
 * onPointerMissed 由宿主处理未命中场景对象的点击
 */
export function Viewer({
  referenceOrigin,
  referenceRotation,
  cameraOffset,
  groundColor,
  onPointerMissed,
  children,
}: ViewerProps) {
  const [x, y, z] = referenceOrigin
  const [dx, dy, dz] = cameraOffset ?? [4, 3, 5]

  /* 使用 Canvas 的初始 size 放宽窄屏取景，保持 camera 的观察方向 */
  function frameInitialView({ camera, size }: RootState) {
    const scale = Math.max(1, size.height / size.width)
    camera.position.set(x + dx * scale, y + dy * scale, z + dz * scale)
    camera.lookAt(x, y, z)
  }

  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      camera={{
        position: [x + dx, y + dy, z + dz],
        fov: 45,
        near: 0.1,
        far: 100,
      }}
      onCreated={cameraOffset ? frameInitialView : undefined}
      onPointerMissed={onPointerMissed}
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
      <gridHelper
        position={groundColor ? [x, y + 0.006, z] : referenceOrigin}
        rotation={[0, referenceRotation, 0]}
        args={[20, 20, '#9aaab8', '#cdd6de']}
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
