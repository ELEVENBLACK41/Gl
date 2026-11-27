/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import { BaseNodeSchema } from "@gl/core/schema";
import { z } from "zod";
import { isValidSiteBoundary } from "../validation/site-boundary.js";

const SitePointSchema = z.tuple([z.number(), z.number()]);

/*
      *******  场地Site  *******
 * 定义建筑空间的场地根节点，复用通用节点的稳定 ID
 * 类型使用 architecture 命名空间，parentId 固定为 null，表示没有父节点
 */
export const SiteNodeSchema = BaseNodeSchema.extend({
  type: z.literal("architecture:site"),
  parentId: z.null(),
  /* 场地基准面内按边界顺序存放至少三个 [x, z] 角点，单位为米，首点只存一次，旧文档可缺省 */
  boundary: z
    .array(SitePointSchema)
    .min(3)
    .refine(isValidSiteBoundary, "场地边界不能自交、重合或退化")
    .optional(),
});

/* 从校验规则推导场地节点类型，供后续文档创建和建筑节点归属使用 */
export type SiteNode = z.infer<typeof SiteNodeSchema>;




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
});

/* 从校验规则推导楼层节点类型，供后续构件归属和楼层坐标转换使用 */
export type LevelNode = z.infer<typeof LevelNodeSchema>;


/*
 ******  直墙Wall  ******
 * 定义楼层内的直墙，start 和 end 是中心线两端的局部 [x, z] 坐标，各尺寸以米计
 * 
 */
export const WallNodeSchema = BaseNodeSchema.extend({
  type: z.literal('architecture:wall'),
  parentId: BaseNodeSchema.shape.parentId.unwrap(),
  start: z.tuple([z.number(), z.number()]),
  end: z.tuple([z.number(), z.number()]),
  thickness: z.number().positive(),
  height: z.number().positive(),
}).refine(
  /* 比较墙的 start 和 end，确保中心线具有方向 */
  ({ start, end }) => start[0] !== end[0] || start[1] !== end[1],
  { path: ['end'], message: '直墙的起点和终点不能重合' },
)

/* 从字段约束推导直墙节点类型 */
export type WallNode = z.infer<typeof WallNodeSchema>;
