/* 最后修改时间：2026-11-02；Edit By 性感蟑螂-Sliye */

import { type BaseNode, SceneDocumentSchema } from "../schema/index.js";

/* 组合字段与通用关系校验；建筑归属等领域规则由对应领域包负责 */
const ValidatedSceneDocumentSchema = SceneDocumentSchema.superRefine(
  /* 校验 document 的节点索引、父链及根节点列表，通过 context 返回具体错误 */
  (document, context) => {
    const rootIds = new Set<string>();

    /* 按列表位置报告重复、缺失以及仍有父节点的根节点 */
    for (const [index, rootId] of document.rootNodeIds.entries()) {
      if (rootIds.has(rootId)) {
        context.addIssue({
          code: "custom",
          path: ["rootNodeIds", index],
          message: `根节点「${rootId}」被重复记录`,
          params: { code: "duplicate_root", nodeId: rootId },
        });
      }
      rootIds.add(rootId);

      const root = Object.hasOwn(document.nodes, rootId)
        ? document.nodes[rootId]
        : undefined;

      if (root === undefined) {
        context.addIssue({
          code: "custom",
          path: ["rootNodeIds", index],
          message: `根节点「${rootId}」不存在`,
          params: { code: "missing_root", nodeId: rootId },
        });
        continue;
      }

      if (root.parentId !== null) {
        context.addIssue({
          code: "custom",
          path: ["rootNodeIds", index],
          message: `节点「${root.id}」存在父节点，不能列为根节点`,
          params: {
            code: "root_has_parent",
            nodeId: root.id,
            parentId: root.parentId,
          },
        });
      }
    }

    for (const [nodeId, node] of Object.entries(document.nodes)) {
      if (nodeId !== node.id) {
        context.addIssue({
          code: "custom",
          path: ["nodes", nodeId, "id"],
          message: `节点索引「${nodeId}」与节点 ID「${node.id}」不一致`,
          params: { code: "node_id_mismatch", nodeId, actualId: node.id },
        });
      }

      if (
        node.parentId !== null &&
        !Object.hasOwn(document.nodes, node.parentId)
      ) {
        context.addIssue({
          code: "custom",
          path: ["nodes", nodeId, "parentId"],
          message: `节点「${node.id}」引用的父节点「${node.parentId}」不存在`,
          params: {
            code: "missing_parent",
            nodeId: node.id,
            parentId: node.parentId,
          },
        });
      }

      if (node.parentId === null && !rootIds.has(nodeId)) {
        context.addIssue({
          code: "custom",
          path: ["rootNodeIds"],
          message: `无父节点的节点「${node.id}」未列入根节点列表`,
          params: { code: "unlisted_root", nodeId: node.id },
        });
      }
    }

    /* 迭代追踪父链，避免深层场景递归溢出；已检查的链不再重复遍历 */
    const visited = new Set<string>();

    for (const nodeId of Object.keys(document.nodes)) {
      const path = new Set<string>();
      let currentId: string | null = nodeId;

      while (currentId !== null && !visited.has(currentId)) {
        const node: BaseNode | undefined = Object.hasOwn(
          document.nodes,
          currentId,
        )
          ? document.nodes[currentId]
          : undefined;

        if (node === undefined) {
          break;
        }

        /* 仅当前路径中的重复节点表示成环，共享祖先不属于循环 */
        if (path.has(currentId)) {
          context.addIssue({
            code: "custom",
            path: ["nodes", currentId, "parentId"],
            message: `节点「${currentId}」所在的父链存在循环引用`,
            params: { code: "parent_cycle", nodeId: currentId },
          });
          break;
        }

        path.add(currentId);
        currentId = node.parentId;
      }

      /* 无论父链终止于根、缺失引用还是循环，本路径均已完成检查 */
      for (const checkedId of path) {
        visited.add(checkedId);
      }
    }
  },
);

/*
 * 校验 input 中的未知场景数据，先解析字段，再检查节点索引、根节点和父链
 * 返回 Zod 的成功数据或结构化错误，供后续加载和正式提交入口统一处理
 */
export function validateSceneDocument(input: unknown) {
  return ValidatedSceneDocumentSchema.safeParse(input);
}
