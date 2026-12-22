/** 将楼层对齐结果绘制成三维虚线、端点和米制距离标注 */
/* 最后修改时间：2026-12-22；Edit By 性感蟑螂-Sliye */
import type { FloorAlignmentGuide } from '@gl/core'
import { Line } from '@react-three/drei/core/Line'
import { PlanOverlay } from '../canvas/plan-overlay'
import { type PlanReference, planToWorld } from '../canvas/plan-reference'

const guideLift = 0.03
const markerRadius = 0.11

interface AlignmentGuideColors {
  line: string
  marker: string
}

/* 辅助线和端点只提供视觉反馈 */
function skipGuideRaycast() {}

/* 把 guide 的两端按 reference 放到楼层平面，colors 提供主题色，local 表示位于楼层组内 */
function AlignmentGuide3D({
  guide,
  reference,
  colors,
  local = false,
}: {
  guide: FloorAlignmentGuide
  reference: PlanReference
  colors: AlignmentGuideColors
  local?: boolean
}) {
  const { from, to, distance } = guide
  /* local 时父组已应用楼层变换，DOM 标注仍按世界参考投影 */
  const plane: PlanReference = local ? { origin: [0, 0, 0], rotation: 0 } : reference
  const ends = [planToWorld(plane, from, guideLift), planToWorld(plane, to, guideLift)]

  return (
    <>
      {/* 在两侧占用体的参考角点之间画米制虚线 */}
      <Line
        points={ends}
        color={colors.line}
        dashed
        dashSize={0.18}
        gapSize={0.12}
        lineWidth={0.06}
        worldUnits
        transparent
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
        renderOrder={3}
        raycast={skipGuideRaycast}
      />
      {ends.map(
        /* index 标识虚线的起点和终点，圆片沿楼层水平面放置 */
        (position, index) => (
          /* 用圆点标出构件间距的测量端点 */
          <mesh
            key={index === 0 ? 'from' : 'to'}
            position={position}
            rotation={[-Math.PI / 2, 0, 0]}
            renderOrder={4}
            raycast={skipGuideRaycast}
          >
            <circleGeometry args={[markerRadius, 24]} />
            <meshBasicMaterial
              color={colors.marker}
              transparent
              depthTest={false}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
        ),
      )}
      {/* 复用视口投影，把米制距离标注固定在虚线中点 */}
      <PlanOverlay point={[(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]} reference={reference}>
        <span
          className="rounded px-1.5 py-0.5 font-mono text-xs font-semibold whitespace-nowrap shadow-sm"
          style={{
            backgroundColor: 'var(--editor-alignment-label-bg)',
            color: 'var(--editor-alignment-label-fg)',
          }}
        >
          {distance.toFixed(2)} m
        </span>
      </PlanOverlay>
    </>
  )
}

/* 显示 guides 对应的楼层虚线、端点和距离，reference 由当前视口提供，local 表示沿用父组变换 */
export function AlignmentGuides3D({
  guides,
  reference,
  colors,
  local = false,
}: {
  guides: readonly FloorAlignmentGuide[]
  reference: PlanReference
  colors: AlignmentGuideColors
  local?: boolean
}) {
  return guides.map(
    /* 以轴保持对应辅助线的绘制和浮层实例 */
    (guide) => (
      /* 显示一个轴的对齐距离 */
      <AlignmentGuide3D
        key={guide.axis}
        guide={guide}
        local={local}
        reference={reference}
        colors={colors}
      />
    ),
  )
}
