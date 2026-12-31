# AAOS independent external receipt verifier (fresh recovery)

This candidate complements the saved SOURCE_ONLY Mac Host v2 patch (preimage 550e3035aad59c420eb79742fbb782dae6efa09f; postimage 512485110d0dada141cb2d93f7709347f54f2881). It does not change/run the production Host. Current v2 source avoids circular Host/runtime-manifest hash and retains its Apple signature/Team/product and pinned runtime manifest checks.

Release authority must independently supply a genuine approved public key SHA-256 pin, the public key, detached signature and exact signed UTF-8 receipt. Never compute the approved fingerprint from a key supplied beside an untrusted receipt. This verifier does not register or generate production signing credentials; no signing command exists in production. Receipt contains exactly: schema archeaxis.macos-final-packaging-receipt/v2, source_tree, target, bundle_identifier (com.archeaxis.workspace), signing_team, final_host_sha256, runtime_manifest_sha256, final_artifact_sha256. Digest of exact signed receipt bytes is checked using OpenSSL detached verification against the independently approved key. Immutable snapshots avoid rereading a mutable caller-supplied receipt or key; strict duplicate, unknown and invalid identity checks reject untrusted data.

Genuine Mac actual verification additionally checks Apple codesign --verify --deep --strict, TeamIdentifier and product; exact regular Host/manifest paths, v2 runtime manifest syntax/non-self-reference, lipo target architecture, final Host/manifest/artifact digests, then repeats strict signature and final digest identity check. No native check off Darwin. This is an external receipt identity gate, not a complete release gate: the actual artifact must still be extracted/mounted and its contained bundle independently matched, real signed app launch/installation/restart/Keychain/worker/business/native UI and notarization separately qualified. Full producer/staging and a genuine independently approved signer remain HOLD. No external signed receipt is provided in this package.

Example, only on a future authorized Mac with genuine release proof:
```
python3 verify_signed_packaging_receipt.py --bundle /absolute/verified/ArcheAxis.app \
  --artifact /absolute/verified/ArcheAxis.dmg --receipt /absolute/receipt.json \
  --signature /absolute/receipt.sig --public-key /absolute/approved-key.pem \
  --approved-key-sha256 <INDEPENDENT_AUTHORITY_PIN> --expected-source-tree <APPROVED_TREE> \
  --expected-team <APPROVED_TEAM> --expected-target aarch64-apple-darwin
```

Current archive: valid Python syntax only, native Mac and actual receipt NOT_RUN. Earlier separate 7/7 synthetic tests came from a lost file version; do not transfer that result to this recovered source until explicit new tests are verified. The current source has no production credentials, no mock acceptance in production, no CI or remote action.
