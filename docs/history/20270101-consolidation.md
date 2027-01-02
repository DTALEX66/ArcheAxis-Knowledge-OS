# AAOS historical consolidation — 2027-01-01

This single index records preserved source identities and delivery boundaries. It is not a release announcement, recovery archive, or instruction to retain generated build artifacts.

## Preserved source ancestry

- Windows V0.1.0 BETA internal validation source: `2575239990cdbd8532dc3d5d225494b71cb80b92`, tree `2188552a1c6b3b37adaf45654941a9e603f46f81`.
- The original 14-commit chain was transferred intact. Historical merge `62d72be1616e1bfa3c665481b35409586b6e1b37` retains it as an actual Git parent, not a reconstructed snapshot.
- Historical merge `97d7d9fbe9d29093a2033c676d342ddc7dcb75de` additionally preserves previously public Mac diagnostic ancestry: `626776401464ca5b835be2fc54f0e153399df468`, `598e6f9ea0c414b30ce995311ae6bb574203e3da`, `78870011714cb54bcfe98fa0dee6d79ca7745537`. Each original commit was verified reachable from that merge.
- The four earlier frontend/worktree heads already belong to the historical ancestry; preserving source does not require another copy of their build outputs.
- See [the W04 validation summary](windows-v0.1-beta-w04-20270101/README.md) for the exact internal Windows scope. Raw validation files and current installer remain owner-controlled artifacts, not public Git binaries.

## Current candidate lines

| Purpose | Branch / commit | Actual qualification |
| --- | --- | --- |
| Existing protected main | `main` at `565ebfa04a694f0335e591cb6fa58d4772b51c11` | Authority reconciliation pending |
| Next internal BETA | `develop`, `0400843781aff23f083e97c226d6a2d5427620b5`, tree `157605ca2a3a9092ee957da48a6d3b272d17b228` | Unreleased V0.1.1 BETA source candidate; 56 scoped paths; product version alignment and full build/platform acceptance pending |
| Formal PDF/OCR/ASR and release notices | `work/aaos-formal-pdf-e053c4c`, `6a259bb10f8bc2396f4d8a2b3d6118f75ade962f`, tree `e053c4cb695af98bf37356d7eff966fedb95ebcf` | Separate 22-path source candidate; PyAV redistribution, formal native acceptance and public release remain HOLD |

Both candidate commits have the exact validated Windows source as their real Git parent. No release, installer publication, signature, or additional CI acceptance is implied by source retention.

## Retention

Keep the current authoritative source and necessary license/rights notices, exact source ancestry, and selected key validation evidence. Historical duplicate generated runtimes, build directories, caches, old installers, intermediate screenshots and ordinary temporary output are not permanent repository assets. Never retire unique source or rights material until its actual authorized preservation is verified. Local work allocations and protected release gates are outside this index.

## 2027-01-02 remote governance precheck (read-only snapshot)

The precheck observed 30 public branch refs, including 21 one-shot diagnostics. The permanent role boundary remains protected `main` (actual head `565ebfa04a694f0335e591cb6fa58d4772b51c11`; no V0.1 BETA public release), `develop` (actual next-build source candidate `0400843781aff23f083e97c226d6a2d5427620b5`, unreleased V0.1.1), and `archive/aaos-history` (observed head `77c6f9df4f51b62b98fbf067bc820bf406de4977`). The formal dependency/rights candidate remains a separate temporary qualification lane. [PR 337](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/pull/337) is open and blocked; [PR 334](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/pull/334) remains an open legacy draft. A source candidate, history commit or diagnostic conclusion is not a release approval.

### Already preserved original ref tips

Each tip below was an actual ancestor of the observed archive head (compare: zero commits ahead, exact tip was merge base). This makes it a candidate for ref retirement only after a new exact ref/usage/protection check and explicit retirement authorization; no deletion is implied here.

| Ref | Preserved original commit |
| --- | --- |
| `archive/w04-source-257523` | `2575239990cdbd8532dc3d5d225494b71cb80b92` |
| `diagnostic/aaos-mac-ios-32693091-once` | `626776401464ca5b835be2fc54f0e153399df468` |
| `work/aaos-macos-arm64-core-once-recovered-20261231` | `598e6f9ea0c414b30ce995311ae6bb574203e3da` |
| `work/aaos-macos-normal-startup-once-20261231` | `78870011714cb54bcfe98fa0dee6d79ca7745537` |

The archived `integration/aaos-current` tip `dde911ca434743d0312481afa4bd377a9e2c3ef1` is also reachable, but remains attached to open PR 334 and is not included in this retirement candidate list.

### One-shot diagnostics not yet part of that archive ancestry

The following exact public tips had terminal push runs and were not ancestors of the observed archive head. Retain the original commit graph and existing result boundaries, not duplicate installers or generated working trees. A later approved ancestry-only archive append must retain the archive tree, verify each original tip is reachable, and never promote the diagnostic workflow or product tree into the current authority.

| Diagnostic ref | Original tip | One-shot run conclusion |
| --- | --- | --- |
| `diagnostic/aaos-android-install-mobile-e4ef-kvm-once` | `225c5d142357b211170f6b0c4667c5c73b990c34` | [53167327309](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53167327309) · failure |
| `diagnostic/aaos-android-install-mobile-e4ef-once` | `b51787f333e56360467119e03c32ce8f9f5389f1` | [53166605866](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53166605866) · failure |
| `diagnostic/aaos-android-install-mobile-e4ef-runtime-once` | `ae3312b29b3ec3a0fc5124896a4a5a9db79f7942` | [53168731401](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53168731401) · failure |
| `diagnostic/aaos-android-install-mobile-e4ef-sdkmanager-once` | `d14ec2b40898c71ab28379b92eb207db0b96c6a9` | [53169614990](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53169614990) · failure |
| `diagnostic/aaos-ct2-cpu-win-eol-once-20270102` | `a6fc4a40d8c3fde3102817721e869b9cf9b09aaf` | [53168855752](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53168855752) · failure |
| `diagnostic/aaos-ct2-cpu-win-notices-once-20270102` | `f8dc2d65a80dfba9124d47f6510838be54eb6212` | [53172014149](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53172014149) · failure |
| `diagnostic/aaos-ct2-cpu-win-once-20270102` | `2f7bc8ad4083f420256da432f7b90c6063c15843` | [53168279831](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53168279831) · failure |
| `diagnostic/aaos-formal-pyav-lgpl-win-20270102-once` | `997d20ec4c073f9a2cc1facc052ff3596aeae419` | [53168250841](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53168250841) · failure |
| `diagnostic/aaos-formal-pyav-lgpl-win-keyring-20270102-once` | `ff140de9a76ea73f7000905241b7e6f2e7664b69` | [53169047013](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53169047013) · failure |
| `diagnostic/aaos-formal-pyav-lgpl-win-native-signature-20270102-once` | `91ce3f79da9f870bbacff92e5155bb44b5850641` | [53170151013](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53170151013) · failure |
| `diagnostic/aaos-ios-pwa-e4ef71fe-once` | `a67e9109ca82672700eda63eb617a25e6744cb95` | [53166871861](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53166871861) · failure |
| `diagnostic/aaos-ios-pwa-e4ef71fe-origin-preflight-once` | `bf53f44045e2f65a54235d455ffb2e079c3282cf` | [53170332791](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53170332791) · failure |
| `diagnostic/aaos-ios-pwa-e4ef71fe-runtime-preflight-once` | `85df4b07b3525085ae00529edb2901bde7bf2290` | [53168931624](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53168931624) · failure |
| `diagnostic/aaos-mac-direct-runtime-2188552-once` | `1aa00cc4a7be7af3450d0ed4f104787b0d0038ee` | [53143095112](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53143095112) · failure |
| `diagnostic/aaos-mac-direct-runtime-observation-2188552-once` | `bcbd238b7d1ae8b6640e4f47f62543ace7e5207b` | [53163937640](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53163937640) · failure |
| `diagnostic/aaos-mac-direct-runtime-owned-group-2188552-fix-once` | `44ead7cbfd03d397187bc1ba7b6d813b16ef4932` | [53167636260](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53167636260) · cancelled |
| `diagnostic/aaos-mac-host-2188552a-once` | `6ccc31338047aa5a80bbe039fddb1e9d778db53a` | [53120983472](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53120983472) · success |
| `diagnostic/aaos-mac-native-2188552-core-supervisor-once` | `7f561a94b7a755264dff3a78cf32c02785fcb20f` | [53139765044](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53139765044) · success |
| `diagnostic/aaos-mac-posix-owned-child-group-2188552-once` | `ad41fd0a3d990700144d0d50cf231d42c053852f` | [53165874905](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53165874905) · success |
| `diagnostic/aaos-mac-supervisor-owned-reap-2188552-once` | `803c0f5e216ca173ffce074a2bcd96358f72f094` | [53173871514](https://github.com/DTALEX66/ArcheAxis-Knowledge-OS/actions/runs/53173871514) · success |

A successful diagnostic run means only its exact recorded scope passed. In particular the Mac owned-reap Supervisor-only diagnostic is native synthetic-child verification, not a full Core, Host, business, installation, or release pass. Failed or cancelled runs remain negative evidence. Do not rerun them solely to retire a branch.

### Retirement boundaries

Preserve exact useful source history, small necessary rights/notice/SBOM and selected verification evidence through the authorized archive channels; avoid copying superseded generated binaries, caches or raw private material into public Git. Keep the current protected release gate and existing annotated tags unchanged. Recheck actual HEADs, open PR dependencies, active jobs and applicable protections before any separate ref, artifact or release-draft removal. This snapshot authorizes no deletion, publication, tag change, source promotion or CI dispatch.
