/* 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye */
/** 组装 3D 编辑层，按楼层分派构件命中、场地手柄和工具预览 */

'use client'

import { type PlanReference, SceneRenderer, Viewer } from '@gl/viewer-web'
import type { ComponentProps, ReactNode } from 'react'
import { DrawToolCursor } from '../tools/drawing/draw-tool-cursor'
import { NodePlacementPreview } from '../tools/placement/3D-placement-preview'
import {
  type FloorHandles,
  FloorTransformHandles,
} from '../tools/placement/floor-transform-handles'
import { SiteBoundaryEditor3D } from '../tools/site/3D-site-boundary-editor'
import type { useToolSession } from '../tools/use-tool-session'

type SceneProps = ComponentProps<typeof SceneRenderer>
type BoundaryProps = ComponentProps<typeof SiteBoundaryEditor3D>

export interface LevelLayer {
  id: string
  origin: [number, number, number]
  nodes: SceneProps['nodes']
}

type Editor3DProps = Omit<ComponentProps<typeof Viewer>, 'children' | 'navigationBlocked'> & {
  levelLayers: readonly LevelLayer[]
  footprints?: SceneProps['footprints']
  renderers: SceneProps['renderers']
  selection: SceneProps['selection']
  selectionDecoration?: ReactNode
  /** 活动楼层的屏幕标注，不依赖节点被选中 */
  overlay?: ReactNode
  resizing?: boolean
  placement: ReturnType<typeof useToolSession>['placement']
  handles?: FloorHandles
  drag: BoundaryProps['drag']
  site?: { reference: PlanReference; content: ReactNode }
  palette?: {
    gridColor: string
    selectionColor: string
    invalidColor: string
    alignmentLineColor: string
    endpointColor: string
  }
  cursor?: Pick<ComponentProps<typeof DrawToolCursor>, 'source' | 'icon' | 'preview'>
}

/*
 * viewer 提供画布配置，scopeId 指定 levelLayers 中可编辑的楼层，footprints 为两侧共享的正式轮廓
 * site 和 drag 提供场地显示与共享手势，renderers 和 selection 提供构件显示与命中反馈
 * selectionDecoration 为宿主提供的活动层局部选中标记
 * resizing 在任一视口拖动侧面时冻结轨道控制器
 * cursor、placement 订阅工具会话中的候选，palette 提供主题颜色
 */
export function Editor3D({
  levelLayers,
  footprints,
  renderers,
  selection,
  selectionDecoration,
  overlay,
  resizing,
  placement,
  handles,
  drag,
  site,
  palette,
  cursor,
  ...viewer
}: Editor3DProps) {
  const reference = { origin: viewer.referenceOrigin, rotation: viewer.referenceRotation }

  return (
    /* 场地手柄拖动时锁定相机，避免投影随取景改变 */
    <Viewer
      {...viewer}
      navigationBlocked={
        drag.draft !== null ||
        !!resizing ||
        !!handles?.captured ||
        !!selection?.mesh?.gizmo?.active ||
        !!selection?.mesh?.extrusion
      }
    >
      {site && palette && (
        <>
          {site.content}
          {/* 场地边界的三维拾取、端点和中点手柄 */}
          {!selection?.mesh && (
            <SiteBoundaryEditor3D
              reference={site.reference}
              selectionColor={palette.selectionColor}
              invalidColor={palette.invalidColor}
              drag={drag}
            />
          )}
        </>
      )}
      {/* 楼层按各自标高绘制，下层模型只作空间参照 */}
      {levelLayers.map(
        /* 按楼层 ID 保留构件实例，只为活动层接入命中和移动预览 */
        (layer) => {
          const active = layer.id === viewer.scopeId
          return (
            <group key={layer.id} position={layer.origin} rotation={[0, reference.rotation, 0]}>
              {/* 使用宿主注册的三维构件显示 */}
              <SceneRenderer
                nodes={layer.nodes}
                footprints={footprints}
                renderers={renderers}
                hiddenNodeId={active ? placement.replacedNodeId : undefined}
                selection={active ? selection : undefined}
              />
              {/* 选中标记沿用本层变换，不并入构件拾取组 */}
              {active && selectionDecoration}
            </group>
          )
        },
      )}
      {overlay}
      {/* 活动工具的悬停反馈订阅楼层落点 */}
      {cursor && palette && (
        <DrawToolCursor
          {...cursor}
          reference={reference}
          gridColor={palette.gridColor}
          color={palette.alignmentLineColor}
          endpointColor={palette.endpointColor}
        />
      )}
      {/* 共享摆放预览使用楼层参考绘制构件和对齐距离 */}
      <NodePlacementPreview
        source={placement.preview}
        reference={reference}
        renderers={renderers}
        gridColor={palette?.gridColor}
        feedbackColors={palette && { valid: palette.selectionColor, invalid: palette.invalidColor }}
        alignmentColors={
          palette && { line: palette.alignmentLineColor, marker: palette.selectionColor }
        }
      />
      {/* 使用同一草稿与楼层原点显示三维手柄 */}
      {handles && (
        <FloorTransformHandles
          handles={handles}
          reference={reference}
          color={palette?.alignmentLineColor}
        />
      )}
    </Viewer>
  )
}
