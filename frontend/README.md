# ArcheAxis Knowledge — 正式 React 前端

本目录为 SUP-022 的正式 React/TypeScript/Vite 界面，与 `src-tauri/` 组成正式 Tauri 2 宿主。任务来源与停止状态从 [活动指针](../docs/current/AAOS-ACTIVE-EXECUTION.json) 读取；本页不重复登记暂停或恢复；实际结果见 [UI执行记录](../docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。

所有界面设计、调整与对版只认 [唯一 UI 设计入口](../docs/current/AAOS-UI-AUTHORITY.json)（SUP-044）。唯一选定视觉源及正式入口见[视觉源清单](../docs/current/AAOS-VISUAL-SOURCE-INDEX.json)，旧原型不再作为可执行 current。客户端业务按[现行产品身份第 4 节](../docs/truth/PRODUCT_IDENTITY_V2.md#4-五个稳定入口与共享辅助入口)及 [SUP-041](../docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-four-libraries-20261219)验收；旧六空间与五主题只作追溯。正式融合桌面按 [SUP-037](../docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#fusion-workspace-default-20261128)默认暗黑、可切纯白，保留既有偏好迁移约定。治理文档不改变运行时配色。

`src/app/` 承载Shell，`src/spaces/`承载页面，`src/components/`为组件；`src/api/`与生成DTO经有限认证桥进入Rust Core。界面不直连SQLite、不自建业务写者、不加载任意插件网页，启动令牌不存localStorage。

构建使用 `npm --prefix frontend run build`；桌面使用 `npm --prefix frontend run tauri -- build --no-bundle`。脚本将产物路由到独立 `.project-local/runs/`，不能引用旧共享dist。开发命令、测试及依赖版本从当前 `package.json`/lockfile读取；共享工具链先查 [资源路径索引](../docs/SHARED_RESOURCE_PATH_INDEX.md)，不从旧安装示例推定安装授权。

权威顺序与旧路径分类读 [AUTHORITY](../AUTHORITY.md)、[文档索引](../docs/DOCUMENTATION_AUTHORITY_INDEX.md) 和 [运行交付索引](../docs/RUNTIME_DELIVERY_AUTHORITY_INDEX.md)。测试夹具、截图、build和源码不自行证明安装态、真人验收或发布。
