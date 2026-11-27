/* 最后修改时间：2026-11-26；Edit By 性感蟑螂-Sliye */

'use client'

import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { Canvas, type RootState, type RootStore, useFrame, useThree } from '@react-three/fiber'
import { type ComponentRef, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Box3, type DirectionalLight, Mesh, Vector3 } from 'three'
import { trackShortClicks } from '../interaction/short-click'
import { CloudSky } from '../renderers/cloud-sky'
import type { PlanReference } from './plan-reference'
import { createScenePointerEvents, type ScenePointerOptions } from './scene-pointer-events'
import { type PlanNavigation, useOrbitNavigation } from './use-orbit-navigation'

/* 天空日轮与世界方向光共用的场地日照方向 */
const sunDirection = [4, 8, 5] as const

interface ViewerProps {
  referenceOrigin: [number, number, number]
  referenceRotation: number
  cameraOffset?: [number, number, number]
  groundColor?: string
  sky?: { cover: number }
  navigation?: PlanNavigation
  navigationBlocked?: boolean
  scopeId?: string | null
  layoutRevision?: number
  onPointerMissed?: (event: MouseEvent) => void
  planPointer?: NonNullable<ScenePointerOptions['planPointer']> & {
    reference?: PlanReference
    nodeId?: string
  }
  children?: ReactNode
}

/* 用正式构件和地面投影的世界范围定位方向光，intensity 表示云层衰减后的直射光强度 */
function ViewportLight({ intensity }: { intensity: number }) {
  const lightRef = useRef<DirectionalLight>(null)
  const [scratch] = useState(
    /* 逐帧复用范围计算所需的临时对象 */
    () => ({ bounds: new Box3(), meshBounds: new Box3(), point: new Vector3() }),
  )
  const { bounds, meshBounds, point } = scratch
  useFrame(
    /* scene 提供当前可见的投影构件，只在按需绘制时更新范围 */
    ({ scene }) => {
      const light = lightRef.current
      if (!light) return
      bounds.makeEmpty()
      scene.traverseVisible(
        /* object 的局部几何包围盒经楼栋和楼层变换后参与投影 */
        (object) => {
          if (!object.castShadow || !(object instanceof Mesh)) return
          const geometry = object.geometry
          if (!geometry.boundingBox) geometry.computeBoundingBox()
          object.updateWorldMatrix(true, false)
          bounds.union(meshBounds.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld))
        },
      )
      if (bounds.isEmpty()) return

      /* 沿固定光线 [4, 8, 5] 的反方向，将最高点的投影延伸至地表 */
      const groundY = Math.min(0, bounds.min.y)
      const height = bounds.max.y - groundY
      const [dx, dy, dz] = sunDirection
      bounds.expandByPoint(
        point.set(bounds.min.x - height * dx / dy, groundY, bounds.min.z - height * dz / dy),
      )
      const radius = Math.max(2, bounds.getSize(point).length() / 2 + 1)
      bounds.getCenter(light.target.position)
      light.target.updateMatrixWorld()
      light.position.set(...sunDirection).setLength(radius * 2).add(light.target.position)
      const camera = light.shadow.camera
      if (camera.right === radius) return
      camera.left = camera.bottom = -radius
      camera.right = camera.top = radius
      camera.far = radius * 4
      camera.updateProjectionMatrix()
    },
  )

  return (
    /* 有限范围的正交阴影贴图覆盖当前编辑区域 */
    <directionalLight
      ref={lightRef}
      position={sunDirection}
      intensity={intensity}
      castShadow
      shadow-mapSize={[2048, 2048]}
    />
  )
}

/*
 * referenceOrigin 与 referenceRotation 定位观察基准
 * navigation 提供共享取景，navigationBlocked 在编辑手势期间暂停导航
 */
function ReferenceOrbitControls({
  referenceOrigin,
  referenceRotation,
  navigation,
  navigationBlocked = false,
}: Pick<
  ViewerProps,
  'referenceOrigin' | 'referenceRotation' | 'navigation' | 'navigationBlocked'
>) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null)
  const [initialTarget] = useState(referenceOrigin)
  const previousOrigin = useRef(referenceOrigin)
  const invalidate = useThree(
    /* 平移后只请求当前画布重新绘制 */
    (state) => state.invalidate,
  )
  const { beginNavigation, endNavigation, publishNavigation } = useOrbitNavigation(
    controlsRef,
    { origin: referenceOrigin, rotation: referenceRotation },
    navigation,
    navigationBlocked,
  )

  useLayoutEffect(
    /* 将前后参考原点的位移应用到现有控件，避免切层时重置导航 */
    () => {
      const controls = controlsRef.current
      if (!controls || navigation) return
      const [oldX, oldY, oldZ] = previousOrigin.current
      const [x, y, z] = referenceOrigin
      const dx = x - oldX
      const dy = y - oldY
      const dz = z - oldZ
      if (dx === 0 && dy === 0 && dz === 0) return

      previousOrigin.current = referenceOrigin
      const { position } = controls.object
      const { target } = controls
      position.set(position.x + dx, position.y + dy, position.z + dz)
      target.set(target.x + dx, target.y + dy, target.z + dz)
      controls.update()
      invalidate()
    },
    [referenceOrigin, invalidate, navigation],
  )

  return (
    <>
      {/* 三维相机的轨道控制器以楼层为初始观察基准 */}
      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={initialTarget}
        enabled={!navigationBlocked}
        enableDamping={!navigation}
        screenSpacePanning={!navigation}
        enablePan={true}
        minDistance={2}
        maxDistance={50}
        onStart={navigation ? beginNavigation : undefined}
        onEnd={navigation ? endNavigation : undefined}
        onChange={navigation ? publishNavigation : undefined}
        // maxPolarAngle={Math.PI / 2 - 0.05}
      />
    </>
  )
}

/*
 * 以 referenceOrigin 和 referenceRotation 定位观察基准，cameraOffset 指定初始相机相对参考点的偏移
 * groundColor 控制场景基准面颜色，children 由宿主提供场景内容
 * sky 提供 0 至 1 的云量，驱动天空云层与地面光照
 * navigation 可接入取景同步，navigationBlocked 在手柄使用投影时暂停导航
 * scopeId 与 layoutRevision 标识拾取范围，变化时结束旧输入
 * onPointerMissed 由宿主处理未命中场景对象的点击
 * planPointer 接收参考面落点和主键短点击，可独立指定工具参考面
 */
export function Viewer({
  referenceOrigin,
  referenceRotation,
  cameraOffset,
  groundColor,
  sky,
  navigation,
  navigationBlocked,
  scopeId,
  layoutRevision,
  onPointerMissed,
  planPointer,
  children,
}: ViewerProps) {
  const cover = sky?.cover ?? 0
  const [x, y, z] = referenceOrigin
  const [dx, dy, dz] = cameraOffset ?? [4, 3, 5]
  const [cameraOptions] = useState(
    /* Canvas 只用首次参考原点初始化相机，切层的位移交给现有轨道控制器 */
    () => {
      const position: [number, number, number] = [x + dx, y + dy, z + dz]
      return { position, fov: 45, near: 0.1, far: 100 }
    },
  )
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
        handlers: shortClicks.handlers,
        reset: shortClicks.reset,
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
  const placementActive = planPointer !== undefined
  useLayoutEffect(
    /* 按下时的工具与工作范围失效后，松手不能确认新工具 */
    () => sceneInput.reset(),
    [sceneInput, scopeId, layoutRevision, placementActive, planPointer?.nodeId, navigationBlocked],
  )

  /* 使用 Canvas 的初始 size 放宽窄屏取景，保持 camera 的观察方向 */
  function frameInitialView({ camera, size }: RootState) {
    const scale = Math.max(1, size.height / size.width)
    camera.position.set(x + dx * scale, y + dy * scale, z + dz * scale)
    camera.lookAt(x, y, z)
  }

  return (
    /* R3F 画布持有相机、渲染循环与拾取状态 */
    <Canvas
      {...sceneInput.handlers}
      events={sceneInput.events}
      frameloop="demand"
      shadows="percentage" //开启阴影贴图
      dpr={[1, 2]}
      camera={cameraOptions}
      onCreated={cameraOffset && !navigation ? frameInitialView : undefined}
      fallback={<p>当前浏览器无法显示三维场景，请启用 WebGL。</p>}
    >
      {/* 宿主提供天空参数时绘制可见云层，独立 Viewer 沿用默认背景 */}
      {sky ? <CloudSky cover={cover} sunDirection={sunDirection} /> : <color attach="background" args={['#edf1f4']} />}
      {/* 构件材质的基础环境光 */}
      <ambientLight intensity={0.7 + 0.8 * cover} />
      {/* 用侧上方的光线区分构件的各个表面 */}
      <ViewportLight intensity={2 * (1 - cover)} />
      {/* <directionalLight position={[4, 8, 5]} intensity={2} /> */}
      {groundColor && (
        <mesh receiveShadow position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          {/* 默认场景地面 */}
          <planeGeometry args={[1000, 1000]} />
          {/* 默认地面接收场地外侧的构件投影 */}
          <meshLambertMaterial color={groundColor} />
        </mesh>
      )}
      {children}

      {/* 将三维观察基准随楼层参考面平移 */}
      <ReferenceOrbitControls
        referenceOrigin={referenceOrigin}
        referenceRotation={referenceRotation}
        navigation={navigation}
        navigationBlocked={navigationBlocked}
      />
    </Canvas>
  )
}
