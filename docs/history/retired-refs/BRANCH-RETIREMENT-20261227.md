# AAOS 历史分支保护索引（2026-12-27 UTC）

2026-12-27 14:23 UTC（北京时间22:23）原远端12分支快照。原Git对象及提交历史通过归档祖先保留；不把旧源树覆盖到新版本。当前仅追加历史保护索引，不删除分支、标签或草稿发布，不代表功能或发布验收通过。

|原分支|原 tip SHA|原 tree SHA|阶段/内容|归档父/祖先|
|---|---|---|---|---|
|archive/aaos-history|838f683e43c1e601d8c9c3ed3692b95c7df627d7|0706c09270205efc90c1c721a38acfa1fce78aaa|12-26恢复历史226原件|P1|
|codex/aaos-unified-20261226-handoff|3b7ce9bc86993d404814ce1a8a45d562f209bde9|0b4388fcb10654400fffd8b355ce98baddf45700|12-26整合交接|P1/P2|
|dot/aaos-frontend-20261227|52da48567a61a9bbffc8d65580c0b87016cfd234|40715cfd6874646f590373879b7c84035b71cd40|12-27前端/手机候选（尚未正式发布）|P2|
|fix/aaos-backend-20261227|31defbdfc5ca9230dd176f73a05ed413f3c31380|0a87ca1d484f4ac3ff7edffa44ab29cd71b013ea|12-27独立后端验证改动|P3|
|fix/aaos-recovery-20261227|88593db3d84934e68e2ca112923f530370e81031|3c990485e5cb46b1159f4b0c4636ea04be7b498a|12-26/27恢复基线|P2/P3|
|handoff/aaos-frontend-20261227|318643c01a62a98ff72f5db02df3b80849f4a5b8|5f59aeb5db4b8ecb39e4717a1030dcfcd89ded71|12-27前端交接|P2|
|integration/aaos-current|0c23b377141fa11e72da39cb01285062a254b866|80ecc2caa41dbf90495a13ce7721d1a6dc2a0687|12-26旧整合预览|P1/P2|
|main|d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0|1cde8bb9e869fa6aab89fcf8bf5e4aebd3c44f07|12-26原正式权威C2|P2|
|release/aaos-authority-20261226|d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0|1cde8bb9e869fa6aab89fcf8bf5e4aebd3c44f07|同旧main|P2|
|work/aaos-dsh-backend-20261225|afbfb9e07feb46a6b1747fe373e07dfba9d0d4ba|08b9185f87e7a98230dd927173baa904af035901|12-25 DSH R4.1|P1|
|work/aaos-governance-20261226|a986936afc0d265432eafd42ae1e24cbd5e1188b|99ff2f6bc4b745292ad48aced3edbc4badeaf50a|12-26目录治理归档|P1/P2|
|work/aaos-governance-merge-preview-20261226|0c23b377141fa11e72da39cb01285062a254b866|80ecc2caa41dbf90495a13ce7721d1a6dc2a0687|同旧整合预览|P1/P2|

归档第一父 P1=838f683e43c1e601d8c9c3ed3692b95c7df627d7；第二父 P2=52da48567a61a9bbffc8d65580c0b87016cfd234；第三父 P3=31defbdfc5ca9230dd176f73a05ed413f3c31380。保留原历史226份原件目录 tree 15ec1b069f2f4e177a651540db391319edd54c75、已有归档内容与5个标签及3个草稿发布。下一步待真实前后端、双端视觉、原生客户端和云端恢复验收完成，再将最新权威版本与main同步，确认旧分支均可从归档恢复后清理多余分支。当前未将本地尚未提交的DSH文件误记为云端已归档。
