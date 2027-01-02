# Mac runtime assembly, after independent preparation

`assemble_macos_runtime.py` is a new offline **prestage-to-runtime producer**, using the
existing independent `verify_macos_prestage.py`. It does not use the old
self-reference seal status (the checked-in Host already uses v2). It must not be
used as a signer, dependency installer, final app packager or release validator.

Supply all of the following independently:

- Native target Mac (Intel or ARM64), genuine already signed Core/Supervisor
  binaries named with the target suffix, exact worker/shared sources, and
  prepared signed CPython 3.12.10 framework with the exact production lock
  installed in its regular site-packages directory. The approved plan must pin
  every actual member and internal safe framework link; obtain it independently
  from authorized build/release inputs, never generate it from untrusted files.
- Exact source Git repository (the specified commit, lock, configuration and
  worker/donor blobs must already be locally accessible). Genuine independently
  approved native and framework Team identifiers in the existing pre-stage plan.
- Exact offline wheel archives from the existing lock for the complete selected
  target production closure. The producer actually resolves that closure with
  frozen offline uv, checks hashes, versions, filename/METADATA/WHEEL tags,
  installed distribution identities and RECORD paths/hashes. No new wheel
  source build or arbitrary replacement is accepted. Intel cryptography 49.0.0
  lacks the official locked compatible wheel; it cannot be skipped or silently
  downgraded. Prepare a separately approved lock-compatible solution before
  retrying that target.
- An official uv executable with independently pinned SHA-256 and the approved
  minimum deployment version. The build environment needs its existing
  `packaging` library. Framework Mach-O members must include the actual target
  architecture and pass strict genuine signed identity checks; package RECORDs
  must describe final bytes. Do all necessary upstream preparation and nested
  signing **before** approving the pre-stage plan. The producer itself never
  modifies the signing inputs or installs packages.

On the approved Mac, only with those inputs:

```
python3 scripts/release/macos_preflight/assemble_macos_runtime.py \
  --stage-root /absolute/approved/prestage --source-repo /absolute/source \
  --approved-plan /absolute/approved-plan.json --wheelhouse /absolute/locked-wheels \
  --uv-executable /absolute/approved/uv --uv-sha256 <INDEPENDENT_UV_SHA256> \
  --minimum-macos <APPROVED_TARGET_MINIMUM> --output-root /absolute/new/rt-macos
```

The output must not exist. The command verifies the original and copied stage
before producing the runtime-only v2 manifest and exact SHA pin. It preserves
framework-internal symlinks under the independent inventory and strict Apple
signature; the Host's v2 regular-file-only map deliberately does not list those
links or the Host/manifest itself.

A success receipt is only `RUNTIME_STAGED_V2_PIN_ONLY`. The Mac Host still
requires the authorized compile-time manifest pin and signing Team, actual
Tauri assembly/signing order, independent final receipt and signature,
installation, restart/worker/UI/business verification, and formal notarization
where applicable. Never use a synthetic test or a Linux invocation as a
production seal, signed application or native acceptance claim.
