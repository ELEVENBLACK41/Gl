/* 最后修改时间：2026-11-09；Edit By 性感蟑螂-Sliye */

import { z } from "zod";
import { createStore } from "zustand/vanilla";
import type { NodeRegistry } from "../registry/registry.js";
import type { SceneDocument } from "../schema/index.js";
import { validateSceneDocument } from "../validation/scene-document.js";

/* 用 nodeId 定位新增失败的节点，code 和 message 分别供调用方判断和展示 */
function rejectNodeAddition(nodeId: string, code: string, message: string) {
  return {
    success: false as const,
    error: new z.ZodError([
      {
        code: "custom",
        path: ["nodes", nodeId],
        message,
        params: { code, nodeId },
      },
    ]),
  };
}

/*
 * 为单个会话创建独立 Store，使用宿主提供的 registry 校验 initialDocument
 * 初始文档非法时抛出校验错误；读取和订阅得到的快照按不可变数据使用
 */
export function createSceneStore(
  initialDocument: unknown,
  registry: NodeRegistry,
) {
  const initial = validateSceneDocument(initialDocument, registry);
  if (!initial.success) {
    throw initial.error;
  }

  const store = createStore<SceneDocument>(() => initial.data);

  return {
    getState: store.getState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe,

    /* 将 node 加入当前文档的候选副本，通过完整校验后一次发布 */
    addNode(
      node: SceneDocument["nodes"][string],
    ):
      | { success: true; data: SceneDocument }
      | { success: false; error: z.ZodError } {
      const document = store.getState();
      if (Object.hasOwn(document.nodes, node.id)) {
        return rejectNodeAddition(
          node.id,
          "duplicate_node_id",
          `节点 ID「${node.id}」已存在`,
        );
      }

      const candidate: SceneDocument = {
        ...document,
        nodes: { ...document.nodes, [node.id]: node },
        rootNodeIds:
          node.parentId === null
            ? [...document.rootNodeIds, node.id]
            : document.rootNodeIds,
      };
      const result = validateSceneDocument(candidate, registry);
      if (!result.success) {
        return result;
      }

      /* Zod 的字典解析会丢弃特殊属性键，确认新增节点确实保留在结果中 */
      if (!Object.hasOwn(result.data.nodes, node.id)) {
        return rejectNodeAddition(
          node.id,
          "invalid_node_id",
          `节点 ID「${node.id}」无法作为文档索引`,
        );
      }

      store.setState(result.data, true);
      return result;
    },

    /* 按 nodeId 更新 fields 中的节点参数，完整校验通过后一次发布，返回是否成功 */
    updateNode(nodeId: string, fields: Readonly<Record<string, unknown>>) {
      const document = store.getState();
      const node = Object.hasOwn(document.nodes, nodeId)
        ? document.nodes[nodeId]
        : undefined;
      if (!node) return false;

      const updatedNode = { ...node, ...fields };
      if (
        updatedNode.id !== node.id ||
        updatedNode.type !== node.type ||
        updatedNode.parentId !== node.parentId
      ) {
        return false;
      }

      const result = validateSceneDocument(
        {
          ...document,
          nodes: { ...document.nodes, [nodeId]: updatedNode },
        },
        registry,
      );
      if (!result.success) return false;

      store.setState(result.data, true);
      return true;
    },
  };
}
