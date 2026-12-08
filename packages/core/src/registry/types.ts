/* 最后修改时间：2026-11-27；Edit By 性感蟑螂-Sliye */

import type { z } from "zod";
import type { BaseNode, SceneDocument } from "../schema/index.js";

/* 楼层局部坐标中的长方体占用范围，米制，绕 Y 轴旋转 */
export interface FloorPlacementVolume {
  readonly levelId: string;
  readonly position: readonly [x: number, y: number, z: number];
  readonly size: readonly [width: number, height: number, depth: number];
  readonly rotation: number;
  /* 当长方体本身就是实际形状的近似时标记 */
  readonly approximate?: boolean;
}

/* 楼层局部 XZ 米制顶点，轮廓以点序闭合，首点只记录一次 */
export type FloorPlanPoint = readonly [x: number, z: number];
export type FloorPlanRing = readonly FloorPlanPoint[];

/* outer 与每个 holes 环各有至少三个顶点，内孔归属于当前外环 */
export interface FloorPlanPolygon {
  readonly outer: FloorPlanRing;
  readonly holes?: readonly FloorPlanRing[];
}

/* 由 node 派生零个或多个平面多边形，供俯视、测量和出图复用 */
export type FloorPlanGeometryBuilder = (
  node: Readonly<BaseNode>,
) => readonly FloorPlanPolygon[];

/* 纯数据节点定义；N 由领域节点类型指定，不包含渲染和编辑界面依赖 */
export interface NodeDefinition<N extends BaseNode = BaseNode> {
  readonly type: N["type"];
  readonly schema: z.ZodType<N>;
  /* 由构件提供楼层局部平面几何，供正式显示与工具预览共用 主要为2D投影轮廓*/
  readonly floorplan?: FloorPlanGeometryBuilder;
  /* floor 使用默认楼层平移，修改局部 position 的 XZ 并保留 Y 和父级 移动能力 */
  readonly movable?: "floor";
  /* structural 在楼层摆放和平移时默认使用网格吸附 吸附策略*/
  readonly snapProfile?: "structural";
  /* 从已解析的 node 提供占用体，position 为底面中心，返回 null 表示不参与落地查询 空间占用体 */
  getFloorPlacementVolume?(node: Readonly<N>): FloorPlacementVolume | null;
  /* 校验已解析的 node 与 document 的领域关系，通过 context 返回文档路径上的错误 领域关系校验*/
  validateRelations?(
    node: N,
    document: Readonly<SceneDocument>,
    context: z.RefinementCtx,
  ): void;
}


/**
 * 如box 的 definition 里，定义了一个纯数据节点类型的描述对象，
 * 包含了类型、schema、平面几何构建器、移动能力、吸附策略、
 * 占用体获取方法和关系校验方法等属性
 * 这个接口用于在系统中注册和管理不同类型的节点
 * 确保它们在文档中的正确使用和验证
 */