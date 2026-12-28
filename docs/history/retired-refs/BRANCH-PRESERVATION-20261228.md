# 2026-12-28 分支历史保全记录（非现行产品入口）
    
范围：星环知识系统 / ArcheAxis Knowledge。该记录仅位于 `archive/aaos-history`，用于保全诊断分支与旧工作分支提交可达性，不把诊断源码并入现行产品，不代表发布完成。历史分支原树及原有文件字节保持不变，仅新增本文。时间以北京时间 2026-12-28 为准。

- 归档前历史头：`7087a94e2869bff30548adb33c769e2446deba69`，tree `535b8b5c6f861f501d74a3b7f900cfaacb4dc994`
- 当前权威候选：`integration/aaos-current` at `8d78b12cdf29b35b7698c00de37d97761a231e25`，正式发行 HOLD。
- 既存受保护主线：`main` at `d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0`；已由此前历史分支可达。未改主线、未更新标签、未绕过门禁。

## 已有历史可达的旧工作分支
| 分支 | 固定提交 | 说明 |
|---|---|---|
| `codex/aaos-unified-20261226-handoff` | `3b7ce9bc86993d404814ce1a8a45d562f209bde9` | 已从此前历史分支可达，退役前再次核验 |
| `dot/aaos-frontend-20261227` | `52da48567a61a9bbffc8d65580c0b87016cfd234` | 已从此前历史分支可达，退役前再次核验 |
| `fix/aaos-backend-20261227` | `31defbdfc5ca9230dd176f73a05ed413f3c31380` | 已从此前历史分支可达，退役前再次核验 |
| `fix/aaos-recovery-20261227` | `88593db3d84934e68e2ca112923f530370e81031` | 已从此前历史分支可达，退役前再次核验 |
| `handoff/aaos-frontend-20261227` | `318643c01a62a98ff72f5db02df3b80849f4a5b8` | 已从此前历史分支可达，退役前再次核验 |
| `release/aaos-authority-20261226` | `d484b3c975b5c6a2afb2c8be8f7fbbbe39105cd0` | 已从此前历史分支可达，退役前再次核验 |
| `work/aaos-dsh-backend-20261225` | `afbfb9e07feb46a6b1747fe373e07dfba9d0d4ba` | 已从此前历史分支可达，退役前再次核验 |
| `work/aaos-governance-20261226` | `a986936afc0d265432eafd42ae1e24cbd5e1188b` | 已从此前历史分支可达，退役前再次核验 |
| `work/aaos-governance-merge-preview-20261226` | `0c23b377141fa11e72da39cb01285062a254b866` | 已从此前历史分支可达，退役前再次核验 |

## 诊断证据保全
| 分支 | 源码固定提交 | 正式诊断证据 |
|---|---|---|
| `dot/aaos-visual-evidence-20261228` | `01f0418bc0edb9dbb0bbdb16345b837f113add01` | [Run 52247007210](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/52247007210)；artifact 18031396124 232783322 B，SHA256 `ba92a5bbd6a6b6a34cc4fd7ee1b8ad60e4854ede6489b2a9f64ca0eab53bd3e7`；184桌面、48 PWA、42 深态真实浏览器截图，合成业务范围，不是真机或正式发行。原证已另行保全。 |
| `work/aaos-p23-scale-20261228` | `7dcae29f0ef4425f63e7bc7474ac6b21725a0707` | [Run 52241569974](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/52241569974)；artifact 18029445291 22838 B，SHA256 `d44cae3436191556d5ed6f8aaacd7baede4f22fc0696e7b4e896f5c98ed56b61`；[Run 52241048603](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/52241048603) artifact 18027988195 18014 B，SHA256 `1f00187171f10ef52300811eb54945e47c0f935bb072a1b31b6a5ec830d73c63`。真实 Rust 合成域规模诊断，单事务原型未进入产品。原证已另行保全。 |

两诊断提交作为此历史保全提交的额外父提交，确保完整祖先可达，而非将其文件混入归档树或现行产品。源路径与证据的获取可通过固定提交及相应工作流。已有原件不修改。本记录本身不声称分支已删除；只有再次核可达性、未合PR、保护与原证后才退役指针，保留对应固定提交作为恢复依据。正式 PR #334 及主线发行资格独立，不因历史归档而通过。
