# AAOS 新会话交接

从 `integration/aaos-current` 的实时 HEAD 继续。先核本地修改、已有运行与云端分支，保留未提交成果。按 [当前状态](../../PROJECT_CURRENT.md)、[权威入口](../../AUTHORITY.md)、[活动执行](AAOS-ACTIVE-EXECUTION.json)、[最新进度](AAOS-UI-FIRST-EXECUTION-20261009.md#joint-qualification-20261229) 和[替代台账](../../DECISION_SUPERSESSION_LEDGER.yaml)确定工作范围。

<a id="new-chat-prompt"></a>
## 新会话可复制提示词

```text
只做 AAOS。先核对 integration/aaos-current 和工作树，读取 PROJECT_CURRENT.md、AUTHORITY.md、AAOS-ACTIVE-EXECUTION.json 和最新执行记录。SUP-052 将本轮合流验证限定在 work/aaos-final-20261229。按已冻结的 A/B 来源和实际候选回执复核，避免重复开发、重复触发 CI 或恢复旧任务队列。
SUP-049 优先于 SUP-048 的窗口要求，恢复 SUP-043。主验默认非最大化 1280×800 和全屏 1920×1080，P03/P05 另复核 1600×900。最大化、还原和退出全屏按操作记录。工作台、我的资源、资料库、学习库、研究库、AI 库、协作固定单行，品牌和工具保持完整。两种材质同结构。
保留 P01–P23、四库、535 项能力位置及其中的 F01–F26。按正式职责解析页面、命令、旧链接、Dock 和恢复。资料库 P02、阅读 P03、导入 P16、历史 P20、我的资源 P23。失效目标明示，禁止挂载旧整页表单。旧计划、截图、失败及附加尺寸均不产生任务。
只按[现行版本与发布边界](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-version-and-no-release-20261228)及当前授权继续：未来 V0.1 仅规划；本轮不发布、不建发布标签、不改实际版本号。原生操作、真实 Core、模型纠错、移动端、安装、正式安全和人工验收分别记录。不得因既有回执而推定发布、清理或合并许可。
```

## 有效索引

- [SUP-049](AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-desktop-correction-20261228) · [单一界面登记](AAOS-UI-AUTHORITY.json) · [个人资源与验收矩阵](AAOS-PERSONAL-RESOURCES-20261228.md#desktop-review-sup049)。
- [产品与双向学习](../truth/CLOSED_LOOP_DEFINITION.md) · [能力映射](AAOS-CAPABILITY-INTERFACE-MAP.md) · [未来位置](AAOS-FUTURE-EXTENSION-SLOTS.md)。
- [云端仓库治理](AAOS-CLOUD-REPOSITORY.md) · [正式协议](AAOS-PRODUCTION-HTTP-CONTRACT-20261021.md) · [文档路径](AAOS-AUTHORITY-ROUTES.json)。

<a id="ui-authority-1221"></a>
<a id="learning-pause-1220"></a>
<a id="aaos-r19c-pause-1220"></a>
<a id="handoff-integrity-20261205"></a>
<a id="project-timeline"></a>
<a id="retired-history-20261205"></a>
## 仅供追溯

[冻结来源与映射](../history/owner-dialogue-20261019/README.md)保留最初决定的核对路径。

[历史分支](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/tree/archive/aaos-history)保存历史原件。可按需核对[整理前交接及旧锚点](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/30eac6ce65d04ca48eb7db308958d4a812573e34/docs/current/AAOS-AGENT-HANDOFF-CURRENT.md)和[原执行记录](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/30eac6ce65d04ca48eb7db308958d4a812573e34/docs/current/AAOS-UI-FIRST-EXECUTION-20261009.md)。沿用旧链接只为查证当时的范围与证据。完整 V3 状态仍为 `PARTIAL`。
