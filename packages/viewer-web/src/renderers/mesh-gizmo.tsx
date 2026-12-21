/** 在当前组件的局部锚点绘制世界尺寸固定的三轴、平面、旋转弧和缩放点 */
/* 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye */

import { createPortal, type ThreeEvent, useFrame, useThree } from '@react-three/fiber'
import { memo, useRef, useState } from 'react'
import { DoubleSide, type Group, Vector3 } from 'three'
import { createAxisDrag } from '../canvas/axis-drag'
import { createPlaneDrag } from '../canvas/plane-drag'
import { createRotationDrag } from '../canvas/rotation-drag'
import { usePointerDrag } from '../interaction/use-pointer-drag'
import type { MeshMoveDrag, MeshSelection } from './mesh-picking'

type Gizmo = NonNullable<MeshSelection['gizmo']>
/* 采用 Pascal Block 的一半世界尺寸，绘制、悬停和菜单留白共用比例 */
const gizmoScale = 0.5
export const gizmoLength = 0.7 * gizmoScale
const radius = 0.022 * gizmoScale
const scalePosition = gizmoLength * 1.2
const scaleRadius = radius * 1.3
export const gizmoReach = scalePosition + scaleRadius
const halfPi = Math.PI / 2
const arcStart = Math.PI / 15
const arcLength = halfPi - 2 * arcStart
const arcRadius = 0.455 * gizmoScale
const offset = 0.175 * gizmoScale
const planeSize = 0.14 * gizmoScale
/* 箭头默认沿 Y，平面和圆弧由 XY 正象限转到各法向对应的正象限 */
const handles = [
  { axis: 'x', rotation: [0, 0, -halfPi], center: [0, offset, offset], tilt: [0, -halfPi, 0] },
  { axis: 'y', rotation: [0, 0, 0], center: [offset, 0, offset], tilt: [halfPi, 0, 0] },
  { axis: 'z', rotation: [halfPi, 0, 0], center: [offset, offset, 0], tilt: [0, 0, 0] },
] as const
const material = { depthTest: false, depthWrite: false, transparent: true, toneMapped: false }

/* axis 为当前颜色组。边面保留整套手柄，单点按 translationOnly 和 constraints 限制平移 */
export function meshMoveConstraints(
  axis: 'x' | 'y' | 'z',
  translationOnly?: Gizmo['translationOnly'],
  constraints?: Gizmo['constraints'],
) {
  const plane = axis === 'x' ? 'yz' : axis === 'y' ? 'xz' : 'xy'
  const axes = translationOnly
  const available =
    !axes ||
    (constraints?.planes[plane] ??
      (axis === 'x' ? axes.y && axes.z : axis === 'y' ? axes.x && axes.z : axes.x && axes.y))
  return {
    move: !axes || axes[axis] ? axis : undefined,
    plane: available ? plane : undefined,
    rotate: translationOnly ? undefined : (`rotate-${axis}` as const),
    scale: translationOnly ? undefined : (`scale-${axis}` as const),
  } as const
}

/* 手柄同层，悬停和按下都取射线最先碰到的热区 */
function firstHandle(event: ThreeEvent<PointerEvent>) {
  return event.intersections[0]?.object
}

/* 可见几何不参与命中，单独放宽细杆和弧线的悬停范围 */
function ignorePick() {}

/* pivot 继承正式变换，group 位于场景根部，不额外抵消相机距离与缩放 */
export function updateGizmoTransform(pivot: Group, group: Group) {
  pivot.updateWorldMatrix(true, false)
  pivot.matrixWorld.decompose(group.position, group.quaternion, group.scale)
}

/* gizmo 给出正式局部锚点和主题，origin 是父组已施加的显示补偿 */
export function MeshGizmo({ gizmo, origin }: { gizmo: Gizmo; origin: Vector3 }) {
  const scene = useThree(/* 手柄几何不进入正式构件的菜单包围盒 */ (state) => state.scene)
  const pivot = useRef<Group>(null)
  const root = useRef<Group>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const { anchor, colors, active } = gizmo
  const canvas = useThree(/* 原生画布负责跨视口边界的捕获 */ (state) => state.gl.domElement)
  const startPointerDrag = usePointerDrag()
  useFrame(
    /* 锚点随节点和楼层变换更新，尺寸由相机自然投影 */
    () => {
      if (root.current && pivot.current) updateGizmoTransform(pivot.current, root.current)
    },
  )

  /* event 由独立热区命中，三类变换共用主指针捕获和取消入口 */
  function press(event: ThreeEvent<PointerEvent>) {
    const constraint: MeshMoveDrag['constraint'] = event.object.userData.handle
    if (!constraint || active || firstHandle(event) !== event.object || !pivot.current) return
    /* 与绘制共用已补偿的局部锚点，固定楼层和节点的组合变换 */
    const anchor = pivot.current
    anchor.updateWorldMatrix(true, false)
    const input = [
      anchor.matrixWorld,
      event.camera,
      canvas.getBoundingClientRect(),
      event.nativeEvent,
    ] as const
    const rotating = constraint.startsWith('rotate-')
    const axis = rotating || constraint.startsWith('scale-') ? constraint.slice(-1) : constraint
    const axisDrag =
      !rotating && (axis === 'x' || axis === 'y' || axis === 'z')
        ? createAxisDrag(axis, ...input, constraint.startsWith('scale-') ? 'scale' : 'distance')
        : undefined
    const projection =
      constraint === 'xy' || constraint === 'xz' || constraint === 'yz'
        ? createPlaneDrag(constraint, ...input)
        : rotating && (axis === 'x' || axis === 'y' || axis === 'z')
          ? createRotationDrag(axis, ...input)
          : axisDrag
    let drag: MeshMoveDrag
    const accepted = startPointerDrag(event.nativeEvent, canvas, {
      sessionHandlesEscape: true,
      /* cancel 交由编辑会话统一处理 Esc、清选和切换工具 */
      onStart(cancel) {
        drag = {
          constraint,
          scaleLength: constraint.startsWith('scale-') ? gizmoLength : undefined,
          pointerId: event.nativeEvent.pointerId,
          initialParameter: axisDrag?.initialParameter,
          cancel,
        }
        return gizmo.start(drag, projection?.measure(event.nativeEvent), event.nativeEvent.altKey)
      },
      /* pointer 为捕获到的原生指针，无效投影也要覆盖上一帧反馈 */
      onMove(pointer) {
        if (projection) gizmo.update(drag, projection.measure(pointer), pointer.altKey)
      },
      /* pointer 为空表示取消，松手位置独立复算，不复用最后一帧 */
      onEnd(pointer) {
        gizmo.end(
          drag,
          pointer && projection ? projection.measure(pointer) : null,
          !!pointer?.altKey,
        )
      },
    })
    if (!accepted) return
    setHovered(null)
    event.stopPropagation()
    event.nativeEvent.stopImmediatePropagation()
  }

  /* event 只标识最近的手柄热区，拖动相机时清除反馈 */
  function hover(event: ThreeEvent<PointerEvent>) {
    if (active) return
    /* 与按下共用优先级，继续让组件接收移动事件 */
    if (firstHandle(event) === event.object)
      setHovered(event.buttons ? null : event.object.userData.handle)
  }

  /* 离开手柄后恢复主题轴色 */
  function leave() {
    setHovered(null)
  }

  return (
    <>
      {/* 锚点只扣除一次显示偏移 */}
      <group ref={pivot} position={new Vector3(...anchor).sub(origin)} />
      {/* 与正式实体隔离，悬停不改变点边面选择 */}
      {createPortal(
        <group ref={root} onPointerDown={press} onPointerMove={hover} onPointerOut={leave}>
          {/* 拖动只移动锚点，边面手柄的形状和热区无需随坐标更新 */}
          <GizmoHandles
            active={active}
            hovered={hovered}
            colors={colors}
            translationOnly={gizmo.translationOnly}
            constraints={gizmo.translationOnly ? gizmo.constraints : undefined}
          />
        </group>,
        scene,
        /* 共面时先分发手柄悬停，再交给普通组件拾取 */
        { events: { priority: 2 } },
      )}
    </>
  )
}

const GizmoHandles = memo(
  /** active、hovered 与 colors 决定轴色，只有顶点模式按方向约束裁剪手柄 */
  function GizmoHandles({
    active,
    hovered,
    colors,
    translationOnly,
    constraints,
  }: Pick<Gizmo, 'active' | 'colors' | 'translationOnly' | 'constraints'> & {
    hovered: string | null
  }) {
    return (
      <>
        {handles.map(
          /* axis 为轴向和颜色索引，rotation 定向箭头，tilt 定向平面和圆弧 */
          ({ axis, rotation, center, tilt }) => {
            const { move, plane, rotate, scale } = meshMoveConstraints(
              axis,
              translationOnly,
              constraints,
            )
            if (!move && !plane && !rotate && !scale) return null
            /* handle 区分同一轴上的不同操作，只有当前命中的部件高亮 */
            function color(handle: MeshMoveDrag['constraint']) {
              if (active === handle) return colors.active
              return !active && hovered === handle ? colors.hover : colors[axis]
            }
            return (
              <group key={axis} renderOrder={1000}>
                {/* 轴杆、箭头和独立缩放点 */}
                {(move || scale) && (
                  <group rotation={rotation} renderOrder={1000}>
                    {move && (
                      <>
                        <mesh position={[0, gizmoLength * 0.4, 0]} raycast={ignorePick}>
                          <cylinderGeometry
                            args={[radius * 0.35, radius * 0.35, gizmoLength * 0.8, 12]}
                          />
                          <meshBasicMaterial {...material} color={color(move)} />
                        </mesh>
                        <mesh position={[0, gizmoLength * 0.9, 0]} raycast={ignorePick}>
                          <coneGeometry args={[radius * 1.6, gizmoLength * 0.2, 24]} />
                          <meshBasicMaterial {...material} color={color(move)} />
                        </mesh>
                        {/* 轴向悬停热区 */}
                        <mesh position={[0, gizmoLength / 2, 0]} userData={{ handle: move }}>
                          <cylinderGeometry args={[radius * 3, radius * 3, gizmoLength, 12]} />
                          <meshBasicMaterial visible={false} />
                        </mesh>
                      </>
                    )}
                    {/* 缩放点与独立热区 */}
                    {scale && (
                      <>
                        <mesh position={[0, scalePosition, 0]} raycast={ignorePick}>
                          <sphereGeometry args={[scaleRadius, 20, 16]} />
                          <meshBasicMaterial {...material} color={color(scale)} />
                        </mesh>
                        <mesh position={[0, scalePosition, 0]} userData={{ handle: scale }}>
                          <sphereGeometry args={[radius * 3.2, 12, 8]} />
                          <meshBasicMaterial visible={false} />
                        </mesh>
                      </>
                    )}
                  </group>
                )}
                {/* 正象限内的平面柄及热区 */}
                {plane && (
                  <>
                    <mesh position={center} rotation={tilt} raycast={ignorePick}>
                      <planeGeometry args={[planeSize, planeSize]} />
                      <meshBasicMaterial {...material} side={DoubleSide} color={color(plane)} />
                    </mesh>
                    <mesh position={center} rotation={tilt} userData={{ handle: plane }}>
                      <planeGeometry args={[planeSize * 1.1, planeSize * 1.1]} />
                      <meshBasicMaterial visible={false} side={DoubleSide} />
                    </mesh>
                  </>
                )}
                {/* 旋转弧的两端各与相邻轴留出 12 度 */}
                {rotate && (
                  <group rotation={tilt} renderOrder={1000}>
                    <mesh rotation={[0, 0, arcStart]} raycast={ignorePick}>
                      <torusGeometry args={[arcRadius, radius * 0.35, 8, 40, arcLength]} />
                      <meshBasicMaterial {...material} color={color(rotate)} />
                    </mesh>
                    <mesh rotation={[0, 0, arcStart]} userData={{ handle: rotate }}>
                      <torusGeometry args={[arcRadius, radius * 1.5, 8, 40, arcLength]} />
                      <meshBasicMaterial visible={false} />
                    </mesh>
                  </group>
                )}
              </group>
            )
          },
        )}
      </>
    )
  },
)
