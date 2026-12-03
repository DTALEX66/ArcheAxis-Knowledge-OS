//! JSON Canvas export for imported Canvas files and saved expressions.
//! Declarations stay in place. Explicit bundle export also retrieves pinned local files.
use crate::document::{self, Error};
use crate::object_reference::{self, Reference};
use archeaxis_contracts::canvas_export::{
    MAX_RESOURCE_BYTES, MAX_RESOURCES, conflicting_paths, valid_resource_path,
};
use archeaxis_store_sqlite::raw_objects;
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet, HashSet};

const POSITION_ATTR: &str = "archeaxis_canvas_positions";
const POSITION_SCHEMA: &str = "archeaxis.canvas-positions/v1";
const NODE_SIZES_ATTR: &str = "archeaxis_canvas_node_sizes";
const NODE_SIZES_SCHEMA: &str = "archeaxis.canvas-node-sizes/v1";
const EDGE_ENDPOINT_ATTR: &str = "archeaxis_canvas_edge_endpoints";
const EDGE_ENDPOINT_SCHEMA: &str = "archeaxis.canvas-edge-endpoints/v1";
const NODE_ORDER_ATTR: &str = "archeaxis_canvas_node_order";
const NODE_ORDER_SCHEMA: &str = "archeaxis.canvas-node-order/v1";
const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PositionEdits {
    schema: String,
    source_id: String,
    source_revision: String,
    positions: Vec<NodePosition>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NodePosition {
    node_id: String,
    x: i64,
    y: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SizeEdits {
    schema: String,
    source_id: String,
    source_revision: String,
    sizes: Vec<NodeSize>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NodeSize {
    node_id: String,
    width: i64,
    height: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EdgeEndpointEdits {
    schema: String,
    source_id: String,
    source_revision: String,
    edges: Vec<EdgeEndpoint>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EdgeEndpoint {
    edge_id: String,
    from_node_id: String,
    to_node_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NodeOrder {
    schema: String,
    source_id: String,
    source_revision: String,
    node_ids: Vec<String>,
}

struct CanvasEdits {
    positions: Option<PositionEdits>,
    sizes: Option<SizeEdits>,
    edge_endpoints: Option<EdgeEndpointEdits>,
    node_order: Option<NodeOrder>,
}

impl CanvasEdits {
    fn read(editor: &Value) -> Result<Self, Error> {
        Ok(Self {
            positions: position_edits(editor)?,
            sizes: size_edits(editor)?,
            edge_endpoints: edge_endpoint_edits(editor)?,
            node_order: node_order(editor)?,
        })
    }

    fn require_source(&self, source_id: &str, revision: &str) -> Result<(), Error> {
        if self
            .positions
            .as_ref()
            .is_some_and(|edits| edits.source_id != source_id || edits.source_revision != revision)
        {
            return Err(invalid(
                "Canvas position edits require the document's fixed .canvas source",
            ));
        }
        if self
            .sizes
            .as_ref()
            .is_some_and(|edits| edits.source_id != source_id || edits.source_revision != revision)
        {
            return Err(invalid(
                "Canvas size edits require the document's fixed .canvas source",
            ));
        }
        if self
            .edge_endpoints
            .as_ref()
            .is_some_and(|edits| edits.source_id != source_id || edits.source_revision != revision)
        {
            return Err(invalid(
                "Canvas edge endpoint edits require the document's fixed .canvas source",
            ));
        }
        if self
            .node_order
            .as_ref()
            .is_some_and(|order| order.source_id != source_id || order.source_revision != revision)
        {
            return Err(invalid(
                "Canvas node order requires the document's fixed .canvas source",
            ));
        }
        Ok(())
    }

    fn apply(self, canvas: &mut Value) -> Result<(), Error> {
        if self.positions.is_some() || self.sizes.is_some() {
            apply_geometry(canvas, self.positions, self.sizes)?;
        }
        if let Some(edge_endpoints) = self.edge_endpoints {
            apply_edge_endpoints(canvas, edge_endpoints)?;
        }
        if let Some(order) = self.node_order {
            apply_node_order(canvas, order)?;
        }
        Ok(())
    }
}

fn invalid(message: &'static str) -> Error {
    Error::Invalid(message)
}

fn string<'a>(value: &'a Value, key: &str) -> Result<&'a str, Error> {
    value[key]
        .as_str()
        .ok_or(invalid("canvas string field is missing or invalid"))
}

fn color(value: &Value) -> bool {
    value.as_str().is_some_and(|s| {
        matches!(s, "1" | "2" | "3" | "4" | "5" | "6")
            || (s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit()))
    })
}

fn optional_choice(value: &Value, key: &str, choices: &[&str]) -> Result<(), Error> {
    if let Some(v) = value.get(key) {
        if !v.as_str().is_some_and(|s| choices.contains(&s)) {
            return Err(invalid("invalid canvas optional enum"));
        }
    }
    Ok(())
}

fn validate(canvas: &Value) -> Result<(), Error> {
    if !canvas.is_object() {
        return Err(invalid("canvas root must be an object"));
    }
    let empty = Vec::new();
    let nodes = match canvas.get("nodes") {
        Some(v) => v
            .as_array()
            .ok_or(invalid("canvas nodes must be an array"))?,
        None => &empty,
    };
    let edges = match canvas.get("edges") {
        Some(v) => v
            .as_array()
            .ok_or(invalid("canvas edges must be an array"))?,
        None => &empty,
    };
    if nodes.len() > 5000 || edges.len() > 10000 {
        return Err(invalid("canvas export node or edge budget exceeded"));
    }
    let mut ids = HashSet::new();
    for node in nodes {
        let id = string(node, "id")?;
        if id.is_empty() || !ids.insert(id) {
            return Err(invalid("canvas node IDs must be unique and nonempty"));
        }
        for field in ["x", "y", "width", "height"] {
            let n = node[field]
                .as_i64()
                .ok_or(invalid("canvas geometry must be integer"))?;
            if matches!(field, "width" | "height") && n < 1 {
                return Err(invalid("canvas size must be positive"));
            }
        }
        if node.get("color").is_some_and(|v| !color(v)) {
            return Err(invalid("invalid canvas color"));
        }
        match string(node, "type")? {
            "text" => {
                string(node, "text")?;
            }
            "file" => {
                string(node, "file")?;
                if node
                    .get("subpath")
                    .is_some_and(|v| !v.as_str().is_some_and(|s| s.starts_with('#')))
                {
                    return Err(invalid("canvas file subpath must begin with #"));
                }
            }
            "link" => {
                string(node, "url")?;
            }
            "group" => {
                for field in ["label", "background"] {
                    if node.get(field).is_some() {
                        string(node, field)?;
                    }
                }
                optional_choice(node, "backgroundStyle", &["cover", "ratio", "repeat"])?;
            }
            _ => return Err(invalid("unsupported canvas node type")),
        }
    }
    let mut edge_ids = HashSet::new();
    for edge in edges {
        let id = string(edge, "id")?;
        if id.is_empty() || !edge_ids.insert(id) {
            return Err(invalid("canvas edge IDs must be unique and nonempty"));
        }
        if !ids.contains(string(edge, "fromNode")?) || !ids.contains(string(edge, "toNode")?) {
            return Err(invalid("canvas edge target is missing"));
        }
        for field in ["fromSide", "toSide"] {
            optional_choice(edge, field, &["top", "right", "bottom", "left"])?;
        }
        for field in ["fromEnd", "toEnd"] {
            optional_choice(edge, field, &["none", "arrow"])?;
        }
        if edge.get("color").is_some_and(|v| !color(v)) {
            return Err(invalid("invalid canvas edge color"));
        }
        if edge.get("label").is_some() {
            string(edge, "label")?;
        }
    }
    Ok(())
}

fn block_text(node: &Value, depth: usize) -> Result<String, Error> {
    if depth > 32 {
        return Err(invalid("canvas text nesting exceeds budget"));
    }
    match node["type"].as_str() {
        Some("text") => Ok(string(node, "text")?.to_owned()),
        Some("hardBreak") => Ok("\n".to_owned()),
        Some("paragraph" | "codeBlock") => {
            let mut result = String::new();
            if let Some(content) = node.get("content") {
                for child in content
                    .as_array()
                    .ok_or(invalid("canvas text block content must be an array"))?
                {
                    if !matches!(child["type"].as_str(), Some("text" | "hardBreak")) {
                        return Err(invalid(
                            "canvas mapped text block contains unsupported rich content",
                        ));
                    }
                    result.push_str(&block_text(child, depth + 1)?);
                }
            }
            Ok(result)
        }
        _ => Err(invalid(
            "canvas text mapping requires a paragraph or code block",
        )),
    }
}

fn position_edits(editor: &Value) -> Result<Option<PositionEdits>, Error> {
    let Some(value) = editor["attrs"].get(POSITION_ATTR) else {
        return Ok(None);
    };
    let edits: PositionEdits = serde_json::from_value(value.clone())
        .map_err(|_| invalid("invalid Canvas position edits"))?;
    if edits.schema != POSITION_SCHEMA || edits.positions.is_empty() || edits.positions.len() > 5000
    {
        return Err(invalid("invalid Canvas position edit schema or count"));
    }
    Ok(Some(edits))
}

fn size_edits(editor: &Value) -> Result<Option<SizeEdits>, Error> {
    let Some(value) = editor["attrs"].get(NODE_SIZES_ATTR) else {
        return Ok(None);
    };
    let edits: SizeEdits =
        serde_json::from_value(value.clone()).map_err(|_| invalid("invalid Canvas size edits"))?;
    if edits.schema != NODE_SIZES_SCHEMA || !(1..=5000).contains(&edits.sizes.len()) {
        return Err(invalid("invalid Canvas size edit schema or count"));
    }
    Ok(Some(edits))
}

fn apply_geometry(
    canvas: &mut Value,
    position_edits: Option<PositionEdits>,
    size_edits: Option<SizeEdits>,
) -> Result<(), Error> {
    let mut positions = BTreeMap::new();
    for position in position_edits.into_iter().flat_map(|edits| edits.positions) {
        if position.node_id.is_empty()
            || positions
                .insert(position.node_id, (position.x, position.y))
                .is_some()
        {
            return Err(invalid(
                "Canvas position node IDs must be unique and nonempty",
            ));
        }
    }
    let mut sizes = BTreeMap::new();
    for size in size_edits.into_iter().flat_map(|edits| edits.sizes) {
        if !(1..=MAX_SAFE_INTEGER).contains(&size.width)
            || !(1..=MAX_SAFE_INTEGER).contains(&size.height)
        {
            return Err(invalid("Canvas node sizes must be positive safe integers"));
        }
        if size.node_id.is_empty()
            || sizes
                .insert(size.node_id, (size.width, size.height))
                .is_some()
        {
            return Err(invalid("Canvas size node IDs must be unique and nonempty"));
        }
    }
    for node in canvas
        .get_mut("nodes")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        let id = string(node, "id")?;
        let position = positions.remove(id);
        let size = sizes.remove(id);
        if position.is_none() && size.is_none() {
            continue;
        }
        // The source passed validate(), so its original geometry is integral.
        let (x, y) =
            position.unwrap_or_else(|| (node["x"].as_i64().unwrap(), node["y"].as_i64().unwrap()));
        let (width, height) = size.unwrap_or_else(|| {
            (
                node["width"].as_i64().unwrap(),
                node["height"].as_i64().unwrap(),
            )
        });
        for (start, size) in [(x, width), (y, height)] {
            let safe = -MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER;
            if !safe.contains(&start)
                || !start
                    .checked_add(size)
                    .is_some_and(|end| safe.contains(&end))
            {
                return Err(invalid("Canvas geometry exceeds safe integer bounds"));
            }
        }
        if position.is_some() {
            node["x"] = json!(x);
            node["y"] = json!(y);
        }
        if size.is_some() {
            node["width"] = json!(width);
            node["height"] = json!(height);
        }
    }
    if !positions.is_empty() {
        return Err(invalid(
            "Canvas position identifies an unknown original node",
        ));
    }
    if !sizes.is_empty() {
        return Err(invalid("Canvas size identifies an unknown original node"));
    }
    Ok(())
}

fn edge_endpoint_edits(editor: &Value) -> Result<Option<EdgeEndpointEdits>, Error> {
    let Some(value) = editor["attrs"].get(EDGE_ENDPOINT_ATTR) else {
        return Ok(None);
    };
    let edits: EdgeEndpointEdits = serde_json::from_value(value.clone())
        .map_err(|_| invalid("invalid Canvas edge endpoint edits"))?;
    if edits.schema != EDGE_ENDPOINT_SCHEMA || edits.edges.is_empty() || edits.edges.len() > 10000 {
        return Err(invalid("invalid Canvas edge endpoint edit schema or count"));
    }
    Ok(Some(edits))
}

fn apply_edge_endpoints(canvas: &mut Value, edits: EdgeEndpointEdits) -> Result<(), Error> {
    let node_ids: HashSet<_> = canvas["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|node| node["id"].as_str())
        .collect();
    let mut replacements = BTreeMap::new();
    for edit in edits.edges {
        if !node_ids.contains(edit.from_node_id.as_str())
            || !node_ids.contains(edit.to_node_id.as_str())
        {
            return Err(invalid(
                "Canvas edge endpoint identifies an unknown original node",
            ));
        }
        let endpoints = (edit.from_node_id, edit.to_node_id);
        if edit.edge_id.is_empty() || replacements.insert(edit.edge_id, endpoints).is_some() {
            return Err(invalid("Canvas edge edit IDs must be unique and nonempty"));
        }
    }
    for edge in canvas
        .get_mut("edges")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        if let Some((from, to)) = replacements.remove(string(edge, "id")?) {
            edge["fromNode"] = json!(from);
            edge["toNode"] = json!(to);
        }
    }
    if !replacements.is_empty() {
        return Err(invalid(
            "Canvas endpoint edit identifies an unknown original edge",
        ));
    }
    Ok(())
}

fn node_order(editor: &Value) -> Result<Option<NodeOrder>, Error> {
    let Some(value) = editor["attrs"].get(NODE_ORDER_ATTR) else {
        return Ok(None);
    };
    let order: NodeOrder =
        serde_json::from_value(value.clone()).map_err(|_| invalid("invalid Canvas node order"))?;
    if order.schema != NODE_ORDER_SCHEMA || !(2..=5000).contains(&order.node_ids.len()) {
        return Err(invalid("invalid Canvas node order schema or count"));
    }
    Ok(Some(order))
}

fn apply_node_order(canvas: &mut Value, order: NodeOrder) -> Result<(), Error> {
    let nodes = canvas["nodes"]
        .as_array_mut()
        .ok_or(invalid("original Canvas nodes are required"))?;
    let invalid_permutation =
        || invalid("Canvas node order must contain every original node ID exactly once");
    if nodes.len() != order.node_ids.len() {
        return Err(invalid_permutation());
    }
    let mut original = nodes
        .iter()
        .enumerate()
        .map(|(index, node)| (node["id"].as_str().unwrap(), index))
        .collect::<BTreeMap<_, _>>();
    let indices = order
        .node_ids
        .iter()
        .map(|id| original.remove(id.as_str()).ok_or_else(invalid_permutation))
        .collect::<Result<Vec<_>, _>>()?;
    if indices.iter().copied().eq(0..nodes.len()) {
        return Err(invalid(
            "omit Canvas node order when using the original order",
        ));
    }
    *nodes = indices
        .into_iter()
        .map(|index| std::mem::take(&mut nodes[index]))
        .collect();
    Ok(())
}

fn load_original(conn: &Connection, source_id: &str, revision: &str) -> Result<Value, Error> {
    let source: Option<(String, String)> = conn
        .query_row(
            "SELECT sha256,original_name FROM sources WHERE source_id=?1",
            [source_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    let (digest, name) = source.ok_or(Error::NotFound)?;
    if revision != digest || !name.to_lowercase().ends_with(".canvas") {
        return Err(invalid(
            "canvas export requires the matching .canvas source revision",
        ));
    }
    let raw = raw_objects::read_bounded(conn, &digest, 8 * 1024 * 1024)?;
    serde_json::from_slice(raw.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(&raw))
        .map_err(|_| invalid("original canvas is not valid JSON"))
}

pub(crate) fn validate_canvas_editor(
    conn: &Connection,
    id: &str,
    editor: &Value,
) -> Result<(), Error> {
    let edits = CanvasEdits::read(editor)?;
    if edits.positions.is_none()
        && edits.sizes.is_none()
        && edits.edge_endpoints.is_none()
        && edits.node_order.is_none()
    {
        return Ok(());
    }
    let (source_id, revision): (Option<String>, Option<String>) = conn.query_row(
        "SELECT source_id,source_revision FROM documents WHERE document_id=?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let (Some(source_id), Some(revision)) = (source_id, revision) else {
        return Err(invalid(
            "Canvas edits require the document's fixed .canvas source",
        ));
    };
    edits.require_source(&source_id, &revision)?;
    let mut canvas = load_original(conn, &source_id, &revision)?;
    validate(&canvas)?;
    edits.apply(&mut canvas)
}

/// `attrs.canvas_node_id` on every current top-level text block is mandatory.
/// A missing/deleted/duplicate/extra mapping fails instead of reverting old text.
pub fn rebuild(canvas: Value, editor: &Value) -> Result<Value, Error> {
    rebuild_with_edits(canvas, editor, CanvasEdits::read(editor)?)
}

fn rebuild_with_edits(
    mut canvas: Value,
    editor: &Value,
    edits: CanvasEdits,
) -> Result<Value, Error> {
    validate(&canvas)?;
    edits.apply(&mut canvas)?;
    let mut replacements = BTreeMap::new();
    for block in editor["content"]
        .as_array()
        .ok_or(invalid("canvas export requires document content"))?
    {
        let id = block["attrs"]["canvas_node_id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(invalid(
                "every canvas document block requires an explicit canvas_node_id",
            ))?;
        if replacements
            .insert(id.to_owned(), block_text(block, 0)?)
            .is_some()
        {
            return Err(invalid("duplicate canvas text node mapping"));
        }
    }
    if let Some(nodes) = canvas.get_mut("nodes").and_then(Value::as_array_mut) {
        for node in nodes {
            if node["type"] == "text" {
                let text = replacements
                    .remove(node["id"].as_str().unwrap())
                    .ok_or(invalid("canvas text node has no current document mapping"))?;
                node["text"] = json!(text);
            }
        }
    }
    if !replacements.is_empty() {
        return Err(invalid(
            "canvas mapping does not identify an original text node",
        ));
    }
    Ok(canvas)
}

pub fn export(conn: &Connection, snapshot: &Value) -> Result<Value, Error> {
    export_document(conn, snapshot, false)
}

pub fn export_with_bound_files(conn: &Connection, snapshot: &Value) -> Result<Value, Error> {
    export_document(conn, snapshot, true)
}

fn export_document(
    conn: &Connection,
    snapshot: &Value,
    include_bound_files: bool,
) -> Result<Value, Error> {
    if snapshot["source_id"].is_null()
        && let Some(canvas) = crate::expression::static_canvas(&snapshot["editor_json"])?
    {
        validate(&canvas)?;
        return response(
            snapshot,
            &canvas,
            "AUTHORED_EXPRESSION_STATIC_LAYOUT",
            "immutable_saved_expression_layout",
            json!([
                {"code":"integer_geometry","message":"Canvas dimensions and positions are rounded to whole pixels."},
                {"code":"media_reference_only","message":"Media captions become text nodes. Original media identities remain in the manifest; media files are not packaged."},
                {"code":"snapshot_context_only","message":"Expression context and engine descriptors remain in the saved editor snapshot. The Canvas is static."}
            ]),
        );
    }
    let source_id = snapshot["source_id"]
        .as_str()
        .ok_or(invalid("canvas export requires an immutable source"))?;
    let revision = string(snapshot, "source_revision")?;
    let editor = &snapshot["editor_json"];
    let edits = CanvasEdits::read(editor)?;
    edits.require_source(source_id, revision)?;
    let has_positions = edits.positions.is_some();
    let has_sizes = edits.sizes.is_some();
    let has_edge_endpoints = edits.edge_endpoints.is_some();
    let has_node_order = edits.node_order.is_some();
    let rebuilt = rebuild_with_edits(load_original(conn, source_id, revision)?, editor, edits)?;
    let mut loss = json!([{"code":"json_serialization","message":"JSON whitespace and key ordering may differ; node and edge array order and unknown fields are preserved."},
        {"code":"text_node_plain_projection","message":"Mapped paragraph/code-block visible text and hard breaks replace Canvas Markdown text; link hrefs, bold/other rich-text marks and code-block language are not serialized as Markdown formatting. Exact editor JSON is retained in this manifest."},
        {"code":"references_only","message":"File, link and background declarations are preserved without opening targets or packaging attachments."}]);
    if has_positions {
        let message = if has_sizes {
            "Explicitly saved node x/y positions replace original coordinates independently of the saved size projection."
        } else if has_edge_endpoints {
            "Only explicitly saved node x/y positions replace original coordinates. Node sizes, asset references and unknown fields are preserved."
        } else {
            "Only explicitly saved node x/y positions replace original coordinates. Node sizes, edges, asset references and unknown fields are preserved."
        };
        loss.as_array_mut()
            .unwrap()
            .push(json!({"code":"node_positions_projected","message":message}));
    }
    if has_edge_endpoints {
        loss.as_array_mut().unwrap().push(json!({"code":"edge_endpoints_projected","message":"Only explicitly saved fromNode and toNode IDs replace original endpoints. Edge sides, end styles, labels, order and unknown fields are preserved."}));
    }
    if has_node_order {
        loss[0]["message"] = json!(
            "JSON whitespace and key ordering may differ. Edge array order and unknown fields are preserved."
        );
        loss.as_array_mut().unwrap().push(json!({"code":"node_order_projected","message":"The explicitly saved complete node order replaces the source node array order. The nodes retain their IDs and other saved or original values."}));
    }
    if has_sizes {
        loss.as_array_mut().unwrap().push(json!({"code":"node_sizes_projected","message":"Explicitly saved width and height replace dimensions on matching original nodes. Asset declarations and unknown fields are preserved."}));
    }
    let (scope, mapping) = match (has_positions, has_edge_endpoints) {
        (true, true) => (
            "TEXT_NODE_PLAIN_TEXT_POSITIONS_AND_EDGE_ENDPOINTS",
            "immutable_source_structure_with_current_explicit_text_position_and_edge_endpoint_mappings",
        ),
        (false, true) => (
            "TEXT_NODE_PLAIN_TEXT_AND_EDGE_ENDPOINTS",
            "immutable_source_structure_with_current_explicit_text_and_edge_endpoint_mappings",
        ),
        (true, false) => (
            "TEXT_NODE_PLAIN_TEXT_AND_POSITIONS",
            "immutable_source_structure_with_current_explicit_text_and_position_mappings",
        ),
        (false, false) => (
            "TEXT_NODE_PLAIN_TEXT_ONLY",
            "immutable_source_structure_with_current_explicit_text_node_mappings",
        ),
    };
    let (scope, mapping) = if has_node_order {
        let scope = scope.strip_suffix("_ONLY").unwrap_or(scope);
        (
            format!("{scope}_AND_NODE_ORDER"),
            format!("{mapping}_and_node_order"),
        )
    } else {
        (scope.to_owned(), mapping.to_owned())
    };
    let (scope, mapping) = if has_sizes {
        let scope = scope.strip_suffix("_ONLY").unwrap_or(&scope);
        (
            format!("{scope}_AND_NODE_SIZES"),
            format!("{mapping}_and_node_sizes"),
        )
    } else {
        (scope, mapping)
    };
    let mut exported = response(snapshot, &rebuilt, &scope, &mapping, loss)?;
    if include_bound_files {
        include_dependencies(conn, snapshot, &rebuilt, &mut exported)?;
    }
    Ok(exported)
}

/// Read the exact reference saved by Canvas import, with the same ID and label
/// derivation as ingestion. Do not resolve by path, title, or current version.
pub(crate) fn canvas_background_path(path: &str) -> bool {
    valid_resource_path(path) && path.to_ascii_lowercase().ends_with(".png")
}

pub(crate) fn supported_canvas_background(bytes: &[u8]) -> bool {
    const HEADER: &[u8] = b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR";
    (33..=8 * 1024 * 1024).contains(&bytes.len())
        && bytes.starts_with(HEADER)
        && [16, 20].into_iter().all(|offset| {
            let size = u32::from_be_bytes(bytes[offset..offset + 4].try_into().unwrap());
            (1..=4096).contains(&size)
        })
}

fn bound_reference(revision: &str, node: &Value, relation: &Value) -> Option<Reference> {
    let background = node["type"] == "group";
    let path = node[if background { "background" } else { "file" }].as_str()?;
    let field = if background { "background" } else { "file" };
    let suffix = match (!background).then(|| node["subpath"].as_str()).flatten() {
        Some(subpath) => {
            crate::ingest_relations::canvas_fragment(subpath)?;
            format!("{subpath} (human-selected block)")
        }
        None => String::new(),
    };
    if relation["kind"] != "related"
        || !relation["presentation"].is_null()
        || relation["label"] != format!("Original CAS {revision} · Canvas {field}: {path}{suffix}")
    {
        return None;
    }
    let target: Reference = serde_json::from_value(relation["target"].clone()).ok()?;
    object_reference::validate_shape(&target).ok()?;
    if background {
        return (canvas_background_path(path) && matches!(&target, Reference::Source { .. }))
            .then_some(target);
    }
    match &target {
        Reference::Document { block_id, .. }
            if path.to_ascii_lowercase().ends_with(".md")
                || path.to_ascii_lowercase().ends_with(".markdown") =>
        {
            (block_id.is_some() == !suffix.is_empty()).then_some(target)
        }
        Reference::Source { .. }
            if suffix.is_empty()
                && !path.to_ascii_lowercase().ends_with(".md")
                && !path.to_ascii_lowercase().ends_with(".markdown") =>
        {
            Some(target)
        }
        _ => None,
    }
}

fn markdown(snapshot: &Value) -> Option<String> {
    literal_markdown(snapshot["editor_json"]["content"].as_array()?.iter())
}

pub(crate) fn literal_markdown<'a>(blocks: impl Iterator<Item = &'a Value>) -> Option<String> {
    let mut paragraphs = Vec::new();
    for block in blocks {
        let mut text = match block["type"].as_str()? {
            "paragraph" => String::new(),
            "heading" => {
                let level = block["attrs"]["level"]
                    .as_u64()
                    .filter(|n| (1..=6).contains(n))?;
                format!("{} ", "#".repeat(level as usize))
            }
            _ => return None,
        };
        if let Some(content) = block.get("content") {
            for span in content.as_array()? {
                match span["type"].as_str()? {
                    "text" if span["marks"].as_array().is_none_or(Vec::is_empty) => {
                        text.push_str(span["text"].as_str()?);
                    }
                    _ => return None,
                }
            }
        }
        if let Some(suffix) = block["attrs"].get("obsidian_block_suffix") {
            let suffix = suffix.as_str()?;
            let id = suffix
                .trim_start_matches([' ', '\t'])
                .strip_prefix('^')?
                .trim_end();
            if block["type"] != "paragraph"
                || !suffix.starts_with([' ', '\t'])
                || crate::ingest_relations::canvas_fragment(&format!("#^{id}")).is_none()
                || suffix.matches('\n').count() > 1
                || suffix.contains('\r')
            {
                return None;
            }
            text.push_str(suffix);
        }
        paragraphs.push(text);
    }
    Some(paragraphs.join("\n\n"))
}

fn dependency_note(
    conn: &Connection,
    document_id: &str,
    version: i64,
) -> Result<(Value, String, Vec<u8>), &'static str> {
    let saved = document::read_verified(conn, document_id, Some(version))
        .map_err(|_| "pinned_note_unavailable")?;
    let projected = markdown(&saved).ok_or("unsupported_pinned_markdown")?;
    let digest = saved["source_revision"]
        .as_str()
        .ok_or("pinned_note_source_unavailable")?;
    let raw = raw_objects::read_bounded(conn, digest, MAX_RESOURCE_BYTES)
        .map_err(|_| "pinned_note_source_unavailable_or_over_budget")?;
    let baseline = std::str::from_utf8(&raw)
        .map_err(|_| "unsupported_pinned_markdown")?
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n");
    let normalized = projected
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n");
    if baseline == normalized || baseline.strip_suffix('\n') == Some(normalized.as_str()) {
        return Ok((saved, normalized, raw));
    }
    // A structured snapshot can intentionally pin a partial copy. Only project
    // edited notes with a complete original projection among their saved versions.
    let original = document::read_verified(conn, document_id, Some(1))
        .map_err(|_| "pinned_note_baseline_unavailable")?;
    let initial = markdown(&original).ok_or("unsupported_pinned_markdown")?;
    let initial = initial.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    if baseline != initial && baseline.strip_suffix('\n') != Some(initial.as_str()) {
        return Err("incomplete_pinned_markdown");
    }
    Ok((saved, normalized, projected.into_bytes()))
}

fn include_dependencies(
    conn: &Connection,
    snapshot: &Value,
    canvas: &Value,
    exported: &mut Value,
) -> Result<(), Error> {
    let revision = string(snapshot, "source_revision")?;
    let relations: BTreeMap<_, _> =
        snapshot["editor_json"]["attrs"]["archeaxis_relations"]["relations"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|relation| Some((relation["id"].as_str()?, relation)))
            .collect();
    let mut omissions = Vec::new();
    let mut nodes_by_path = BTreeMap::<&str, Vec<&Value>>::new();
    for node in canvas["nodes"].as_array().into_iter().flatten() {
        if node["type"] == "file" {
            nodes_by_path
                .entry(string(node, "file")?)
                .or_default()
                .push(node);
        } else if let Some(path) = node["background"]
            .as_str()
            .filter(|_| node["type"] == "group")
        {
            if !canvas_background_path(path) {
                let reason = if valid_resource_path(path) {
                    "unsupported_group_background"
                } else {
                    "unsafe_or_conflicting_path"
                };
                omissions.push(json!({"node_id":node["id"],"path":path,"reason":reason}));
                continue;
            }
            nodes_by_path.entry(path).or_default().push(node);
        }
    }
    let collisions = conflicting_paths(
        nodes_by_path
            .keys()
            .copied()
            .filter(|path| valid_resource_path(path)),
    );
    let mut resources = Vec::new();
    let mut metadata = Vec::new();
    let mut remaining_bytes = MAX_RESOURCE_BYTES;
    for (path, nodes) in nodes_by_path {
        let mut add_omission = |node: &Value, reason| {
            omissions.push(json!({"node_id":node["id"],"path":path,"reason":reason}));
        };
        if !valid_resource_path(path) || collisions.contains(path) {
            for node in nodes {
                add_omission(node, "unsafe_or_conflicting_path");
            }
            continue;
        }
        let mut file_targets = BTreeSet::new();
        let mut bound = Vec::new();
        for node in nodes {
            let background = node["type"] == "group";
            let identity = serde_json::to_vec(&(revision, string(node, "id")?)).unwrap();
            let kind = if background { "background" } else { "file" };
            let id = format!("canvas_{kind}_{:x}", Sha256::digest(identity));
            let Some(target) = relations
                .get(id.as_str())
                .and_then(|relation| bound_reference(revision, node, relation))
            else {
                add_omission(
                    node,
                    if background {
                        "group_background_not_bound"
                    } else {
                        "pinned_relation_unavailable"
                    },
                );
                continue;
            };
            match &target {
                Reference::Source { source_id, sha256 } => {
                    file_targets.insert((source_id.clone(), sha256.clone(), None));
                }
                Reference::Document {
                    document_id,
                    version,
                    ..
                } => {
                    file_targets.insert((document_id.clone(), String::new(), Some(*version)));
                }
                Reference::Knowledge { .. } => unreachable!(),
            }
            bound.push((node, target));
        }
        if bound.is_empty() {
            continue;
        }
        let bytes = match file_targets
            .iter()
            .next()
            .filter(|_| file_targets.len() == 1)
        {
            _ if resources.len() >= MAX_RESOURCES => Err("bundle_resource_budget_exceeded"),
            None => Err("conflicting_pinned_targets"),
            Some((id, _, Some(version))) => {
                dependency_note(conn, id, *version).map(|(doc, markdown, bytes)| {
                    bound.retain(|(node, target)| {
                        if let Reference::Document {
                            block_id: Some(block),
                            ..
                        } = target
                        {
                            let (fragment, is_block) = node["subpath"]
                                .as_str()
                                .and_then(crate::ingest_relations::canvas_fragment)
                                .unwrap();
                            if markdown.len() > 256 * 1024
                                || !crate::vault::unique_fragment_definition(
                                    &markdown, fragment, is_block,
                                )
                                || !doc["blocks"].as_array().is_some_and(|all| {
                                    all.iter().any(|item| item["block_id"] == *block)
                                })
                            {
                                add_omission(node, "pinned_markdown_fragment_unavailable");
                                return false;
                            }
                        }
                        true
                    });
                    bytes
                })
            }
            Some((_, sha256, None)) => object_reference::validate(conn, &bound[0].1)
                .and_then(|()| {
                    raw_objects::read_bounded(conn, sha256, remaining_bytes).map_err(Error::from)
                })
                .map_err(|_| "pinned_source_unavailable_or_over_budget"),
        };
        if let Ok(raw) = &bytes {
            if bound.iter().any(|(node, _)| node["type"] == "group")
                && !supported_canvas_background(raw)
            {
                bound.retain(|(node, _)| {
                    if node["type"] == "group" {
                        add_omission(node, "unsupported_group_background");
                        false
                    } else {
                        true
                    }
                });
            }
        }
        match bytes {
            Ok(bytes) if bytes.len() <= remaining_bytes && !bound.is_empty() => {
                remaining_bytes -= bytes.len();
                let sha256 = format!("{:x}", Sha256::digest(&bytes));
                metadata.push(json!({"path":path,"byte_length":bytes.len(),"sha256":sha256}));
                resources.push(json!({"path":path,"content_base64":STANDARD.encode(bytes)}));
            }
            Ok(_) => {
                for (node, _) in bound {
                    add_omission(node, "bundle_resource_budget_exceeded");
                }
            }
            Err(reason) => {
                for (node, _) in bound {
                    add_omission(node, reason);
                }
            }
        }
    }
    let descriptor = &mut exported["files"][1]["content"];
    let mut manifest: Value = serde_json::from_str(descriptor.as_str().unwrap()).unwrap();
    manifest["bound_dependencies"] = json!(metadata);
    manifest["dependency_omissions"] = json!(omissions);
    manifest["loss"][2] = json!({"code":"direct_bound_files_only","message":"The export includes available pinned file-node dependencies and supported group backgrounds. External URLs and links inside note content are retained as declarations."});
    *descriptor = json!(serde_json::to_string_pretty(&manifest).unwrap());
    exported["resources"] = json!(resources);
    Ok(())
}

fn response(
    snapshot: &Value,
    canvas: &Value,
    scope: &str,
    basis: &str,
    loss: Value,
) -> Result<Value, Error> {
    let content =
        serde_json::to_string_pretty(canvas).map_err(|_| invalid("canvas serialization failed"))?;
    let digest = format!("{:x}", Sha256::digest(content.as_bytes()));
    let manifest = json!({"schema":"archeaxis-canvas-export/v1","document":snapshot,"canvas_sha256":digest,
        "reconstruction_scope":scope,"basis":basis,"loss":loss});
    Ok(
        json!({"document_id":snapshot["document_id"],"version":snapshot["version"],"source_revision":snapshot["source_revision"],
        "format":"canvas","files":[{"path":"document.canvas","media_type":"application/json","content":content},
            {"path":"manifest.json","media_type":"application/json","content":serde_json::to_string_pretty(&manifest).unwrap()}]}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn canvas() -> Value {
        json!({"plugin:root":{"keep":true},"nodes":[
        {"id":"a","type":"text","x":-4,"y":2,"width":100,"height":50,"text":"旧文","plugin:data":[1,2]},
        {"id":"f","type":"file","x":0,"y":0,"width":30,"height":40,"file":"../asset.png","subpath":"#块"},
        {"id":"l","type":"link","x":0,"y":0,"width":30,"height":40,"url":"plugin://kept"},
        {"id":"g","type":"group","x":0,"y":0,"width":300,"height":400,"background":"local.png","backgroundStyle":"ratio"}],
        "edges":[{"id":"e","fromNode":"a","toNode":"f","fromEnd":"none","toEnd":"arrow","plugin:edge":true}]})
    }
    fn editor() -> Value {
        json!({"type":"doc","content":[{"type":"paragraph","attrs":{"canvas_node_id":"a","block_id":"b"},"content":[{"type":"text","text":"新中文🙂"},{"type":"hardBreak"},{"type":"text","text":"第二行"}]}]})
    }
    #[test]
    fn saved_expression_exports_without_an_imported_canvas() {
        let expression = json!({"schema": crate::expression::SCHEMA, "nodes":[
            {"id":"a","type":"text","text":"正文","x":-5.5,"y":2,"width":80,"height":30},
            {"id":"b","type":"media","text":"原图说明","x":120,"y":8,"width":90.2,"height":35,
             "media":{"source_id":"original","sha256":"0123","media_type":"image/png"}}],
            "edges":[{"id":"e","fromNode":"a","toNode":"b","label":"引用"}]});
        let document = json!({"document_id":"doc","version":2,"source_id":null,"source_revision":null,
            "editor_json":{"type":"doc","attrs":{"archeaxis_expression":expression},"content":[]}});
        let conn = Connection::open_in_memory().unwrap();
        let exported = export(&conn, &document).unwrap();
        let files = exported["files"].as_array().unwrap();
        let canvas: Value = serde_json::from_str(files[0]["content"].as_str().unwrap()).unwrap();
        assert_eq!(canvas["nodes"][0]["x"], -6);
        assert_eq!(canvas["nodes"][1]["type"], "text");
        assert_eq!(canvas["nodes"][1]["text"], "原图说明");
        assert_eq!(
            canvas["edges"][0],
            json!({"id":"e","fromNode":"a","toNode":"b","label":"引用","toEnd":"arrow"})
        );
        let manifest: Value = serde_json::from_str(files[1]["content"].as_str().unwrap()).unwrap();
        assert_eq!(
            manifest["reconstruction_scope"],
            "AUTHORED_EXPRESSION_STATIC_LAYOUT"
        );
        assert_eq!(manifest["document"], document);
    }

    #[test]
    fn only_current_text_changes_and_original_declarations_survive() {
        let old = canvas();
        let mut expected = old.clone();
        expected["nodes"][0]["text"] = json!("新中文🙂\n第二行");
        assert_eq!(rebuild(old, &editor()).unwrap(), expected);
        assert_eq!(
            rebuild(json!({}), &json!({"type":"doc","content":[]})).unwrap(),
            json!({})
        );
    }
    #[test]
    fn refuse_missing_duplicate_extra_nontext_mapping_and_unsupported_body() {
        for change in 0..5 {
            let mut e = editor();
            match change {
                0 => e["content"] = json!([]),
                1 => {
                    let b = e["content"][0].clone();
                    e["content"].as_array_mut().unwrap().push(b);
                }
                2 => e["content"][0]["attrs"]["canvas_node_id"] = json!("f"),
                3 => e["content"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({"type":"paragraph","content":[]})),
                _ => {
                    e["content"][0]["content"][0] =
                        json!({"type":"image","attrs":{"src":"https://example.invalid"}})
                }
            }
            assert!(rebuild(canvas(), &e).is_err(), "case {change}");
        }
    }
    #[test]
    fn refuse_invalid_canvas_without_guessing_or_dropping_fields() {
        for change in 0..5 {
            let mut c = canvas();
            match change {
                0 => c["nodes"][0]["width"] = json!(-1),
                1 => c["nodes"][1]["id"] = json!("a"),
                2 => c["edges"][0]["toNode"] = json!("missing"),
                3 => c["edges"][0]["toSide"] = json!("middle"),
                _ => c["nodes"][1]["subpath"] = json!("wrong"),
            };
            assert!(rebuild(c, &editor()).is_err());
        }
    }
}
