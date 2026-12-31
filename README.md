<!-- 最后修改时间：2026-12-31；Edit By 性感蟑螂-Sliye -->

# GL Space Editor

3D 空间编辑器的基础工程。使用 pnpm workspace + Turborepo，按规划文档和 [Pascal Editor](https://github.com/pascalorg/editor#repository-architecture) 的模块职责划分目录。

当前可在 `/editor` 编辑场地、绘墙、编辑 Block 网格并撤销重做。在 Build → 场景文件可手动导入导出 JSON。已支持选墙查看中心线与墙面净长，可拖动独立直墙两侧圆点调厚、箭头沿法线推墙，松手确认。也可点「移动」按墙心取点，沿用 Block 的网格、对齐线和关闭吸附模式，左键确认，Esc 取消。新墙沿用创建时层高，墙高编辑推迟至 M6 门窗验收后。H3 复制粘贴和 H4 删除一起留到 Room 和门窗完成后的阶段复查。详见[近期执行顺序](./docs/README.md#近期执行顺序)

M5-2f 已接通独立矩形闭合建房、直墙分合和隔墙自动分室。可从[四房复验](./docs/plans/M5%20房间模型与空间边界实施计划（正在进行）.md#手动复验四房)检查 v3 文件中的房间身份和边界。M5-3a 已接入 2D 净区淡底与 3D 默认木地板，M5-3b 已接入房间标签。点击 2D 或 3D 标签可改名并查看净面积。M5-3c 已接入天花下表面，俯视时仍可在地面取点。下一轮 M5-3d 接入每房自动灯

Room 和门窗阶段复查通过后再做 H6 本地项目和 H7 保存可靠性。Nest 业务开发仍冻结，H7 后按需评估 Server 方案，默认启动不依赖 API 或数据库

## 环境与启动

- Node.js：当前按 22.21.1 初始化，版本记录在 `.node-version`。
- pnpm：10.24.0，版本记录在根 `package.json`。
- Docker：仅在需要启动本地 PostgreSQL 时使用。

在仓库根目录执行：

```sh
pnpm install
pnpm dev
```

Web：<http://localhost:3000>，首页提供编辑器入口，编辑路由为 `/editor`

API：手动运行 `pnpm dev:api` 后使用 <http://localhost:3001>，保留 NestJS 默认 Hello World。

`pnpm dev` 与 `pnpm dev:web` 启动 Web 及其依赖包的开发任务，包括 `core` 的 TypeScript 监听，不启动 API 或 `server-infra` 的监听。`pnpm dev:api` 保留为手动启动后端的入口，启动前会构建其共享依赖；后续共享依赖修改仍需另外编译并重启 API。

全仓 `build` 和 `typecheck` 仍覆盖保留的后端包，以检查工程兼容性。冻结的是业务开发和默认开发启动；数据库命令仅按需手动执行。

## 目录

```text
apps/
  web/                 Next.js + React，页面与应用集成
  api/                 NestJS，业务 API 的宿主
packages/
  core/                场景 Schema、注册、文档校验、Store 和摆放查询
  architecture/        墙体等建筑构件的定义、几何与渲染
  nodes/               场地、楼栋、楼层、默认场景及 Box 等通用构件
  viewer-web/          R3F 画布、渲染、几何、资源和展示动画
  editor-web/          工具、选择、吸附、面板、快捷键和编辑状态
  ui-web/              Tailwind CSS + shadcn/ui 的公共配置
  api-client/          API 请求与客户端类型
  server-infra/        Prisma、PostgreSQL 和 S3 基础设施
tooling/
  typescript/          共享 TypeScript 配置
infra/
  compose.yaml         可选的本地 PostgreSQL
docs/
  README.md            文档索引与专项进度
  decisions/           工程决策记录
  plans/               专项实施计划
```

共享包的公开入口以各包的 `package.json` 为准

## 已配置的技术

| 范围 | 依赖 |
| --- | --- |
| Web | Next.js、React、Tailwind CSS、TanStack Query |
| 3D | Three.js、React Three Fiber、Drei |
| 数据与状态 | Zustand、Zod、Immer |
| 动画 | GSAP、@gsap/react |
| UI | shadcn CLI、Radix Slot、Lucide、CVA、clsx、tailwind-merge |
| API | NestJS、Config、Swagger、class-validator、class-transformer |
| 服务端基础设施 | Prisma 7、PostgreSQL 驱动与适配器、AWS S3 SDK |
| 工程工具 | TypeScript、Turborepo、Biome、Vitest、Playwright |

常用共享依赖版本统一放在 `pnpm-workspace.yaml` 的 catalog 中，实际安装版本由根目录 `pnpm-lock.yaml` 固定。Prisma 使用稳定的 7.x。

## 常用命令

```sh
pnpm build            # 按依赖顺序构建共享服务端包、Web 和 API
pnpm typecheck        # 检查工作区 TypeScript 配置
pnpm lint             # Biome 检查
pnpm format           # 格式化工程文件
pnpm lint:editor      # 编辑器依赖边界、Hooks、未使用和不可达代码
pnpm test             # Vitest 直接测试工作区源码，零用例时失败
pnpm typecheck:editor # 构建数据包并检查编辑器与 Web 应用
pnpm build:editor     # 更新共享构建产物并构建 Web 应用
pnpm test:e2e         # Playwright 在 3223 端口检查分屏、取消与切层
```

首次运行浏览器测试前执行 `pnpm exec playwright install chromium`，已有 Chrome 时可设置环境变量 `PLAYWRIGHT_CHANNEL=chrome`。本地测试复用 [3223 上的编辑器](http://127.0.0.1:3223/editor)，可用 `pnpm --filter @gl/web exec next dev -H 127.0.0.1 -p 3223` 启动。使用开发服务时先更新改动包的构建产物，再运行 `pnpm test:e2e`。没有服务时先执行 `pnpm build:editor`，测试会在同一端口启动生产构建

单元测试放在包或应用的 `test/**/*.test.ts(x)`，浏览器用例放在 `apps/web/e2e/**/*.spec.ts`。根目录 Vitest 配置将数据包的公开入口映射到源码，新增公开子路径时同步维护映射

## UI 组件

已配置 `apps/web` 与 `packages/ui-web` 的 `components.json`、基础主题和 `cn` 工具。

需要具体组件时，在根目录运行：

```sh
pnpm --filter @gl/ui-web ui:add button
```

组件会添加到 `packages/ui-web/src/components`，应用通过 `@gl/ui-web/components/button` 引用。

## 数据库与对象存储

PostgreSQL 只提供本地 Compose 配置，初始化工程时不启动容器。

```sh
pnpm infra:up
pnpm infra:down
```

Compose 的数据库为 `gl_space_editor`，用户名为 `gl`，密码 `gl_local` 仅用于本地开发，端口绑定在 `127.0.0.1:5432`。

需要配置时，将相应目录的 `.env.example` 复制为 `.env`。Web、API 和 `server-infra` 各自维护自己的环境文件。

`packages/server-infra/prisma/schema.prisma` 只有 generator 和 PostgreSQL datasource，没有业务模型。定义模型后再执行：

```sh
pnpm db:generate
pnpm db:migrate
pnpm db:studio
```

S3 SDK 和环境变量模板已准备，具体存储服务、客户端和上传接口后续实现。

## 模块约束

- `core` 保持与 React、DOM、Three.js、GSAP 和 Nest 解耦；使用 Zustand 时从 `zustand/vanilla` 引用。
- `viewer-web` 能独立使用；`editor-web` 组合查看器和工具界面。
- 宿主加载具体构件并注册显示贡献，框架按公开契约分派。依赖方向见 [ADR 0003](./docs/decisions/0003-campus-editor-architecture.md)
- `ui-web` 不依赖场景与编辑器包，保持通用组件职责。
- Web 通过 HTTP 调用 API，不导入 `apps/api` 或 `server-infra`。
- Node 共享包输出到 `dist`；Web 共享包直接暴露源码，由 Next.js 编译。
- Nest 默认监听自己的源码；修改服务端共享包后，需重启 API 进程以加载新的输出。

Redis、消息队列、Worker、Kafka、React Native、Expo 和 contracts 包未纳入当前工程。场景文档已在浏览器会话内使用。撤销重做已接入，文件保存与云端业务仍待实现

当前工程范围见 [初始化决策](./docs/decisions/0001-scaffold.md)，当前阶段的后端策略见 [冻结 Nest 业务开发](./docs/decisions/0002-defer-nest.md)。
