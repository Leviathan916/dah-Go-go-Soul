# DSH 集成说明（v0.3）

> 项目已从 `dsh-go-katago` 更名为 **GoSoul**：仓库 `gosoul`，npm 作用域 `@gosoul/*`，宿主插件 `dsh-gosoul`，UI 插件 `dsh-gosoul-ui`。

- 架构：[docs/architecture.md](docs/architecture.md)
- 插件功能与配置：[docs/plugin.md](docs/plugin.md)
- UI 接口：[docs/ui-api.md](docs/ui-api.md)
- 契约：[docs/contracts.md](docs/contracts.md)
- 路线图：[docs/roadmap.md](docs/roadmap.md)

## 快速接入

```bash
npm install
npm run typecheck && npm test
npm run build:bundles        # plugin-host/index.js + plugin-ui/{index,client}.js
```

宿主插件（`plugin-host/`）不含任何浏览器代码；它注册 4 个 Agent 工具，并在有 `webServer` 时挂载 `/api/gosoul/rpc`（兼容 `/api/go-katago/rpc`）。
UI 插件（`plugin-ui/`）是独立包，禁用后不影响工具与引擎。

配置模板：`configs/gosoul.example.json`（独立服务）。
