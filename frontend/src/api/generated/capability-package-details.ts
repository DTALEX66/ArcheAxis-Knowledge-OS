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
      "sha256": "0171f48bd54e0fa2bc19e11409e718569c5d8e3a4b6015800e372d9725fc8d2f"
    },
    {
      "path": "config/capability-map.v1.json",
      "sha256": "b2c4ea6002460dcc8ff769ecd4a753a3df770df8a8b011c8ebf2c3b5137a903b"
    },
    {
      "path": "config/capability-packages/pdf-extract.manifest.json",
      "sha256": "8d2bc18ec2a9ff7be3db6df2dcc7c85f7e754a84bbc05c1976105c153b2749d0"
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
      "sha256": "169e052277b59a2418e6231808a66c4374296293781aa6553a94db617abfced6"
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
      "sha256": "5ddb467491540e4d7cea28572b3a08eb9adfd0fe7e8cecc24291c67a93a3439b"
    }
  ],
  "entries": [
    {
      "identity": {
        "schema": "archeaxis.capability-package/v1",
        "package_id": "archeaxis.pdf-extract",
        "version": "0.2.0",
        "sha256": "8d2bc18ec2a9ff7be3db6df2dcc7c85f7e754a84bbc05c1976105c153b2749d0"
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
              "sha256": "0171f48bd54e0fa2bc19e11409e718569c5d8e3a4b6015800e372d9725fc8d2f"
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
