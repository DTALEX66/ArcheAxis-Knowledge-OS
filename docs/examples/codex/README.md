# Codex 项目指针示例

> 此处只有[公开示例](config.example.toml)，不是本地设置。项目规则看 [AGENTS.md](../../../AGENTS.md)，当前范围和状态从[项目入口](../../../PROJECT_CURRENT.md)读取；旧文档按[路径身份路由](../../current/AAOS-AUTHORITY-ROUTES.json)辨认。

从仓库根目录查看 `docs/examples/codex/config.example.toml`，示例中的 `<project-root>` 指实际仓库根目录，不是本示例所在目录。无需将示例复制到 `.codex/` 或提交本地设置。

Minimal project pointer for Codex agents (AXC-030). This is NOT a Codex
configuration template: sandbox/approval/provider/reporting and global Git
rules are owned by official Codex defaults and the WORK-LAB user overlay.

This project runs standalone; WORK-LAB is an optional external coordinator
discovered via versioned protocol, never a runtime prerequisite.
