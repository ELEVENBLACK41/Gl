<!-- 最后修改时间：2026-12-21；Edit By 性感蟑螂-Sliye -->

# 0004 建筑编辑与本地持久化的交付顺序

**已采用 · 2026-12-21**　调整 [ADR 0003](./0003-campus-editor-architecture.md) 第 5、6、8 节的验证先后和首个复制样例。文档归属、迁移、原子提交、资源恢复和 V0 验收标准继续有效

## 原因

Block 已有稳定拓扑、摆放草稿和历史。先用它验证 JSON 文件往返，可以保留墙网与复杂构件的复现场景。房间边界、共墙、门窗宿主及洞口联动就绪后，再用同一场景验证复制粘贴和删除时的引用处理、连续保存和资源恢复

## 决定

1. 保留原任务编号。H1–H2 完成后直接做 H5 手动 JSON 导入导出，H3 和 H4 均不阻塞 H5 或 S3
2. H5 通过后依次做 S3 独立墙、连接墙扩展、M5 房间模型与 S4 选择、S5 联动、M6 门窗与共享边界。M4 的数值输入、吸附和碰撞按墙体需求补齐。完整 M4 和 V0 不再作为 M5 的前置
3. M6 通过后暂停新增构件，一起实施 H3 复制粘贴和 H4 删除，按领域核对引用处理，分别验收原子提交和撤销，纳入[阶段复查](../Pascal类3D编辑器-从零到完整项目实施规划.md#门窗后的阶段复查)。处理阻塞项后恢复 M3 的 H6 本地项目与 H7 保存可靠性，再补 M4 真实资产并验收 V0。M7 在 V0 和 M6 通过后推进
4. H7 后按 [ADR 0002](./0002-defer-nest.md) 评估 Server 需求。选型与立项均另行决策，本地验收不依赖服务上线

## 影响与迁移

本次调整不改变文件格式、既有节点 ID 或运行时。H5 起，每类新增持久字段和关系都要验证旧场景迁移及 JSON 往返。真实多 Mesh 家具仍需在 M4 资产验收时复验复制、删除、撤销和离线重开

参考固定版 Pascal [E-003、E-007](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/DECISIONS.md#architecture-invariants)、[删除命令](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/components/editor/group-actions.ts#L592-L616)和[保存回调](https://github.com/pascalorg/editor/blob/16b7d23b6a68b6dddf096eb9d58e29de2d412535/packages/editor/src/hooks/use-auto-save.ts)。GL 沿用旧场景兼容、一次确认一步历史和宿主接入存储的边界，具体执行次序见[文档索引](../README.md#近期执行顺序)
