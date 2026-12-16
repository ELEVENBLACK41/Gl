/** 在构件局部空间绘制拓扑组件，通过可见表面和屏幕距离分派命中 */
/* 最后修改时间：2026-12-16；Edit By 性感蟑螂-Sliye */

import { Line } from '@react-three/drei/core/Line'
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import {
  BufferAttribute,
  BufferGeometry,
  type Group,
  type Intersection,
  Matrix4,
  type Raycaster,
} from 'three'
import { MeshGizmo } from './mesh-gizmo'
import { buildMeshMarkers, type MeshProps, pickComponent } from './mesh-picking'
import { useFaceExtrusion } from './use-face-extrusion'

const markerOrigin = new Float32Array(3)

/* positions 是点或三角形的坐标，几何释放时必须仍持有位置属性，才能一并释放 GPU 缓冲 */
function MarkerGeometry({ positions }: { positions: Float32Array }) {
  const geometry = useMemo(
    /* 直接在几何上安装属性，避免子元素先解除绑定 */
    () => new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)),
    [positions],
  )
  useEffect(
    /* 只清理当前标记，不影响拖动捕获和本体几何 */
    () => () => geometry.dispose(),
    [geometry],
  )
  return <primitive object={geometry} attach="geometry" />
}

/* 辅助图形只参与深度绘制，拾取统一交给局部根 */
function ignorePick() {}

/* geometry 和 faceAt 共用正式三角化，提取 id 对应的全部三角形 */
function facePositions({ geometry, faceAt }: MeshProps, id: string) {
  const position = geometry.getAttribute('position')
  const result: number[] = []
  for (let i = 0; i < position.count; i += 3) {
    if (faceAt(geometry, i / 3) !== id) continue
    for (let j = i; j < i + 3; j++)
      result.push(position.getX(j), position.getY(j), position.getZ(j))
  }
  return new Float32Array(result)
}

/* props 提供当前正式网格、显示原点、真实拓扑及编辑会话的只读选择 */
export function MeshComponents(props: MeshProps) {
  const { origin, selection } = props
  const { topology, mode, selected, hovered, colors } = selection
  const root = useRef<Group>(null)
  useFaceExtrusion(root, props)
  const scene = useThree(/* 使用当前画布的正式表面判断遮挡 */ (state) => state.scene)
  const size = useThree(/* 拾取半径按 CSS 像素计算 */ (state) => state.size)
  const previousView = useMemo(
    /* 记录上一帧视图投影，仅在相机变化时重算悬停 */ () => new Matrix4(),
    [],
  )
  const current = useMemo(/* 复用当前视图投影矩阵 */ () => new Matrix4(), [])
  useFrame(
    /* 取景改变后，复用 R3F 保存的指针重新命中，避免静止光标残留旧组件 */
    ({ camera, events, gl }) => {
      camera.updateMatrixWorld()
      current.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      if (previousView.equals(current)) return
      previousView.copy(current)
      if (gl.domElement.matches(':hover')) events.update?.()
    },
  )
  const { vertices, edges, points, segments } = useMemo(
    /* 只遍历真实拓扑边，组件坐标与本体共用显示原点 */
    () => buildMeshMarkers(topology, origin),
    [topology, origin],
  )
  const selectedFace = useMemo(
    /* 选中面仅在 ID 或正式几何变化时提取，悬停其他面不重建已选缓冲 */
    () => (mode === 'face' && selected ? facePositions(props, selected) : null),
    [mode, selected, props.geometry, props.faceAt],
  )
  const components =
    mode === 'vertex' ? topology.vertices : mode === 'edge' ? topology.edges : topology.faces

  /* ray 对应视口指针，hits 接收最多一个已经过遮挡过滤的组件 */
  function pick(ray: Raycaster, hits: Intersection[]) {
    const group = root.current
    if (!group || !ray.camera || selection.gizmo?.active || selection.extrusion) return
    pickComponent(ray, hits, group, scene, size, props, vertices, edges)
  }

  /* event 的 index 只在本次命中使用，会话保存真实拓扑 ID */
  function click(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    selection.select(components[event.index!]?.id ?? null)
  }
  /* event 为当前组件命中，相机拖动期间清空悬停 */
  function hover(event: ThreeEvent<PointerEvent>) {
    event.stopPropagation()
    selection.hover(event.buttons ? null : (components[event.index!]?.id ?? null))
  }
  /* 只清除三维来源的悬停 */
  function leave() {
    selection.hover(null)
  }

  /* id 指向悬停或选中的组件，color 区分两种状态 */
  function highlight(id: string, color: string) {
    const index = components.findIndex(/* item 与当前模式对应 */ (item) => item.id === id)
    if (index < 0) return null
    if (mode === 'edge')
      return (
        /* 突出实际边段 */
        <Line
          points={edges[index]!}
          lineWidth={4}
          color={color}
          raycast={ignorePick}
          toneMapped={false}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
        />
      )
    if (mode === 'vertex')
      return (
        /* 用固定像素点标记角点 */
        <points position={vertices[index]} raycast={ignorePick}>
          {/* 选中或悬停顶点共用局部零点 */}
          <MarkerGeometry positions={markerOrigin} />
          <pointsMaterial
            color={color}
            size={11}
            sizeAttenuation={false}
            depthWrite={false}
            toneMapped={false}
          />
        </points>
      )
    return (
      /* 共面的三角形统一使用真实面环的反馈 */
      <mesh raycast={ignorePick}>
        {/* 面高亮沿用当前本体的三角形映射 */}
        <MarkerGeometry
          positions={id === selected && selectedFace ? selectedFace : facePositions(props, id)}
        />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.62}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
          toneMapped={false}
        />
      </mesh>
    )
  }

  return (
    <group
      position={origin}
      ref={root}
      raycast={pick}
      onClick={click}
      onPointerMove={hover}
      onPointerOut={leave}
    >
      {/* 仅绘制真实边，深度测试保留前景遮挡 */}
      <Line
        segments
        points={segments}
        lineWidth={1.5}
        color={colors.base}
        raycast={ignorePick}
        toneMapped={false}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
      />
      {mode === 'vertex' && (
        /* 角点标记按像素显示 */
        <points raycast={ignorePick}>
          {/* 全部拓扑顶点 */}
          <MarkerGeometry positions={points} />
          <pointsMaterial
            size={7}
            sizeAttenuation={false}
            color={colors.base}
            toneMapped={false}
            depthWrite={false}
          />
        </points>
      )}
      {hovered && hovered !== selected && highlight(hovered, colors.hover)}
      {selected && highlight(selected, colors.selected)}
      {/* 活动层已选组件的局部移动手柄 */}
      {selected && selection.gizmo && (
        <MeshGizmo key={`${mode}:${selected}`} gizmo={selection.gizmo} origin={origin} />
      )}
    </group>
  )
}
