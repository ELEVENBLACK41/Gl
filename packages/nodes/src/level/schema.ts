/** 楼层节点的字段约束与类型 */
/* 最后修改时间：2026-12-09；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from "@gl/core/schema";
import { z } from "zod";

/*
      ******  楼层Level  ******
 * 定义建筑下的楼层节点，复用通用节点的稳定 ID
 * 父节点必须提供 ID，是否确实指向建筑由后续文档关系校验负责
 */
export const LevelNodeSchema = BaseNodeSchema.extend({
  type: z.literal("architecture:level"),
  /* 沿用通用父节点 ID 的校验规则，楼层必须有所属建筑 */
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  /* 楼层基准面相对建筑原点的 Y 轴高度，单位为米，允许负值表示地下层 */
  elevation: z.number(),
  /* 楼层自身的层高，单位为米，旧文档允许缺省 */
  height: z.number().positive().optional(),
});

/* 从校验规则推导楼层节点类型，供后续构件归属和楼层坐标转换使用 */
export type LevelNode = z.infer<typeof LevelNodeSchema>;
