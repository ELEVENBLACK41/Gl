/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

"use client";

import {
  BuildingNodeSchema,
  LevelNodeSchema,
  SiteNodeSchema,
} from "@gl/architecture/schema";
import { createSceneStore } from "@gl/core";
import type { SceneDocument } from "@gl/core/schema";
import { SiteBoundaryEditor } from "@gl/editor-web";
import { type PlanPoint, Viewer } from "@gl/viewer-web";
import { useState, useSyncExternalStore } from "react";
import { createEditorSceneRegistry } from "@/lib/scene-registry";

/* 校验拖动草稿 points 是否满足场地节点的边界字段约束 */
function isSiteBoundaryValid(points: readonly PlanPoint[]) {
  return SiteNodeSchema.shape.boundary.safeParse(points).success;
}

/* 用 initialDocument 初始化独立会话，提供首层坐标和场地编辑入口 */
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
    <Viewer
      referenceOrigin={[x, y + activeLevel.elevation, z]}
      referenceRotation={building.rotation}
      cameraOffset={[9, 12, 10]}
      groundColor="#e7ece8"
    >
      {/* 默认场地 */}
      {site.boundary && (
        <SiteBoundaryEditor
          key={site.id}
          boundary={site.boundary}
          isBoundaryValid={isSiteBoundaryValid}
          onCommit={commitSiteBoundary}
        />
      )}
    </Viewer>
  );
}
