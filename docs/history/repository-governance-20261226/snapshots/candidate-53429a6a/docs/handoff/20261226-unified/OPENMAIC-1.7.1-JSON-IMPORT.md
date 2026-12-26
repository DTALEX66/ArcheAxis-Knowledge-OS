# OpenMAIC 1.7.1 格式 1 JSON 导入（受控子集）

基线 3b7ce9bc86993d404814ce1a8a45d562f209bde9；新增 `openmaic-1.7.1-manifest/v3` 来源适配身份，不替换既有 1.2.1/1.3.0/0.0.0 已保存课程，也不把来源声明冒称内容真实或全部运行兼容。

- 官方版本固定 [v1.7.1](https://github.com/THU-MAIC/OpenMAIC/releases/tag/v1.7.1), commit `5452b1bd5e4ad4c6488da237aaccaca23882ab82`。原件 [classroom-zip-types.ts](https://github.com/THU-MAIC/OpenMAIC/blob/5452b1bd5e4ad4c6488da237aaccaca23882ab82/packages/@openmaic/exporter/src/classroom-zip-types.ts) blob `6e38dfc339cba81cb89bcac62e52aaf0b54f4e66` 明确 `formatVersion=1`, `requiredCapabilities?`, `pblProjects?`；原件 [classroom-manifest.ts](https://github.com/THU-MAIC/OpenMAIC/blob/5452b1bd5e4ad4c6488da237aaccaca23882ab82/packages/@openmaic/exporter/src/classroom-manifest.ts) blob `c762bc1b90ac910cca4d9792e65cb29c47ef4f56` 本次以原字节运行生成合成文字/测验测试夹具 `frontend/src/test/fixtures/openmaicV17.json`，SHA256 `4b2509d8c908bcd477c570d0f6d6817e279f71c5a95568138878bc959d6f1673`。MIT 原件许可及来源，不增生产运行依赖。
- 目前只读新版本格式1纯文字幻灯片、有效单选/多选/短答题结构；沿用现有文本/画布/选择题本机参考评分严格合同。允许新版可选需求数组缺省或严格空数组，其他类型、非空 `requiredCapabilities`/`pblProjects`、未知字段/场景/媒体/动作/活动 HTML 均拒转换且不执行，允许单独保全原件。
- 新输入显式识别原有 1.2.1（固定原 adapter commit 6b83751… 的 package.json blob 91c72003…）、1.3.0、0.0.0 fallback 与 1.7.1；其他 appVersion 不再借旧 quiz-only reader 冒兼容。旧已保存 doc 仍按旧 adapter 身份读取原件、重算候选，不用新版本门禁推翻历史。1.7.1 新 adapter 使用独立 request/document identity 与固定 CAS、来源版本声明、upstream commit；保存前冻结原字节与候选，重开仍按原适配版本核 SHA 和候选全文。
- 权威 `packages/contracts/learning/v2/imported-course.schema.json` 增加严格互斥来源分支；旧 1.3.0 保持原来源字段，新 1.7.1 必须携带精确 commit，不允许混配版本/适配器。
- 此工作没有更改既有 Core 教学记录协议；`provider_learning::activity_shape` 当前仍只接受 OpenMAIC 1.3.0 无 grant。1.7.1 文档的原件来源 provenance 与本机学习作答协议版本是两个概念；保留已有本机 attempt 身份和参考评价，严禁把 1.7.1 解释为模型/多角色/完整外部运行时已接入。相关能力后续可独立扩展协议，不篡改历史。
- 仍待接入：新版完整 ZIP 媒体、PBL V3、HTML/脚本、图形/动态、多人、真实模型传输和版本兼容；未授权或不受支持时不静默降级为替代课件。现有 UI 的学习库入口、原件保全、预览/保存/重开和课程回放路径保持不变。
