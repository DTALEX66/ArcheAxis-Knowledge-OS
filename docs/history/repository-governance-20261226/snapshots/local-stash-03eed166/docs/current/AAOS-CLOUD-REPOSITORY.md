# 云端仓库治理

[稳定主线](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/main) · [现行集成](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/integration/aaos-current) · [历史归档](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)

这里管理仓库入口和引用，不定义产品能力，也不替代验收门槛。 文件身份及旧路径见[文档路由登记](AAOS-AUTHORITY-ROUTES.json)。

| 引用 | 用途 | 禁止混淆 |
| --- | --- | --- |
| `main` | 稳定基线，接收已授权且同一候选验收通过的变更 | 不能作为未验候选的完成凭据 |
| `integration/aaos-current` | 唯一长期现行集成线；在独立工作树做可追溯变更 | 不等于正式版本或公开安装包 |
| `archive/aaos-history` | 原分支提交和标签原对象的历史保全与恢复 | 不合入主线、不作为构建或发布入口 |

- [现行候选登记](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/integration/aaos-current/docs/current/AAOS-INTEGRATION-CANDIDATE-20261221.md)只写受测范围和待验事项；实际远端用 `git ls-remote --heads origin` 读取，不用旧分支名或静态 SHA 猜测当前状态。
- [历史索引](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/README.md)、[引用清单](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/refs.json)和[标签原对象](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/archive/aaos-history/docs/history/branch-consolidation-20261221/tag-objects.json)可恢复原分支和精确附注标签。退役前先确认归档覆盖原对象及使用者，再核对远端未前移。不要用删除记录代替归档。
- `history-archive` 与 `integration-current` 是已建立的非发布检查点，不使用 `v*` 版本命名。建立或迁移 Git Tag 与公开发布是不同动作；新的正式版本仍按独立授权和验收执行。原 Release 的下架不会删除 Git Tag。现有 `tag-protection` 对 `refs/tags/v*` 禁止更新和删除；整理标签不构成修改防护规则的常设许可。
- 新源码改动与验证索引写在现行集成；不提交私库、凭据、本机运行路径、缓存或原始日志。历史证据保留原日期、原路径、原提交与原结论。
- 仓库目录、生成产物和归档的落点统一沿[目录权威索引](../DIRECTORY_AUTHORITY_INDEX.md#现行仓库目录校验)核对。目录台账通过只表示登记一致，不授予写入通道，也不代表真机或发布放行。

## 合入主线前

桌面、Core 与手机在同一候选上分层验证；业务写入仍由 Rust Core 承担。权威界面、项目合同和验收定义继续从 [现行入口](../../PROJECT_CURRENT.md)进入。发布冻结保持不变；云端构建或设备记录不能替代 Windows 实机与真机验收。 不借治理便利改动 CI、签章、验收条件或历史，也不默许发布。
