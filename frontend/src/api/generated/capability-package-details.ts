// Generated from exact builtin manifest and public validator inputs. Declaration only.
import type { CapabilityManifestIdentity, CapabilityPackageManifest } from './capability-package';
export type CapabilityPackageDetail = {
  identity: CapabilityManifestIdentity; manifest: CapabilityPackageManifest; source_path: string;
  validation: 'VALIDATED_DECLARATION'; host_version: string;
  source_authenticity: 'UNVERIFIED'; qualification: 'UNKNOWN'; runtime: 'UNKNOWN';
};
export type CapabilityPackageDetailProjection = {
  sources: { path: string; sha256: string }[]; entries: CapabilityPackageDetail[];
};
export const CAPABILITY_PACKAGE_DETAILS: CapabilityPackageDetailProjection = {
  "sources": [
    {
      "path": "THIRD_PARTY_NOTICES.md",
      "sha256": "60b423f466722af60803cbe7370c8dec4af3b80979e6e5c55e02b6db398fa247"
    },
    {
      "path": "config/capability-map.v1.json",
      "sha256": "b2c4ea6002460dcc8ff769ecd4a753a3df770df8a8b011c8ebf2c3b5137a903b"
    },
    {
      "path": "config/capability-packages/pdf-extract.manifest.json",
      "sha256": "371c3c6f1a4c1b90c1d7fd5ec2c3a765775d99c53ce53c66e21c1aa59d79ed90"
    },
    {
      "path": "crates/archeaxis-api/Cargo.toml",
      "sha256": "adf6e33aa1d3cc02ac27a0ffc77297f09415126532c6e58f2abb969a4151205e"
    },
    {
      "path": "docs/current/OSS-ABSORPTION-SURFACE-CROSSWALK-20261008.json",
      "sha256": "cdf7819c9c64e4551c8b88e450707b7e5d4340f0f5349fd187d0bc44f007cf97"
    },
    {
      "path": "packages/contracts/v1/core-document.schema.json",
      "sha256": "f665ff4d8b4a85f259f0f650c5a71eef205e2e88809aed86a7cd8f473b4d77ec"
    },
    {
      "path": "packages/contracts/v1/worker-protocol.schema.json",
      "sha256": "5d11be05a3f0fec44214f11330658dbda084a6f0b6947bbf780d7bbab6a6f314"
    },
    {
      "path": "packages/contracts/v2/capability-package.schema.json",
      "sha256": "248b38fbaf6ce16b87e7acdd4395f4515ba082977da0d6538fe8c14f9ac02d2f"
    },
    {
      "path": "pyproject.toml",
      "sha256": "90462386772355e2940a7e7c8e8dc38300a17fb72eba9bd05e2443a45f563c94"
    },
    {
      "path": "scripts/contracts/check_capability_package_details.mjs",
      "sha256": "6b7912de3a2e4a116cd07244f99a8b09527c4c465c82e75133648a194aeef2aa"
    },
    {
      "path": "scripts/contracts/generate_capability_package_details.py",
      "sha256": "2052cf501e2f0dff90afbb0f24386da07c7be93666761c4b363f927655866cf5"
    },
    {
      "path": "scripts/contracts/validate_capability_package.py",
      "sha256": "608a7b74f2958155a804ff487b830e86244d774626ccab0e9d186ca5eab89e79"
    },
    {
      "path": "services/python-workers/routes.json",
      "sha256": "8b7e1114290f3cc50e4dfa55fe6179404a47e16e1f897d8f9a38cdb497c4529e"
    },
    {
      "path": "uv.lock",
      "sha256": "7093fd43b60b6d7924c82db5a7dca69a11b695423b3a14d505d1167b042c9d47"
    }
  ],
  "entries": [
    {
      "identity": {
        "schema": "archeaxis.capability-package/v1",
        "package_id": "archeaxis.pdf-extract",
        "version": "0.2.0",
        "sha256": "371c3c6f1a4c1b90c1d7fd5ec2c3a765775d99c53ce53c66e21c1aa59d79ed90"
      },
      "manifest": {
        "schema": "archeaxis.capability-package/v1",
        "declaration": "DECLARATION_ONLY",
        "package_id": "archeaxis.pdf-extract",
        "version": "0.2.0",
        "capability_ids": [
          "CAP-0020"
        ],
        "resource_keys": [
          "pypdfium2",
          "pdfplumber",
          "pdfminer-six"
        ],
        "contribution_points": [
          "format_conversion"
        ],
        "compatibility": {
          "host_versions": {
            "minimum": "0.1.0",
            "maximum_exclusive": "1.0.0"
          },
          "contract_refs": [
            {
              "path": "packages/contracts/v1/core-document.schema.json",
              "sha256": "f665ff4d8b4a85f259f0f650c5a71eef205e2e88809aed86a7cd8f473b4d77ec"
            },
            {
              "path": "packages/contracts/v1/worker-protocol.schema.json",
              "sha256": "5d11be05a3f0fec44214f11330658dbda084a6f0b6947bbf780d7bbab6a6f314"
            }
          ]
        },
        "runtime_capabilities": [
          "pdf.extract"
        ],
        "permissions": {
          "requested": [
            "selected_source.read",
            "derived_artifact.propose"
          ],
          "data_scope": "explicit_selected_objects_only",
          "network": "none",
          "cost": "none",
          "explicit_grant_required": true,
          "canonical_writer": "rust_core_only",
          "credential_handling": "host_reference_only",
          "local_to_cloud_fallback": "explicit_grant_only",
          "grants_execution": false,
          "grants_knowledge_acceptance": false
        },
        "dependencies": [
          {
            "resource_key": "pypdfium2",
            "requirement": "required",
            "version_range": null
          },
          {
            "resource_key": "pdfplumber",
            "requirement": "required",
            "version_range": null
          },
          {
            "resource_key": "pdfminer-six",
            "requirement": "required",
            "version_range": null
          }
        ],
        "license": {
          "expression": null,
          "review": "UNVERIFIED",
          "notice_refs": [
            {
              "path": "THIRD_PARTY_NOTICES.md",
              "sha256": "60b423f466722af60803cbe7370c8dec4af3b80979e6e5c55e02b6db398fa247"
            }
          ]
        },
        "inputs": [
          {
            "kind": "raw_asset_reference",
            "contract": {
              "path": "packages/contracts/v1/core-document.schema.json",
              "sha256": "f665ff4d8b4a85f259f0f650c5a71eef205e2e88809aed86a7cd8f473b4d77ec"
            },
            "max_bytes": 1048576
          }
        ],
        "outputs": [
          {
            "kind": "document_reference",
            "contract": {
              "path": "packages/contracts/v1/core-document.schema.json",
              "sha256": "f665ff4d8b4a85f259f0f650c5a71eef205e2e88809aed86a7cd8f473b4d77ec"
            },
            "max_bytes": 1048576
          }
        ],
        "lifecycle": {
          "cancellation": "host_propagated",
          "exit": "bounded_cleanup",
          "timeout_ms": 120000,
          "unknown_result": "preserve_unknown_no_auto_retry",
          "cleanup_evidence": "required_before_confirmed_exit"
        },
        "fallback": {
          "mode": "unavailable",
          "losses": [],
          "automatic": false
        },
        "update": {
          "strategy": "reviewed_replacement_only",
          "rollback": "preserve_previous_identity_and_originals",
          "canonical_data_migration": false
        }
      },
      "source_path": "config/capability-packages/pdf-extract.manifest.json",
      "validation": "VALIDATED_DECLARATION",
      "host_version": "0.1.0",
      "source_authenticity": "UNVERIFIED",
      "qualification": "UNKNOWN",
      "runtime": "UNKNOWN"
    }
  ]
};
