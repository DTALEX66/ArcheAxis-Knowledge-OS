# 小栖统一朗读

用户要求小栖在陪伴会话、阅读区和课堂讲解使用同一声音，优先本地开源语音。当前选定用于接线的候选是 [Kokoro-82M-v1.1-zh](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh) 和[官方中文示例](https://huggingface.co/hexgrad/Kokoro-82M-v1.1-zh/blob/main/samples/make_zh.py)中的 `zf_001`。模型卡标注 Apache-2.0。未试听定稿，尚无真实推理通过证据，也未取得独占角色音色或个人授权结论。发行前另核依赖、音色来源、归属和分发条件。

## 实际边界

- 课堂的当前文字步骤、阅读/工作台/侧栏/完整会话中的小栖回答共用 `XiaoqiVoiceButton` 及 `presentation/xiaoqiVoice.ts`。只有点击才发起。一次只播一路。换会话、换步、改版本、离开页面、切换播放或停止均丢弃原响应。课包已有录音仍按原件播放，用户输入不会自动送读。
- 桌面命令在 `src-tauri/src/xiaoqi_voice.rs`。只接受主窗口的请求 ID 和文字，无前端自选路径、模型、音色或端点。Rust 管理一个临时子进程与超时，验证 24 kHz 单声道 PCM16 WAV，再交网页内存播放。语音不写业务库、学习进度或分数。未提供手机朗读。
- `services/python-workers/speech/xiaoqi_tts.py` 以只读本地资源运行，含离线变量、摘要检查及 Python 层网络和写入拦截。这些检查无法替代原生依赖的进程级隔离。当前本机未配置该语音包。Windows 能列出三个中文系统声音，均不自动替换小栖。历史语音识别模型和录音播放各自保持原用途。
- 调试版按仓库根的 `.project-local/runtime/xiaoqi-voice/` 查找，可执行版按程序旁 `runtime/xiaoqi-voice/` 查找。只在另获授权的隔离环境准备 `python/python.exe`、`model/config.json`、`model/kokoro-v1_1-zh.pth` 和 `model/voices/zf_001.pt`。需核对 PyTorch、kokoro、misaki 中文前端及 jieba 的离线兼容性，英文混排还需要本地英文资源。权重和音色完整 SHA-256 见脚本。仓库不含解释器、模型或已安装包。
- 浏览器仅验证了缺件提示、文字保留和静音 WAV 的解码、播放、停止。Rust 与 Python 用合成生成器验证字节流。实际音质、首响、频繁分段启动进程的延时、CPU 占用、中文多音字、英文和公式都待测。真实语音试验须单独授权。先以同一句合成内容在会话和课堂做盲听、断网、换页、重启、权限与资源占用检查。长讲解按需评估常驻受限进程，禁止擅自切换声音。
- 备选 [Qwen3-TTS 0.6B CustomVoice](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice) 有 Serena 等预置声音。替换会改音色、依赖、内存和启动成本，需重新确认音色及部署条件。当前未启用。

## 无模型回归

在已有依赖的隔离开发环境，按项目运行器传入下列测试。前端可用 `node frontend/node_modules/vitest/vitest.mjs run --root frontend XiaoqiVoice.test.tsx ConversationPanel.test.tsx OpenMaicSceneReader.test.tsx`。Python 对应 `tests/workers/test_xiaoqi_tts.py` 和 `tests/test_tauri_security_contract.py`。Windows 宿主使用 `scripts\ci\cargo_test.bat test --release --locked --offline --manifest-path src-tauri\Cargo.toml --bin ArcheAxis xiaoqi_voice`，须设置与当前前端构建一致的 Tauri overlay、构建目录和隔离 `ARCHEAXIS_PYTHON`。缺少指定解释器时管道测试可能未运行，不能按测试总数认定已验证。
