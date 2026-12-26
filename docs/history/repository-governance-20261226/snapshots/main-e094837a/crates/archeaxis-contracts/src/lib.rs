//! Shared vNext contracts. Vocabulary is generated from the canonical JSON
//! Schemas, not hand-maintained copies. Run generate_vocabulary.py --check
//! to detect drift; shared JSON cases exercise actual language parsers.
pub mod canvas_export;
pub mod loss_receipt;
pub mod project_handoff;
pub mod project_handoff_preview;
pub mod project_observer;
#[path = "generated/ui_host.rs"]
pub mod ui_host;

#[path = "generated/vocabulary.rs"]
mod vocabulary;
pub use vocabulary::*;
