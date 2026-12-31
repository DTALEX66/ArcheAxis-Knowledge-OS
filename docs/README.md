# 文档导航

先读[文档职责索引](DOCUMENTATION_AUTHORITY_INDEX.md)，按[活动指针](current/AAOS-ACTIVE-EXECUTION.json)选择当前合同与范围。实施结果只读[唯一执行记录](current/AAOS-UI-FIRST-EXECUTION-20261009.md)，换会话从[当前交接](current/AAOS-AGENT-HANDOFF-CURRENT.md)接续；文档身份由[路由登记](current/AAOS-AUTHORITY-ROUTES.json)核对。

- 产品原则：[产品身份 V2.3](truth/PRODUCT_IDENTITY_V2.md)、[人和 AI 双学习的唯一闭环 V3](truth/CLOSED_LOOP_DEFINITION.md)、[项目合同](../PROJECT_CONTRACT.yaml)、[替代账本](../DECISION_SUPERSESSION_LEDGER.yaml)。
- 工程入口：[当前架构](architecture/CURRENT_ARCHITECTURE.md)、[运行交付](RUNTIME_DELIVERY_AUTHORITY_INDEX.md)、[验证规则](VERIFICATION_POLICY.md)。
- 路径与资源：[目录权威](DIRECTORY_AUTHORITY_INDEX.md)、[共享库和模型工具链](SHARED_RESOURCE_PATH_INDEX.md)。
- 原件与历史：[资料索引](../AAOS-资料索引.md)、[统一历史入口](history/README.md)。

本页不复制阶段结论、旧交接或版本绑定测试数字。历史文档、导入设计和研究供体保留来源身份，不能覆盖当前授权，也不代表产品已实现或已验收。

## 目录用途与兼容路径

按调用方查找下列路径。构建和运行仍按[运行交付索引](RUNTIME_DELIVERY_AUTHORITY_INDEX.md)。

| 路径 | 作用 | 使用方式 |
| --- | --- | --- |
| [`frontend/`](../frontend/) · [`src-tauri/`](../src-tauri/) · [`crates/`](../crates/) | 正式 React/Tauri 桌面源码和 Rust Core | 新贡献从当前架构和运行交付索引进入。 |
| [`app/`](../app/) | 旧 Python FastAPI 兼容实现 | [scripts/launch/](../scripts/launch/) 中的 `run_all.bat`、`run_all.sh`、`run_windows.bat`、`run_windows.ps1` 都是兼容入口。 |
| [`apps/`](../apps/) | 保留的 Avalonia 桌面路径和供体 | 不是 `app/` 的副本，也不是正式宿主。 |
| [`inspiration_research/`](../inspiration_research/) | 研究输入的 Python 可导入包 | Python 导入使用下划线。 |
| [`Inspiration-Research/`](../Inspiration-Research/) | 旧检出启动路径；其 `api.py` 指向上面的可导入包 | CI 仍检查该路径。Git 实际名称有大写和连字符，不是第二套研究实现。 |
| [`docs/current/`](current/) · [`docs/history/`](history/) · [`workspace/intake/`](../workspace/intake/) | 当前导航、历史冻结证据、来源与交接 | 有日期不等于已失效；是否现行以活动指针和文档路由为准。 |
| [桌面交付脚本](../desktop/scripts/) | Windows 装配与验证 | 发布流程仍引用 NSIS、分发和 ZIP 验证脚本。 |
| [知识库兼容包](../knowledge_base/) · [集成测试](../integration-tests/) | 既有导入与测试 | nightly 与测试路由仍引用，保留路径。 |
| [服务](../services/) · [共享代码](../shared/) · [共享合同](../shared-contracts/) | 解析、课堂、传输及接口约束 | 运行时和测试按现有声明取用。 |
| [能力蓝图](current/AAOS-CAPABILITY-BLUEPRINT.md) | 现行分类 | 原始资料和旧编号见[替换说明](history/aaos-capability-blueprint-20261213/README.md)。 |

原 [GitHub 交付参考](history/root-entry-normalization-20261213/GITHUB_DELIVERY.md)保留历史正文。现行交付读[运行与交付索引](RUNTIME_DELIVERY_AUTHORITY_INDEX.md)，维护规则读[经验教训](LESSONS_LEARNED.md)，历史附件从[资料入口](../AAOS-资料索引.md)查找。
