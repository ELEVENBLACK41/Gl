# Web

Next.js App Router + React 的应用宿主，保留官方欢迎页。

在仓库根目录运行 `pnpm dev:web`，访问 <http://localhost:3000>。

- `src/app`：页面与路由集成。
- `src/features`：项目与资源等应用业务，当前只有目录占位。
- 编辑与渲染通过 `@gl/editor-web`、`@gl/viewer-web` 组织。
- 公共 UI 配置位于 `@gl/ui-web`，状态和 API 请求逻辑尚未实现。

共享包改动时建议从根目录使用 `pnpm dev`。完整说明见根目录 README。
