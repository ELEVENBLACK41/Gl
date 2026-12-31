/** 管理三维编辑画布、相机导航与工作面输入
 * 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye
 */

'use client'

import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { Canvas, type RootState, type RootStore, useFrame, useThree } from '@react-three/fiber'
import { type ComponentRef, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { trackShortClicks } from '../interaction/short-click'
import { Scene } from '../renderers/sky'
import type { NightLighting } from '../systems/environment_sys/night-weight'
import { CameraOrientation, CameraOrientationReadout } from './camera-orientation'
import type { PlanReference } from './plan-reference'
import { createScenePointerEvents, type ScenePointerOptions } from './scene-pointer-events'
import { maxOrbitDistance, type PlanNavigation, useOrbitNavigation } from './use-orbit-navigation'
import Loader from './viewer-loader'

interface ViewerProps {
  referenceOrigin: [number, number, number]
  referenceRotation: number
  cameraOffset?: [number, number, number]
  atmosphereDate?: number
  nightLighting?: NightLighting
  cloudCoverage?: number
  shadowRadius?: number
  groundColor?: string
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
        maxDistance={maxOrbitDistance}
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

/**
 * 以 referenceOrigin 和 referenceRotation 定位观察基准，cameraOffset 指定初始相机相对参考点的偏移
 * atmosphereDate 指定天空预览的毫秒时间戳，nightLighting 提供材质共享权重和降级所需的当地时刻
 * cloudCoverage 指定 0 到 1 的云层覆盖率
 * groundColor 控制场景基准面颜色，children 由宿主提供场景内容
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
  atmosphereDate,
  nightLighting,
  cloudCoverage,
  shadowRadius,
  navigation,
  navigationBlocked,
  scopeId,
  layoutRevision,
  onPointerMissed,
  planPointer,
  children,
}: ViewerProps) {
  const [startup, setStartup] = useState<'ready' | 'error'>()
  const orientationOutput = useRef<HTMLOutputElement>(null)
  const [x, y, z] = referenceOrigin
  const [dx, dy, dz] = cameraOffset ?? [4, 3, 5]
  const [cameraOptions] = useState(
    /* Canvas 只用首次参考原点初始化相机，切层的位移交给现有轨道控制器 */
    () => {
      const position: [number, number, number] = [x + dx, y + dy, z + dz]
      return { position, fov: 45, near: 0.1, far: 1000000 }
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
  useLayoutEffect(
    /* 窗口失焦时释放三维短按并清除悬停候选，保留编辑会话的已取点 */
    () => {
      /* 读取当前工具，避免失焦时清理已退出的预览 */
      function cancelPointerInput() {
        sceneInput.reset()
        optionsRef.current.planPointer?.onMove(null)
      }

      window.addEventListener('blur', cancelPointerInput)
      /* 卸载画布时移除窗口监听 */
      return () => window.removeEventListener('blur', cancelPointerInput)
    },
    [sceneInput],
  )

  /* 使用 Canvas 的初始 size 放宽窄屏取景，保持 camera 的观察方向 */
  function frameInitialView({ camera, size }: RootState) {
    const scale = Math.max(1, size.height / size.width)
    camera.position.set(x + dx * scale, y + dy * scale, z + dz * scale)
    camera.lookAt(x, y, z)
  }

  return (
    /* 读数与所属画布共享定位范围，分屏时随视口缩放 */
    <div className="relative size-full min-h-0 min-w-0 bg-background">
      {/* R3F 画布持有相机、渲染循环与拾取状态，裁剪出屏菜单时阻止焦点滚动画布 */}
      <Canvas
        {...sceneInput.handlers}
        style={{ overflow: 'clip' }}
        events={sceneInput.events}
        className={startup ? undefined : 'invisible'}
        frameloop="demand"
        shadows="percentage"
        dpr={[1, 2]}
        camera={cameraOptions}
        onCreated={cameraOffset && !navigation ? frameInitialView : undefined}
        fallback={<p className="visible">当前浏览器无法显示三维场景，请启用 WebGL。</p>}
      >
        {/* 晴空背景使用独立于楼层的固定示例场址 */}
        {/* 大气，云 ，天空 环境组件 */}
        <Scene
          onFirstFrame={startup ? undefined : setStartup}
          date={atmosphereDate}
          nightLighting={nightLighting}
          cloudCoverage={cloudCoverage}
          shadowRadius={shadowRadius}
          groundColor={groundColor}
        />
        {/* 从当前三维相机同步方位和位置 */}
        <CameraOrientation output={orientationOutput} />
        {/* 固定环境光让构件材质在编辑时可见 */}
        {/* <ambientLight intensity={1.25} /> */}
        {/* 固定编辑补光区分构件顶面与侧面，独立于环境面板 */}
        {/* <directionalLight position={[3, 5, 2]} intensity={1.1} /> */}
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
      {/* 等待三维首帧，正常画面和基础照明画面就绪后都移除加载动画 */}
      {!startup && <Loader />}
      {startup === 'error' && (
        <p role="status" className="pointer-events-none absolute inset-x-0 top-2 text-center text-sm text-foreground">
          天空光照加载失败，已使用基础照明
        </p>
      )}
      {/* 屏幕角落的只读坐标与方位工具 */}
      <CameraOrientationReadout output={orientationOutput} />
    </div>
  )
}
