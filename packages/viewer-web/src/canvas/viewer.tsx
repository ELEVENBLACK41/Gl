/* 最后修改时间：2026-12-01；Edit By 性感蟑螂-Sliye */

'use client'

import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { Canvas, type RootState, type RootStore, useFrame, useThree } from '@react-three/fiber'
import { type ComponentRef, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { Box3, type DirectionalLight, MathUtils, Mesh, Vector3 } from 'three'
import { trackShortClicks } from '../interaction/short-click'
import { CloudSky } from '../renderers/cloud-sky'
import type { NightSkySettings } from '../renderers/night-sky'
import type { PlanReference } from './plan-reference'
import { createScenePointerEvents, type ScenePointerOptions } from './scene-pointer-events'
import { type PlanNavigation, useOrbitNavigation } from './use-orbit-navigation'

/* 天空日轮与世界方向光共用的场地日照方向 */
const defaultSunDirection = [4, 8, 5] as const

interface ViewerProps {
  referenceOrigin: [number, number, number]
  referenceRotation: number
  cameraOffset?: [number, number, number]
  groundColor?: string
  sky?: { cover: number; sunDirection?: readonly [number, number, number]; night?: NightSkySettings }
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

/* intensity 控制直射光强度，sunDirection 为场地到光源的方向，传入 moonColor 时按月升高度渐入月影 */
function ViewportLight({ intensity, sunDirection: previewDirection, moonColor, shadowWeight = 1 }: {
  intensity: number
  sunDirection?: readonly [number, number, number]
  moonColor?: string
  /* 月影随晨光退场的权重 */
  shadowWeight?: number
}) {
  const lightRef = useRef<DirectionalLight>(null)
  const direction = previewDirection ?? defaultSunDirection
  const horizontal = Math.hypot(direction[0], direction[2])
  const elevation = MathUtils.radToDeg(Math.atan2(direction[1], horizontal))
  /* 日轮保持天文高度，晨昏场景光保留方位并以 8° 为投影下限，影长最多约为物高的 7 倍 */
  const sunDirection: readonly [number, number, number] = previewDirection && !moonColor && elevation < 8
    ? [direction[0], horizontal * Math.tan(MathUtils.degToRad(8)), direction[2]]
    : direction
  const solarVisibility = Math.max(0.65, MathUtils.smoothstep(elevation, 2, 30))
  const shadowVisibility = previewDirection
    ? shadowWeight * (moonColor ? MathUtils.smoothstep(elevation, 2, 12) : solarVisibility)
    : 1
  const [scratch] = useState(
    /* 逐帧复用范围计算所需的临时对象 */
    () => ({ bounds: new Box3(), meshBounds: new Box3(), point: new Vector3() }),
  )
  const { bounds, meshBounds, point } = scratch
  useFrame(
    /* scene 提供当前可见的投影构件，只在按需绘制时更新范围 */
    ({ scene }) => {
      const light = lightRef.current
      if (!light || intensity === 0) return
      if (shadowVisibility === 0) {
        /* 贴近地平线时保留真实光向，投影已淡出，无需拟合极长的阴影视锥 */
        light.position.set(...sunDirection).add(light.target.position)
        return
      }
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
      if (bounds.isEmpty()) {
        light.target.position.set(0, 0, 0)
        light.target.updateMatrixWorld()
        light.position.set(...sunDirection)
        return
      }

      /* 将整个包围盒沿背光方向延伸到地表，兼容上午与下午相反的水平偏移 */
      const groundY = Math.min(0, bounds.min.y)
      const height = bounds.max.y - groundY
      const [dx, dy, dz] = sunDirection
      const offsetX = -height * dx / dy
      const offsetZ = -height * dz / dy
      bounds.min.x += Math.min(0, offsetX)
      bounds.max.x += Math.max(0, offsetX)
      bounds.min.z += Math.min(0, offsetZ)
      bounds.max.z += Math.max(0, offsetZ)
      bounds.min.y = groundY
      const radius = Math.max(2, bounds.getSize(point).length() / 2 + 1)
      bounds.getCenter(light.target.position)
      light.target.updateMatrixWorld()
      light.position.set(...sunDirection).setLength(radius * 2).add(light.target.position)
      const camera = light.shadow.camera
      /* PCF 半径以纹素计，将晨昏额外的柔化宽度限制在约 5 厘米内，避免远处构件放大近景模糊 */
      const texelWidth = 2 * radius / light.shadow.mapSize.x
      light.shadow.radius = 1 + (1 - shadowVisibility) * Math.min(9, 0.05 / texelWidth)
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
      color={moonColor}
      castShadow={intensity > 0 && shadowVisibility > 0}
      shadow-intensity={previewDirection ? 0.75 * shadowVisibility : 1}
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
  refreshHover,
}: Pick<
  ViewerProps,
  'referenceOrigin' | 'referenceRotation' | 'navigation' | 'navigationBlocked'
> & { refreshHover: () => void }) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null)
  const previousViewportSize = useRef<RootState['size'] | null>(null)
  useFrame(
    /* size 改变后的首帧使用已更新的相机宽高比重算静止指针的交点 */
    ({ size }) => {
      if (previousViewportSize.current === size) return
      previousViewportSize.current = size
      refreshHover()
    },
  )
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
        onChange={
          /* 相机更新后同步取景与悬停交点 */
          () => {
            if (navigation) publishNavigation()
            refreshHover()
          }
        }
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
  const sunDirection = sky?.sunDirection ?? defaultSunDirection
  const night = sky?.night
  /* 太阳降到地平线下后保留一段有方向感的漫射天光，随暮光带连续衰减 */
  const twilight = MathUtils.smoothstep(sunDirection[1], -0.40, -0.015)
  /* 地平线两侧持续保留补光，近地平线的日月直射分别按各自高度渐变 */
  const daylight = night ? MathUtils.smoothstep(sunDirection[1], -0.18, 0.18) : 1
  /* 太阳中心低于地平线约 3° 时余光投影消失，日出日落端点仍有斜照 */
  const horizonFade = MathUtils.smoothstep(sunDirection[1], -0.052, 0.012)
  const sunlight = sky?.sunDirection
    ? horizonFade * MathUtils.lerp(0.8, 1, MathUtils.smoothstep(sunDirection[1], 0, 0.22))
    : Number(sunDirection[1] > 0)
  const moonIntensity = night ? 0.80 * night.fraction * MathUtils.smoothstep(night.direction[1], 0, 0.16)
    * (1 - daylight) * (1 - cover) : 0
  /* 朝上表面从月光获得的照明抵扣同色天光，日出后补光平稳交给日光 */
  const skyFill = Math.max(0, (0.36 + 0.24 * twilight) * (1 - daylight)
    - moonIntensity * Math.max(0, night?.direction[1] ?? 0))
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
      let pointerEvents: ReturnType<typeof createScenePointerEvents> | undefined
      const shortClicks = trackShortClicks(
        /* 主指针离开或取消时收起预览 */
        () => {
          pointerEvents?.forgetHover()
          optionsRef.current.planPointer?.onMove(null)
        },
      )
      return {
        handlers: shortClicks.handlers,
        /* 工作范围变化后清除上一范围的输入 */
        reset() {
          shortClicks.reset()
          pointerEvents?.forgetHover()
        },
        /* 通知输入层更新悬停光标 */
        refreshHover() {
          pointerEvents?.refreshHover()
        },
        /* store 持有当前画布的相机和拾取状态 */
        events(store: RootStore) {
          pointerEvents = createScenePointerEvents(
            store,
            /* 在事件到来时读取最新参考面和回调 */
            () => optionsRef.current,
            shortClicks.acceptClick,
          )
          return pointerEvents.events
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
      {sky ? <CloudSky cover={cover} sunDirection={sunDirection} night={night} /> : <color attach="background" args={['#edf1f4']} />}
      {/* 构件材质的基础环境光 */}
      <ambientLight intensity={MathUtils.lerp(0.22, 0.7 + 0.8 * cover, daylight)} />
      {/* 夜晚的天空散射偏向朝上的表面，日月均未升起时也能分辨构件轮廓 */}
      {night && <hemisphereLight color={night.moonColor} groundColor={night.horizon}
        intensity={skyFill} />}
      {/* 月光随月升、月相和云量变化，在日光减弱时逐步显现 */}
      {night && <ViewportLight sunDirection={night.direction} moonColor={night.moonColor}
        intensity={moonIntensity} shadowWeight={1 - MathUtils.smoothstep(sunDirection[1], -0.12, -0.052)} />}
      {/* 用侧上方的光线区分构件的各个表面 */}
      <ViewportLight intensity={sunlight * 2 * (1 - cover)} sunDirection={sky?.sunDirection} />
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
        refreshHover={sceneInput.refreshHover}
        referenceOrigin={referenceOrigin}
        referenceRotation={referenceRotation}
        navigation={navigation}
        navigationBlocked={navigationBlocked}
      />
    </Canvas>
  )
}
