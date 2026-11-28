# 融合工作区来源

Owner 在当前对话确认「融合AionUi/DeepTutor/OpenMAIC它们三个的界面特色和布局」以及「不要再显示旧版界面了」，此前明确整套界面使用统一暗黑或统一纯白。决定见 [SUP-037](../../../DECISION_SUPERSESSION_LEDGER.yaml) 和 [Owner 决定第三十二节](../../../docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#fusion-workspace-default-20261128)。

Owner 随后明确「矢量LOGO」目录里的文件才是最新来源。融合工作区标题栏使用完整横版母版，两种主题共享同一文件。旧 PNG 及构建记录随原版本留档。[现行母版及文件身份](../../../docs/truth/NAMING_CONTRACT_V2.md#active-vector-brand) · [Owner 决定第三十三节](../../../docs/current/AAOS-OSS-INTEGRATION-DECISION-20261019.md#owner-vector-brand-20261128)

| 参考界面 | 项目本地参考文件 | AAOS 采用的布局 |
| --- | --- | --- |
| AionUi 文件工作区 | `AionUi-file-generation.png` | 左侧常驻导航，中央研究内容，右侧并排打开固定版本的资料 |
| DeepTutor 1.7.1 | `DeepTutor-1.7.1-reading-detail.jpg`、`DeepTutor-1.7.1-book-quiz.jpg` | 阅读与当前资料伴学并排，沿资料版本进入练习和反馈 |
| OpenMAIC 1.3.0 | `OpenMAIC-1.3.0-slides.jpg`、`OpenMAIC-1.3.0-desktop_interactive.jpg` | 独立场景目录、中央课堂、前后场景与讲解步进 |

以上参考画面位于项目本地的 `.project-local/runs/be268a2d33/aaos-reference-source-led-20261127/references/`。同一目录的 `工作区原型.html` SHA-256 为 `08bf39bdd3759f9241e056d91c2dd50fb95514eb39227ff5be83ba0caaa31001`。该原型以示例展示交互，正式实现通过现有 React 路由与 Core 接口读写。
