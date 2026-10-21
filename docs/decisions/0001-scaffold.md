# 0001：初始化工程范围

日期：2026-10-21

状态：已采用

按个人作品的技术方向初始化 pnpm + Turborepo 单仓，前端采用 Next.js，后端采用 NestJS 11，兼容本机 Node 22.21.1。借鉴 Pascal 的 core / viewer / editor / nodes 分层，并采用规划文档中的包名。

当前创建 Web、API、七个共享包、共享 TypeScript 配置及可选的 PostgreSQL Compose 配置。只保留官方框架模板与工程接线，没有业务实现。

原文档的后期阶段技术按本次要求处理：安装 Prisma、PostgreSQL 驱动、S3 SDK 和相关 API 工具，但不建立业务模型、不生成迁移、不连接云服务；Redis、MQ、Worker、Kafka 和 App 均暂缓。

统一用 Biome 进行格式与静态检查，预装 Vitest 与 Playwright，删除框架自带的 ESLint、Prettier、Jest 配置和演示测试，避免同时维护多套相同工具。没有编写新的测试。

shadcn/ui 采用 CLI 与源码组件的方式组织，先准备基础主题和路径配置；具体组件在实际需要时添加。

scene-core 与 server-infra 为可构建的 Node 共享包；其他 Web 包直接暴露 TypeScript 源码，由 Next.js 编译。核心场景类型与前端视图依赖保持分开。

Prisma 当前的 latest 标签为候选版本，初始化固定在稳定 7.x 系列。版本组合由根锁文件记录。

Nest CLI 11.0.24 固定使用 Webpack 5.106.2，而 schema-utils 4.8.1 要求 Webpack ^5.112.0。通过 pnpm 的定向 override 将 Nest CLI 的 Webpack 统一为 5.112.0，保留 strict peer dependency 检查。
