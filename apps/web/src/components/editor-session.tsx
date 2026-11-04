/* 最后修改时间：2026-11-04；Edit By 性感蟑螂-Sliye */

"use client";

import { BuildingNodeSchema, LevelNodeSchema } from "@gl/architecture/schema";
import { createSceneStore } from "@gl/core";
import type { SceneDocument } from "@gl/core/schema";
import { Viewer } from "@gl/viewer-web";
import { useState, useSyncExternalStore } from "react";
import { createEditorSceneRegistry } from "@/lib/scene-registry";

/* 用 initialDocument 初始化独立会话，订阅文档并将首层坐标传给查看器 */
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
  const [x, y, z] = building.position;

  return (
    <Viewer
      referenceOrigin={[x, y + activeLevel.elevation, z]}
      referenceRotation={building.rotation}
    />
  );
}
