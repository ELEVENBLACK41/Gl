# API

NestJS 11 的服务端宿主，保留官方 Hello World 模板。

在仓库根目录运行 `pnpm dev:api`，访问 <http://localhost:3001>。

- `.env` 由 Nest ConfigModule 加载，示例为 `.env.example`。
- `src/modules`：业务模块的目录占位，没有登录、项目、场景、资源或分享接口。
- 数据库与 S3 相关依赖位于 `@gl/server-infra`，尚未创建连接或业务模型。
- 已预装 Swagger 和输入校验依赖，文档端点和 DTO 后续添加。

修改 Node 共享包后重启 API 进程。完整说明见根目录 README。
