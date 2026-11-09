/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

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
import { type PlanPoint, Viewer } from '@gl/viewer-web'
import { useState, useSyncExternalStore } from 'react'
import { createEditorSceneRegistry } from '@/lib/scene-registry'
import { SiteDisplay } from './site-display'

/* 校验拖动草稿 points 是否满足场地节点的边界字段约束 */
function isSiteBoundaryValid(points: readonly PlanPoint[]) {
  return SiteNodeSchema.shape.boundary.safeParse(points).success
}

/*
 * 将 boundary 和拖动草稿同时交给二维、三维视口，onCommit 提交确认坐标
 * referenceOrigin 和 referenceRotation 是三维网格的楼层参考
 * 2D 3D的内容交给EditorViewports，plan里面SitePlanView的是2D内容，
 * scene里面是3D内容，Viewer是3D的画布，里面有SiteDisplay和SiteBoundaryEditor
 */
function EditableSite({
  boundary,
  onCommit,
  referenceOrigin,
  referenceRotation,
}: {
  boundary: readonly PlanPoint[] | undefined
  onCommit: (points: readonly PlanPoint[]) => void
  referenceOrigin: [number, number, number]
  referenceRotation: number
}) {
  const drag = useSiteBoundaryDrag(boundary, isSiteBoundaryValid, onCommit)

  return (
    <EditorViewports
      isEditing={drag.draft !== null}
      plan={<SitePlanView boundary={boundary} drag={drag} />}  
      scene={
        <Viewer
          referenceOrigin={referenceOrigin}
          referenceRotation={referenceRotation}
          cameraOffset={[0, 20, 14]}
          groundColor="#e7ece8"
        >
          {boundary && (
            <>
              {/* 默认的场地区域 */}
              <SiteDisplay boundary={drag.draft?.valid ? drag.draft.points : boundary} />
              {/* 这个是四个角的点位 */}
              <SiteBoundaryEditor boundary={boundary} drag={drag} />
            </>
          )}
        </Viewer>
      }
    />
  )
}

/* 用 initialDocument 初始化独立会话，以首层坐标为参考从正前方查看场地 */
export function EditorSession({ initialDocument }: { initialDocument: SceneDocument }) {
  const [sceneStore] = useState(
    /* 仅在会话挂载时创建 Store 和节点注册表 */
    () => createSceneStore(initialDocument, createEditorSceneRegistry()),
  )
  const { nodes } = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  )

  const activeLevel = LevelNodeSchema.parse(
    Object.values(nodes).find(
      /* 从默认场景的节点中定位首层 node */
      (node) => node.type === LevelNodeSchema.shape.type.value,
    ),
  )
  const building = BuildingNodeSchema.parse(nodes[activeLevel.parentId])
  const site = SiteNodeSchema.parse(nodes[building.parentId])
  const [x, y, z] = building.position

  /* 将编辑工具确认的 points 作为场地节点参数提交给正式文档 */
  function commitSiteBoundary(points: readonly PlanPoint[]) {
    sceneStore.updateNode(site.id, { boundary: points })
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-1">
      {/* 侧边栏 */}
      <EditorSidebar />
      <EditableSite
        key={site.id}
        boundary={site.boundary}
        onCommit={commitSiteBoundary}
        referenceOrigin={[x, y + activeLevel.elevation, z]}
        referenceRotation={building.rotation}
      />
    </div>
  )
}
