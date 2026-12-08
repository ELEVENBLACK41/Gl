/** 楼栋节点的字段约束与类型 */
/* 最后修改时间：2026-12-08；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from "@gl/core/schema";
import { z } from "zod";

/*
      ******  建筑Building  ******
 * 定义场地下的建筑节点，复用通用节点的稳定 ID
 * 父节点必须提供 ID，是否确实指向场地由后续文档关系校验负责
 */
export const BuildingNodeSchema = BaseNodeSchema.extend({
  type: z.literal("architecture:building"),
  /* 沿用通用父节点 ID 的校验规则，同时移除允许 null 的约定 */
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  /* 建筑原点相对场地的局部坐标，按 [x, y, z] 存储，单位为米 */
  position: z.tuple([z.number(), z.number(), z.number()]),
  /* 建筑绕场地 Y 轴的旋转角，单位为弧度，保持建筑竖直 */
  rotation: z.number(),
});

/* 从校验规则推导建筑节点类型，供后续楼层归属和局部坐标转换使用 */
export type BuildingNode = z.infer<typeof BuildingNodeSchema>;
