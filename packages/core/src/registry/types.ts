/* 最后修改时间：2026-11-03；Edit By 性感蟑螂-Sliye */

import type { z } from "zod";
import type { BaseNode, SceneDocument } from "../schema/index.js";

/* 纯数据节点定义；N 由领域节点类型指定，不包含渲染和编辑界面依赖 */
export interface NodeDefinition<N extends BaseNode = BaseNode> {
  readonly type: N["type"];
  readonly schema: z.ZodType<N>;
  /* 校验已解析的 node 与 document 的领域关系，通过 context 返回文档路径上的错误 */
  validateRelations?(
    node: N,
    document: Readonly<SceneDocument>,
    context: z.RefinementCtx,
  ): void;
}
