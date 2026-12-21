# 星环知识系统 · DOT 交接 2026-12-21

远端现行接续使用 **`integration/aaos-current`**，见[仓库治理](../../current/AAOS-CLOUD-REPOSITORY.md)和[现行候选](../../current/AAOS-INTEGRATION-CANDIDATE-20261221.md)。提交前先读实际分支、HEAD 与工作树。历史桌面封签 [6dace87b](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/commit/6dace87b5883b4c2892e21359ea71fb4d3c8d3e7) 和[历史手机交接 27006bfb](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/27006bfb2d6ee7d5f710fa650ffa404d88cf96f1/mobile/DOT-20261221.md)已被集成线继承；原远端分支已退役，历史验收仍按各自封签读取，未并入 main。

## 可直接交给云端 DOT

> 继续 AAOS（星环知识系统）。从本页、[当前入口](../../../PROJECT_CURRENT.md)、[运行规则](../../../AGENTS.md)、[权威第 0 节](../../../AUTHORITY.md)、[活动指针](../../current/AAOS-ACTIVE-EXECUTION.json)和[唯一执行记录](../../current/AAOS-UI-FIRST-EXECUTION-20261009.md#dot-handoff-1221)开始。读完[00 索引与 01～09](ledger/README.md)，重点核对[02 前后端联合验收](ledger/02-前后端接入与联合验收.md)和 03 入口表。先恢复下文唯一界面原件，完成本页自检。以真实用户使用顺序选择可运行的下一项，优先核对课堂和小栖统一朗读、历史名称及长内容，再逐项推进资料、学习、研究、AI 与协作。按编号对照已实现、真实接入、运行验证和最终验收。遇阻继续可执行的独立部分。不要只产出计划。
>
> 按当前用户授权写源码并做隔离合成验证。接口先查再复用。Rust Core 是业务写入方。并行任务按文件和数据目录隔离，避免重复测试。手机线另开检出，禁止向桌面树叠补丁。不要改变主线、历史证据、真实数据、服务端点或模型。上传本轮成果的授权不延续到下一次操作。打包、安装、真实模型调用、真实库、外发、删除、推送、正式合并与发布各自另核授权。

## 从没有本机缓存的检出开始

在桌面分支根执行。使用 Python 3.11 以上版本和 Node.js。这里的恢复只补登记的界面文件。首次完成后阅读恢复目录的 GUIDE.md，再从 current/src 修改。已有目录不相符时原地停止，保留双方，在干净检出复核。

```sh
git status --short --branch
git rev-parse HEAD
python -B -I -S -X utf8 scripts/maintenance/restore_dot_ui.py
python -B -I -S -X utf8 scripts/maintenance/verify_ui_authority.py
node .project-local/archives/frontend-ui/current/build.cjs
python -B -I -S -X utf8 docs/handoff/20261221-dot/check.py
```

[离线来源与恢复范围](../../../workspace/intake/20261221-ui-authority/dot/README.md)含七版源码，当前唯一版本为 SUP-042 选中的 Tide-Liquid r6，入口 SHA-256 为 `82d5a13b930343dfff69d036f4ca389b343edea3f2ea3e6ad715340bbb1d24d1`。原始 bc0d 与其余版本只供回溯。无原件或不符时标记 UI UNVERIFIED，先推进协议等独立工作。正式客户端修改在 frontend 和 src-tauri，禁止把原型演示操作当作正式功能。若后续改动当前设计，需要沿父版更新登记及可恢复材料。

## 本轮对话的决定与替代关系

1. 恢复本机源码开发、联动和合成验证。依据 30 组任务和 535 项索引逐项推进。保留 186 项原始能力、未来扩展、各平台方向与未完任务。未选中的历史方案不复活。
2. 用户多次指出旧图误作当前界面，尤其是研究旧页和“此材料的课堂”旧弹窗。只对照已核实的新界面。保留标题栏用户指定的 AAOS-2.svg 横标，桌面宽度分别为 236 和 272 CSS 像素。卡片同排底部和操作行对齐，长内容卡内滚动，末行和按钮能到达。按 SUP-043 只验 1280×800 默认窗口和 1920×1080 全屏，两种主题都查。不得恢复已退役桌面窗口的任务、截图或验收索引。
3. 统一产品文案。主界面、导入、练习、历史生成标题、配置、资源、诊断和辅助名称使用现行名称。保留用户原文、原始协议、第三方署名、历史回执和技术标识。新增入口也须检查故障、恢复和长标题状态。
4. [MINIMAX M3.1 FLASH 接收与 21 个问题](minimax/README.md)已区分可用工具、历史脚本和未经验证的意见。不要再次把旧分支工作树覆盖到当前源码。旧任务表需对照后续修正。
5. 小栖贯穿会话、阅读和课堂，使用同一套开源本地语音。当前仅完成接线、隔离用例和合成音频验证。详见[统一朗读的依赖与未验项](VOICE.md)。禁止将系统自带声音或录音播放记成小栖真实推理。
6. 手机交接以 68c9d8ef 为基线，第一层 bbbfe03d 为 17 路径原补丁，第二层 27006bfb 为 Windows 修正及接续材料。原分支保留。手机视觉检查将 AAOS_DESIGN_ROOT 指向已恢复原件的桌面检出根。非视觉可独立执行 `node --test mobile/check-lifecycle.mjs` 和 `node mobile/check-protocol.mjs`，后者需要已构建的 Rust example、浏览器和依赖。检查[手机命令与结果](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/blob/27006bfb2d6ee7d5f710fa650ffa404d88cf96f1/mobile/evidence/windows-dot-20261221.json)时保留初次失败。
7. 本轮为上传交接，保留公共仓库可复核的工程事实和脱敏决定。私人原始对话、机器路径、凭据、日志、数据库、模型、工具链和本机缓存不分发。平台分别记证。没有建立后台任务。

## 下一批的实际验收

| 入口 | 继续执行 |
| --- | --- |
| 课堂、小栖 | 用合成文字核对同一回复从历史与即时回执进入均只读一次，验证切换工作区、课程版本、问答和模型缺件。真实发声、性能、独立听评及许可仍缺。 |
| 全部界面 | 从入口表按动作核实已有端点，补缺口。覆盖旧版资料、异常、空态、键盘、长文、浅深主题及原生 DPI。88 个页面状态只覆盖样本，无法代表所有二级窗口。 |
| 资料和研究 | 沿 02 核查 A～G。加入同文跨版本、SRT 时间、PDF 行、表格单元格、失效定位、独立来源与同源修订，操作后重启并核对真实写入和副作用。 |
| 服务与数据 | 配置目录、计划过期、跨进程、授权撤回、取消、回滚、错误与用户提示均需实走。核对静态未映射项、生成合同、许可和条件禁用。模型目录不等于推理能力。 |
| 手机 P0 | 先在独立候选复验。共享 Core 同一写事务内复核有效授权，测试撤权后拒写且旧续点不变，再授权只收当前版本。正式宿主接入需另确认。Android 与 iOS 各做无提示首次、复用和旧入口找回。应用内选文件、导出后手动分享、系统注册接收分开验。真机通过前不推进 P1。 |
| 交付 | 对照 01、05、06 补相同候选上的证据。历史 B18、P19、B19、B20、原 Windows 和 Linux 记录只证明对应时点。CI、安装版、真实模型、真人使用、Owner 放行各自独立。 |

[验证摘录与实拍](evidence/checks.json)关联不同源码摘要。课堂有[缺语音包](evidence/mf-flow6b-voice-missing.png)、[合成音频播放](evidence/mf-flow6b-voice-fixture.png)、[长讲解末尾](evidence/mf-flow6long-step2-end.png)和[全屏](evidence/mf-flow6b-dark1920.png)。手机有[离线工作台](evidence/mobile-light.png)和[旧版定位](evidence/mobile-pdf-v1.png)。两者均为隔离浏览器验证。回退优先另建基线检出，保留本次分支、历史资料和回执。手机候选可直接停用，不反向修改共享库。
