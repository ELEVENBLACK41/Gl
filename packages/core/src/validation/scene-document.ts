/** 统一校验场景节点索引、字段、父链和已注册的领域关系 */
/* 最后修改时间：2026-12-14；Edit By 性感蟑螂-Sliye */

import type { NodeRegistry } from "../registry/registry.js";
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
 * 校验 input 中的未知场景数据，通过 registry 查找宿主已注册的节点定义
 * 依次执行节点字段、通用文档关系和领域关系校验，前一阶段失败不执行后一阶段
 * 返回 Zod 的成功数据或结构化错误，供后续加载和正式提交入口统一处理
 */
export function validateSceneDocument(input: unknown, registry: NodeRegistry) {
  return SceneDocumentSchema.transform(
    /* 按节点类型解析 document，向 context 汇总字段错误并保留扩展数据 */
    (document, context) => {
      /* 文档结构已通过解析，按原始索引取回解析后的节点，避免字典过滤特殊键后静默丢失节点 */
      const source = (input as { nodes: object }).nodes;
      for (const nodeId of Object.keys(source)) {
        if (!Object.hasOwn(document.nodes, nodeId)) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeId],
            message: `节点 ID「${nodeId}」无法作为文档索引`,
            params: { code: "invalid_node_id", nodeId },
          });
          continue;
        }
        const node = document.nodes[nodeId]!;
        const definition = registry.get(node.type);

        if (definition === undefined) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeId, "type"],
            message: `节点类型「${node.type}」未注册`,
            params: { code: "unregistered_node_type", nodeId },
          });
          continue;
        }

        const result = definition.schema.safeParse(node);

        if (!result.success) {
          for (const issue of result.error.issues) {
            context.addIssue({
              ...issue,
              path: ["nodes", nodeId, ...issue.path],
            });
          }
          continue;
        }

        /* 节点定义不能把输入解析成另一个已注册类型 */
        if (result.data.type !== definition.type) {
          context.addIssue({
            code: "custom",
            path: ["nodes", nodeId, "type"],
            message: `节点解析结果与注册类型「${definition.type}」不一致`,
            params: { code: "node_type_mismatch", nodeId },
          });
          continue;
        }

        /* 使用校验后的字段和默认值，同时保留 Schema 未声明的扩展字段 */
        document.nodes[nodeId] = { ...node, ...result.data };
      }

      return document;
    },
  )
    .pipe(ValidatedSceneDocumentSchema)
    .transform(
      /* 通用关系有效后，使用 registry 中的领域规则校验 document，并向 context 报错 */
      (document, context) => {
        for (const node of Object.values(document.nodes)) {
          registry.get(node.type)?.validateRelations?.(node, document, context);
        }

        return document;
      },
    )
    .safeParse(input);
}
