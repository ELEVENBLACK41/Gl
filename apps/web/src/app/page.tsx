/* 最后修改时间：2026-11-04；Edit By 性感蟑螂-Sliye */

import { createDefaultScene } from "@gl/architecture/create-default-scene";
import {
  buildingDefinition,
  levelDefinition,
  siteDefinition,
} from "@gl/architecture/definitions";
import { BuildingNodeSchema, LevelNodeSchema } from "@gl/architecture/schema";
import { NodeRegistry } from "@gl/core";
import { Viewer } from "@gl/viewer-web";
import { connection } from "next/server";
import { Suspense } from "react";

/* 在请求时创建独立场景，将默认首层的世界坐标传给查看器 */
async function DefaultSceneViewer() {
  await connection();

  const registry = new NodeRegistry();
  registry.register(siteDefinition);
  registry.register(buildingDefinition);
  registry.register(levelDefinition);

  const scene = createDefaultScene(registry);
  if (!scene.success) {
    throw new Error("无法创建默认场景", { cause: scene.error });
  }

  const { nodes } = scene.data;
  const activeLevel = LevelNodeSchema.parse(
    Object.values(nodes).find((node) => node.type === levelDefinition.type),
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

/* 组合首页和默认场景查看器 */
export default function Home() {
  return (
    <main className="flex h-dvh min-h-[420px] flex-col bg-[#edf1f4] text-[#26394b]">
      <Suspense fallback={<p className="p-4">正在创建场景…</p>}>
        <DefaultSceneViewer />
      </Suspense>
    </main>
  );
}
