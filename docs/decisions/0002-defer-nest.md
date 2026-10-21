# 0002：冻结 Nest 业务开发

日期：2026-10-21

状态：已采用

## 背景

当前优先建设可持续迭代的 3D 编辑器基座。场景模型、构件、查看器、编辑交互、历史和本地保存均尚未实现，账号及云端业务不构成首期编辑流程的前置条件。

Pascal 公开版提供 Next.js 场景 API、SQLite 存储和 MCP 服务。其公开实现可以作为宿主与存储适配的参考，但不据此推断官方在线服务的完整后端规模。

## 决定

- 保留 `apps/api`、`packages/server-infra`、`packages/api-client` 及现有依赖，暂不推进认证、数据库模型、云端保存和资源处理接口。
- `pnpm dev` 与 `pnpm dev:web` 只运行 Web 及其依赖包的开发任务，包含 `scene-core` 的编译监听，不运行 API 和服务端基础设施包的监听。
- 保留 `pnpm dev:api` 和数据库命令作为手动入口；全仓构建和类型检查继续覆盖后端包。
- 编辑核心和查看器不要求 API 或数据库在线。先完成场景导入导出、本地保存及重新打开的流程。
- 保存方式通过宿主适配：场景序列化由核心提供，浏览器存储及未来 HTTP 保存由宿主接入，编辑器内部不绑定具体后端。
- 首期不为替代 Nest 而在 Next.js 中另建完整业务后端。

## 重新评估条件

跨设备保存、账号与项目权限、在线分享或需要服务端执行的资源处理进入实际开发范围时，重新评估是否启用 Nest，以及数据库与对象存储的必要范围。

## 参考

- [Pascal 场景 API](https://github.com/pascalorg/editor/blob/main/apps/editor/app/api/scenes/route.ts)
- [Pascal 存储工厂](https://github.com/pascalorg/editor/blob/main/packages/mcp/src/storage/index.ts)
- [Pascal 在线服务说明](https://github.com/pascalorg/editor/blob/main/SECURITY.md)
