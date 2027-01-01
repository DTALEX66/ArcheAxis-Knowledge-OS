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
