/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

"use client";

import {
  BuildingNodeSchema,
  LevelNodeSchema,
  SiteNodeSchema,
} from "@gl/architecture/schema";
import { createSceneStore } from "@gl/core";
import type { SceneDocument } from "@gl/core/schema";
import {
  type BoundaryDraft,
  EditorSidebar,
  SiteBoundaryEditor,
} from "@gl/editor-web";
import { type PlanPoint, Viewer } from "@gl/viewer-web";
import { useState, useSyncExternalStore } from "react";
import { createEditorSceneRegistry } from "@/lib/scene-registry";
import { SiteDisplay } from "./site-display";

/* 校验拖动草稿 points 是否满足场地节点的边界字段约束 */
function isSiteBoundaryValid(points: readonly PlanPoint[]) {
  return SiteNodeSchema.shape.boundary.safeParse(points).success;
}

/* 用 boundary 或有效草稿绘制场地，编辑工具通过 onCommit 提交确认的坐标 */
function EditableSite({
  boundary,
  onCommit,
}: {
  boundary: readonly PlanPoint[];
  onCommit: (points: readonly PlanPoint[]) => void;
}) {
  const [draft, setDraft] = useState<BoundaryDraft | null>(null);

  return (
    <>
      {/* 默认场地的颜色 */}
      <SiteDisplay boundary={draft?.valid ? draft.points : boundary} />
      {/* 调整默认场地的工具 */}
      <SiteBoundaryEditor
        boundary={boundary}
        draft={draft}
        isBoundaryValid={isSiteBoundaryValid}
        onDraftChange={setDraft}
        onCommit={onCommit}
      />
    </>
  );
}

/* 用 initialDocument 初始化独立会话，以首层坐标为参考从正前方查看场地 */
export function EditorSession({
  initialDocument,
}: {
  initialDocument: SceneDocument;
}) {
  const [sceneStore] = useState(
    /* 仅在会话挂载时创建 Store 和节点注册表 */
    () => createSceneStore(initialDocument, createEditorSceneRegistry()),
  );
  const { nodes } = useSyncExternalStore(
    sceneStore.subscribe,
    sceneStore.getState,
    sceneStore.getInitialState,
  );

  const activeLevel = LevelNodeSchema.parse(
    Object.values(nodes).find(
      /* 从默认场景的节点中定位首层 node */
      (node) => node.type === LevelNodeSchema.shape.type.value,
    ),
  );
  const building = BuildingNodeSchema.parse(nodes[activeLevel.parentId]);
  const site = SiteNodeSchema.parse(nodes[building.parentId]);
  const [x, y, z] = building.position;

  /* 将编辑工具确认的 points 作为场地节点参数提交给正式文档 */
  function commitSiteBoundary(points: readonly PlanPoint[]) {
    sceneStore.updateNode(site.id, { boundary: points });
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-1">
      {/* 侧边栏 */}
      <EditorSidebar />
      <Viewer
        referenceOrigin={[x, y + activeLevel.elevation, z]}
        referenceRotation={building.rotation}
        cameraOffset={[0, 20, 14]}
        groundColor="#e7ece8"
      >
        {/* 默认场地 */}
        {site.boundary && (
          <EditableSite
            key={site.id}
            boundary={site.boundary}
            onCommit={commitSiteBoundary}
          />
        )}
      </Viewer>
    </div>
  );
}
