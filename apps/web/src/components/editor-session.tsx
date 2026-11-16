/* 最后修改时间：2026-11-16；Edit By 性感蟑螂-Sliye */

'use client'

import { BuildingNodeSchema, LevelNodeSchema, SiteNodeSchema } from '@gl/architecture/schema'
import { createSceneStore } from '@gl/core'
import type { SceneDocument } from '@gl/core/schema'
import {
  EditorSidebar,
  EditorViewports,
  SiteBoundaryEditor,
  SitePlanView,
  useSiteBoundaryDrag,
} from '@gl/editor-web'
import { createBoxNode } from '@gl/nodes/box'
import { BoxIcon } from '@gl/ui-web'
import { Button } from '@gl/ui-web/components/button'
import { type PlanPoint, type PlanReference, SceneRenderer, Viewer } from '@gl/viewer-web'
import { type ReactNode, useState, useSyncExternalStore } from 'react'
import { useSitePalette } from '@/hooks/use-site-palette'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { sceneRenderers } from '@/lib/scene-renderers'
import { SiteDisplay } from './site-display'

const siteReference: PlanReference = { origin: [0, 0, 0], rotation: 0 }

/* 校验拖动草稿 points 是否满足场地节点的边界字段约束 */
function isSiteBoundaryValid(points: readonly PlanPoint[]) {
  return SiteNodeSchema.shape.boundary.safeParse(points).success
}

/*
 * 将 boundary 和拖动草稿同时交给二维、三维视口，onCommit 校对正式点列后提交确认坐标
 * referenceOrigin 和 referenceRotation 是三维网格的楼层参考
 * levelContents 是按同一楼层参考绘制的构件内容
 * 2D 3D的内容交给EditorViewports，plan里面SitePlanView的是2D内容，
 * scene里面是3D内容，Viewer是3D的画布，里面有SiteDisplay和SiteBoundaryEditor
 */
function EditableSite({
  boundary,
  onCommit,
  referenceOrigin,
  referenceRotation,
  levelContents,
}: {
  boundary: readonly PlanPoint[] | undefined
  onCommit: (points: readonly PlanPoint[], previousBoundary: readonly PlanPoint[]) => boolean
  referenceOrigin: [number, number, number]
  referenceRotation: number
  levelContents: ReactNode
}) {
  const drag = useSiteBoundaryDrag(boundary, isSiteBoundaryValid, onCommit)
  const palette = useSitePalette()

  /* 主键 event 未命中三维边或角点时，同步清除两侧的选中边 */
  function clearSelection(event: MouseEvent) {
    if (event.button === 0) drag.selectEdge(null)
  }

  return (
    <>
      {/* 编辑器主视口，负责排布二维和三维内容 */}
      <EditorViewports
        isEditing={drag.draft !== null}
        plan={
          <>
            {/* 场地平面图，共享选边和角点草稿 */}
            <SitePlanView boundary={boundary} drag={drag} />
          </>
        }
        scene={
          <>
            {/* 三维画布，使用楼层参考定位相机与网格 */}
            <Viewer
              referenceOrigin={referenceOrigin}
              referenceRotation={referenceRotation}
              cameraOffset={[0, 20, 14]}
              groundColor="#e7ece8"
              onPointerMissed={clearSelection}
            >
              {boundary && palette && (
                <>
                  {/* 默认的场地区域 */}
                  <SiteDisplay
                    boundary={drag.draft?.valid ? drag.draft.points : boundary}
                    reference={siteReference}
                    palette={palette}
                  />
                  {/* 场地边界的三维拾取、端点和中点手柄 */}
                  <SiteBoundaryEditor
                    reference={siteReference}
                    selectionColor={palette.selectionColor}
                    invalidColor={palette.invalidColor}
                    drag={drag}
                  />
                </>
              )}
              {/* 将楼层局部坐标中的构件放入三维场景 */}
              <group position={referenceOrigin} rotation={[0, referenceRotation, 0]}>
                {levelContents}
              </group>
            </Viewer>
          </>
        }
      />
    </>
  )
}

/* 用 initialDocument 初始化独立会话，以首层坐标为参考从正前方查看场地 */
export function EditorSession({ initialDocument }: { initialDocument: SceneDocument }) {
  const [sceneStore] = useState(
    /* 仅在会话挂载时创建 Store 和节点注册表 */
    () => createSceneStore(initialDocument, createEditorSceneRegistry()),
  )
  const [boxError, setBoxError] = useState<string | null>(null)
  const { nodes } = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const sceneNodes = Object.values(nodes)
  const activeLevel = LevelNodeSchema.parse(
    sceneNodes.find(
      /* 从默认场景的节点中定位首层 node */
      (node) => node.type === LevelNodeSchema.shape.type.value,
    ),
  )
  const building = BuildingNodeSchema.parse(nodes[activeLevel.parentId])
  const site = SiteNodeSchema.parse(nodes[building.parentId])
  const [x, y, z] = building.position
  const levelNodes = sceneNodes.filter(
    /* 当前楼层直接管理的构件使用楼层局部坐标 */
    (node) => node.parentId === activeLevel.id,
  )

  /* 将方盒放在当前楼层的局部原点，由场景 Store 校验后提交 */
  function addBox() {
    const result = sceneStore.addNode(createBoxNode({ parentId: activeLevel.id }))
    setBoxError(result.success ? null : '无法在当前楼层放置 Box')
  }

  /* 对比 previousBoundary 和当前场地，防止把过时手势的 points 写入新轮廓 */
  function commitSiteBoundary(
    points: readonly PlanPoint[],
    previousBoundary: readonly PlanPoint[],
  ) {
    const current = SiteNodeSchema.safeParse(sceneStore.getState().nodes[site.id])
    const currentBoundary = current.success ? current.data.boundary : undefined
    if (currentBoundary?.length !== previousBoundary.length) return false
    const matches = currentBoundary.every(
      /* 将当前的 [x, z] 与手势开始时相同 index 的坐标比较 */
      ([x, z], index) => {
        const previous = previousBoundary[index]
        return previous?.[0] === x && previous[1] === z
      },
    )
    return matches && sceneStore.updateNode(site.id, { boundary: points })
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-1">
      {/* 侧边栏 */}
      <EditorSidebar>
        <h3 className="mb-2 text-xs font-medium text-muted-foreground">Primitives</h3>
        {/* 放置默认方盒的构件卡片 */}
        <Button
          type="button"
          variant="secondary"
          aria-label="放置 Box"
          className="size-20 cursor-pointer flex-col gap-2 rounded-xl p-2 shadow-none hover:bg-primary/10 [&_svg]:size-7"
          onClick={addBox}
        >
          {/* 方盒的等轴图标 */}
          <BoxIcon aria-hidden="true" />
          <span className="text-xs">Box</span>
        </Button>
        {boxError && (
          <p role="alert" className="mt-2 text-xs text-destructive">
            {boxError}
          </p>
        )}
      </EditorSidebar>
      {/* 当前场地的双视口编辑会话 */}
      <EditableSite
        key={site.id}
        boundary={site.boundary}
        onCommit={commitSiteBoundary}
        referenceOrigin={[x, y + activeLevel.elevation, z]}
        referenceRotation={building.rotation}
        levelContents={
          <>
            {/* 根据宿主注册的组件绘制正式文档中的构件 */}
            <SceneRenderer nodes={levelNodes} renderers={sceneRenderers} />
          </>
        }
      />
    </div>
  )
}
