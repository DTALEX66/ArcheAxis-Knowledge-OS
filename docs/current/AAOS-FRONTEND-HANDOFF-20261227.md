# AAOS 前端交接（2026-12-27，DSH → DOT）

**状态：已冻结，供 DOT 独占接手。** 按 Owner 2026-12-27 分工调整，DSH 不再修改 `frontend/src/**`、UI/UX、视觉、设计规范或扩展槽界面；本提交是恢复基点，不是产品验收或视觉签收。DOT 可在其独立工作分支上从此基点继续，全部未解决界面问题见本文件第 3 节。

> **最新接续（2026-12-27）**：以下为 DSH 冻结交接原账，非 DOT 最新候选。DOT 独立前端源及实际证据、DSH 暂停边界、发布未过门禁只以[唯一执行记录 · DOT 当前候选](AAOS-UI-FIRST-EXECUTION-20261009.md#dot-frontend-current-20261227)为准；不要从旧交接快照重做 UI。

- 交接分支：`handoff/aaos-frontend-20261227`（唯一前端交接分支，基线 `88593db3d84934e68e2ca112923f530370e81031`）。
- 恢复标签：`frontend-handoff-20261227`（推送后由 DSH 建立；实际 SHA 以标签/远端引用为准，记录在私有归档 release 与最终交接消息中）。
- 基线权威：`PROJECT_CURRENT.md`、`AAOS-UI-AUTHORITY.json`（SUP-044）、SUP-046、SUP-045 §40.7。
- 证据归档：私有仓库 <https://github.com/DTALEX66/ArcheAxis-Knowledge-Archive> release `aaos-retirement-20261227` 的 `AAOS-frontend-handoff-evidence-20261227.zip`（逐项 SHA256 以该资产清单与本目录 `frozen-frontend-files.json` 为准；本机原始证据位于 `_AAOS-Final-Verify-20261226/ui-evidence/working-20261227/`，不提交 Git）。

## 1. 本次交接内容

### 1.1 前端源码与测试（19 个文件，全部在 `frontend/src`）

| 页面 | 文件 | 改动摘要 |
| --- | --- | --- |
| P16 互通 | `spaces/CanonicalExchangeSpace.tsx` | 导入成功后按回执自动打开该原件详情（填满右列）；去掉重复下一步指令与业务区 hash 前缀；空详情提示改写 |
| P16 互通 | `components/SingleOriginalImport.tsx` | 成功文案缩短；帮助行精简 |
| P21 画布 | `components/CanonicalExpressionBoard.tsx` | 工具栏命名分组（画布工具栏/节点与连线操作/画布视图）；节点按钮统一 `AaosButton`；第二个“100%”按钮改为“重置缩放”，仅保留 1 个百分比读数；缩放/适应/专注/Esc 原行为保留 |
| P21 画布 | `components/expression-board.css` | 工具组分隔；计数右对齐 |
| P07 课件/复盘 | `components/ImportedCoursePanel.tsx`、`ImportedCoursePanel.css` | 复盘/作答/课件状态去工程口吻；1600×900 默认右栏 428/474→428/428，不再截断“转换与呈现说明”；滚动 owner 不变 |
| P07 课件/复盘 | `components/OpenMaicCourseReview.tsx`、`adapters/openmaicCourse.ts`、`adapters/openmaicCourseV2.ts` | 说明改为普通中文；保留“参考答案由外部课件提供，尚未核验”等诚实边界与 native flow 断言词 |
| P19 设置 | `styles/surface-appearance.css` | 仅在高度 ≥851px 时收紧外观选项纵向节奏（851–1000 再加一档）；控件、顺序、滚动 owner 不变；1280×800 不套用 |
| P19 设置 | `components/ProviderPreview.tsx` | 明确“能力开关只表示已登记项可用，不等于已授权；当前运行未授权、未接入执行，也不会调用模型” |
| P19 设置 | `components/MaterialControls.tsx` | 背景图文件输入 `sr-only`→`hidden`，避免隐藏输入被动作命中统计当成目标 |
| 测试 | 7 个对应前端测试文件 | 补充真实行为/几何/结构断言；见 `git diff --stat` |

未改：`crates/`、`src-tauri/`、`package.json`/锁、路由、一级入口、依赖、SUP-044/046 视觉/光学实现；未新增能力 ID、菜单或按钮。

### 1.2 注册表、映射与交接文档

- [535 能力接口映射](AAOS-CAPABILITY-INTERFACE-MAP.md)（[CSV](AAOS-CAPABILITY-INTERFACE-MAP.csv)）：535 条全部覆盖，真实状态矩阵；`leafExecutionQualifiedHere=0`，**不是 535 全通过**。`RUNTIME_VERIFIED` 22 仅指 UI-01..UI-22 页面职责的旧原生 264 页面级限定回执，不是叶能力执行。
- [26 未来扩展槽与接入合同](AAOS-FUTURE-EXTENSION-SLOTS.md)（[JSON](AAOS-FUTURE-EXTENSION-SLOTS.json)）：F01–F26 全部 `PLANNED_NOT_INTEGRATED`；只给页面容器/扩展槽与注册、版本、权限、启停、失败降级、卸载、迁移、Core 拒错合同；不显示虚假可用按钮。
- [83 组件采用与供应链](AAOS-COMPONENT-ADOPTION.md)（[CSV](AAOS-COMPONENT-ADOPTION.csv)）：五级采用口径；完整融合 0 项；本轮只做路径存在性核对，未重跑组件。
- [OpenMAIC / DeepTutor 上游融合差距](AAOS-UPSTREAM-FUSION-GAPS.md)：2026-12-27 官方 release/tag 对比；OpenMAIC v1.3.0→v1.7.1、DeepTutor v1.7.1→v1.7.7 均仅局部融合；132 条研究记录（含重复 110+14+8）对应 CSV 为 [AAOS-RESEARCH-132-MAPPING.csv](AAOS-RESEARCH-132-MAPPING.csv)。
- [开放缺口与唯一后续入口](AAOS-OPEN-GAPS-20261227.md)：以基线收据为边界，MUST/ENH 分开；后续非界面修复结果由唯一执行记录登记。
- 生成器与校验：`scripts/maintenance/generate_capability_interface_docs.py --check`；测试 `tests/test_capability_interface_docs.py`。**不要手改生成文件**，改生成器后重生成；其源码扫描基线固定为 `88593db3`，不读取未提交前端改动。
- 主题漂移修正：新/无效偏好默认白色液态玻璃（`white`），可选 `black`，保留已保存的 `black`/`white`/`system`；已同步 `docs/current/AAOS-ACTIVE-EXECUTION.json#/theme_policy`、`config/product/UI_CONTRACT_V2.json`、`UI_V3_PRODUCT_ROADMAP.md` 与对应测试。代码读取器 `frontend/src/design-system/theme.ts` 原本即默认 white。

## 2. 真实测试结果（冻结源码上）

| 检查 | 结果 | 边界 |
| --- | --- | --- |
| `npx tsc --noEmit`（frontend） | exit 0 | 类型层面 |
| 34 个相关 vitest 文件 | **34 passed / 387 tests passed**（13.0s） | 浏览器组件/模拟桥；非原生 |
| 10 个设计/导航/主题文件 | **10 passed / 40 tests passed** | 同上 |
| 浏览器 264 路由矩阵（`matrix_fix.py --full`，Chromium 149 + 模拟 Tauri 桥） | **264/264 PASS**；scrollableStates 44、imageCount 16、fixtureWarnings 108 | 整仓 `run-execution.json` 因其他 agent 同时写 docs/tests 为 INVALIDATED/source_consistent=false；`frontend/src` 矩阵期间无变动（快照为证）；矩阵早于 10:53 的 `MaterialControls` hidden 收尾，预计仅 P19 controls 计数少 1，命中/布局不变，未重跑 |
| P19 定向几何（1920/1600/1280 × 四风格） | 1920：20 动作/14 窗内，命中 **11→14/14**；1600：**8/8**；1280：5/5；滚轮到底 `scrollTop==max`；默认背景组底边在内滚区上方约 5.23px | 浏览器 Playwright DPR=1；原生 WebView2 120 DPI 未复核；1920 余量约 2–3px |
| P16 定向流程 | 导入→自动读详情；详情卡 344px；重复指令消失；直接阅读仅 1 处；资格区仍 3×部分+1×未执行、无执行按钮 | 浏览器模拟桥；真实宿主耗时未测 |
| P21 定向流程 | 百分数读数 1 个、无“100%”按钮；缩放 100→125→150→重置 100；fit/专注/Esc/保存/底部滚轮通过 | 浏览器模拟桥；原生外观未复测 |
| P07 定向流程 | 1600 右栏 428/474→428/428；展开说明滚轮到底；工程化词去除，保留诚实边界 | 多题/长历史、1280 单列未验 |
| 注册表/文档门 | 生成器 `--check` exit 0；`test_capability_interface_docs.py + test_documentation_authority_index.py` 25 passed；`verify_ui_authority.py` exit 0；`check_document_authority.py` exit 0；`check_repository_conventions.py` exit 0；`check_path_conventions.py` exit 0；`check_h01_source_trace.py` structure PASS（严格模式 3 件缺失输出仍 UNVERIFIED，exit 1 保留） | 完整 pytest/Rust/Tauri/前端全量/安装器/云端 CI 未由本次前端交接执行 |

## 3. DOT 接手的未解决事项（不得读成已通过）

1. **原生未复测**：上述均为浏览器 + 模拟桥；`88593db` 的原生 264/六组业务回执未因新前端自动更新。最终联合原生验收由双方合流后另行执行。
2. **P19 余量**：1920 高度下默认首屏底边余量仅约 2–3px；原生若比浏览器再矮 3px+，“选择本机背景图”可能重新落入窗内带。`native_p19.py` 仍把“能力开关已关闭”当硬前提（默认真实态是开启但未授权/未绑定/未接入执行），该 probe 判据未在本交接修改，需由非界面/probe 负责人在合流时按真实状态修正，不能删断言或假造授权。
3. **P19 其他**：`导入配色 JSON` 的 `sr-only` 输入滚到底时仍可能被旧探针计 1 miss；1280×800 未套用新密度；其他高度、任意壁纸、动效、键盘/辅助技术未验。
4. **P16**：自动 `source_import → source_get → source_original` 多一次读；真实批量/多文件/慢盘耗时未测；只 mock `source_import` 的调用方需更新。
5. **P21**：多节点/连线/长标签/超大图与画布内滚动混合未验；统一后按钮尺寸/圆角外观变化需原生复查。
6. **P07**：多题/长历史/历史版本、1280 单列未验；为兼容旧 `native_flows_v3.py` 保留的“候选/固定版本 V1”等文案未彻底工程化去除（改 probe 需另行审阅）。
7. **更广**：`review-f3` 中非本任务页（如 P05 固定引文提示）未改；全部 535 叶能力、185 互通方向、26 未来项、7 类真人、99/100 对抗与视觉满分均未由本交接完成。当前证据不足以晋升 main/release。
8. **矩阵限定**：见第 2 节 INVALIDATED 与 hidden 收口两处说明；DOT 若重建干净树可复跑。

## 4. 运行方法与复现

```powershell
# 前端类型与单测（项目根）
cd frontend
npx tsc --noEmit
npx vitest run <HANDOFF 列出的相关测试文件>

# 定向浏览器探针（需 ARCHEAXIS_RUN_ROOT 指向新的临时 run；venv 用项目既有 .project-local）
$env:ARCHEAXIS_RUN_ROOT = "<new-run-dir>"
& "..\.project-local\build\be268a2d33\venv\Scripts\python.exe" -B -X utf8 "<evidence-dir>\p19_geometry.py" --label repro
# 同类：p16_flow.py / p21_flow.py / p07_flow.py / matrix_fix.py（--full 经 scripts/runtime/dev.py --run-id 启动）
```

- 证据脚本/报告在私有归档 `AAOS-frontend-handoff-evidence-20261227.zip`：`HANDOFF.md`、`README.md`、`metrics-summary.csv`、`frozen-frontend-files.json`、`artifacts/`、`matrix-fix/`（不含 run 缓存/依赖）。
- 工具链：Node v24.21.0、npm 11.19.0、Chromium 149.0.7827.55 / Playwright 1.61.0、Python 3.12.13。未安装新依赖。

## 5. 权威入口与下一步

- 现状、计划与接口：[PROJECT_CURRENT.md](../../PROJECT_CURRENT.md) 与 [唯一执行记录](AAOS-UI-FIRST-EXECUTION-20261009.md#recovery-1227)。
- DOT 从本分支继续 UI/UX；DSH 在非界面分支 `fix/aaos-backend-20261227` 继续 Core/后端/数据/合同/互通/安装/退役。两分支不得互相覆盖；最终合流另走门禁与联合验收。
- 本文件是交接记录，不是新的产品定义或验收放行。
