//! G2: the Obsidian-style link graph in a Markdown note, parsed rather than guessed.
//!
//! `crates/archeaxis-archive/tests/obsidian_vault_roundtrip.rs` states, as a fact rather than a
//! silence, that importing a vault writes no anchors and that no table stores a link or embed
//! relationship: the link text survives inside the note's extracted text, and the **graph** is not
//! absorbed. This module is the parsing half of closing that gap.
//!
//! It is a pure function over text on purpose. It reads no file and touches no store, so it cannot
//! widen the Core's ingestion boundary, which is stated as "Core file ingestion reads only inside the
//! project root". Whatever walks a vault directory does so outside the Core, and the Core's job is to
//! say precisely what a note contains.
//!
//! What is parsed, all of it Obsidian 1.x syntax:
//!
//! * `[[Target]]` - a wiki-link
//! * `[[Target|label]]` - a link with a display label
//! * `[[Target#Heading]]` - a link to a heading inside the target
//! * `[[Target#^block]]` - a link to a block reference
//! * `[[Target#Heading|label]]` - both at once
//! * `![[Target]]` - an embed, which is a different relationship from a link
//! * `![[image.png]]` - an embed of an attachment
//! * `[text](Target.md)` - a Markdown link, kept because a vault may mix the two
//!
//! Deliberately **not** parsed, and named so a reader does not assume them: block references
//! (`^id` on their own line) as *targets they define*, tags, and front-matter fields. A link to a
//! block is recorded as a link whose fragment is a block id; the definition side is not resolved here.

use rusqlite::{Connection, OptionalExtension};
use serde_json::{Value, json};
use unicode_general_category::{GeneralCategory, get_general_category};

/// Byte projection for the paragraph/heading edits supported by the connected
/// Vault writer. It proves CAS equality; the returned text is never executed.
pub(crate) fn authored_markdown(blocks: &[Value]) -> Option<String> {
    let literal_blocks = blocks
        .iter()
        .map(|block| {
            let spans = match block.get("content") {
                Some(content) => content.as_array()?.as_slice(),
                None => &[],
            };
            let mut body = authored_inline_markdown(spans)?;
            if let Some(suffix) = block["attrs"].get("obsidian_block_suffix") {
                let suffix = suffix.as_str()?;
                if !suffix.is_empty() {
                    let block_id = suffix
                        .strip_suffix('\n')
                        .unwrap_or(suffix)
                        .trim_start_matches([' ', '\t'])
                        .strip_prefix('^')?
                        .trim_end_matches([' ', '\t']);
                    if block["type"] != "paragraph"
                        || !suffix.starts_with([' ', '\t'])
                        || block_id.is_empty()
                        || block_id.len() > 1024
                        || !block_id
                            .bytes()
                            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
                    {
                        return None;
                    }
                    body.push_str(suffix);
                }
            }
            // Reuse the strict paragraph/heading framing without admitting
            // rich spans into Canvas dependencies or heading-section proofs.
            Some(
                json!({"type":block["type"],"attrs":{"level":block["attrs"]["level"]},
                         "content":[{"type":"text","text":body}]}),
            )
        })
        .collect::<Option<Vec<_>>>()?;
    crate::canvas_export::literal_markdown(literal_blocks.iter())
}

fn authored_inline_markdown(spans: &[Value]) -> Option<String> {
    let mut text = String::new();
    let mut group = String::new();
    let mut group_mark = None;
    for span in spans {
        let mark = match span.get("marks") {
            None | Some(Value::Null) => None,
            Some(Value::Array(marks)) if marks.is_empty() => None,
            Some(Value::Array(marks))
                if marks.len() == 1
                    && marks[0]["type"] == "bold"
                    && match marks[0].get("attrs") {
                        None | Some(Value::Null) => true,
                        Some(Value::Object(attrs)) => attrs.is_empty(),
                        _ => false,
                    } =>
            {
                Some(&marks[0])
            }
            _ => return None,
        };
        if mark != group_mark {
            append_authored_group(&mut text, &group, group_mark.is_some());
            group.clear();
            group_mark = mark;
        }
        group.push_str(match span["type"].as_str()? {
            "text" => span["text"].as_str()?,
            "hardBreak" => "  \n",
            _ => return None,
        });
    }
    append_authored_group(&mut text, &group, group_mark.is_some());
    Some(text)
}

fn append_authored_group(output: &mut String, group: &str, bold: bool) {
    if !bold {
        output.push_str(group);
        return;
    }
    if group.chars().next().is_some_and(vault_alnum)
        && group.chars().next_back().is_some_and(vault_alnum)
        && !group.contains(['*', '\n'])
    {
        output.push_str("**");
        output.push_str(group);
        output.push_str("**");
    } else {
        output.push_str("<strong>");
        for character in group.chars() {
            match character {
                '&' => output.push_str("&amp;"),
                '<' => output.push_str("&lt;"),
                '>' => output.push_str("&gt;"),
                _ => output.push(character),
            }
        }
        output.push_str("</strong>");
    }
}

fn vault_alnum(character: char) -> bool {
    // The bundled Python 3.13 Vault writer uses Unicode 15.1. The existing
    // Rust category table is Unicode 16.0. These are the alphanumeric ranges
    // added in 16.0, which still take the HTML fallback in the Vault writer.
    if matches!(character as u32,
        0x1C89..=0x1C8A | 0xA7CB..=0xA7CD | 0xA7DA..=0xA7DC | 0x105C0..=0x105F3
        | 0x10D40..=0x10D65 | 0x10D6F..=0x10D85 | 0x10EC2..=0x10EC4 | 0x11380..=0x11389
        | 0x1138B | 0x1138E | 0x11390..=0x113B5 | 0x113B7 | 0x113D1 | 0x113D3
        | 0x116D0..=0x116E3 | 0x11BC0..=0x11BE0 | 0x11BF0..=0x11BF9 | 0x13460..=0x143FA
        | 0x16100..=0x1611D | 0x16130..=0x16139 | 0x16D40..=0x16D6C | 0x16D70..=0x16D79
        | 0x18CFF | 0x1CCF0..=0x1CCF9 | 0x1E5D0..=0x1E5ED | 0x1E5F0..=0x1E5FA)
    {
        return false;
    }
    // Python str.isalnum uses letter and numeric categories rather than
    // Rust char::is_alphanumeric's broader derived Alphabetic property.
    matches!(
        get_general_category(character),
        GeneralCategory::UppercaseLetter
            | GeneralCategory::LowercaseLetter
            | GeneralCategory::TitlecaseLetter
            | GeneralCategory::ModifierLetter
            | GeneralCategory::OtherLetter
            | GeneralCategory::DecimalNumber
            | GeneralCategory::LetterNumber
            | GeneralCategory::OtherNumber
    )
}

/// One relationship a note declares.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Link {
    /// Whether this is an embed (`![[...]]`) rather than a link. They are different relationships:
    /// a link says "see also", an embed says "this content is part of me".
    pub embed: bool,
    /// The target as written, before any heading or block fragment is separated.
    pub target: String,
    /// The display label, when the link carries one.
    pub label: Option<String>,
    /// A heading name or `^block-id`, when the link points inside the target.
    pub fragment: Option<String>,
    /// Whether the fragment is a block reference rather than a heading.
    pub fragment_is_block: bool,
    /// The syntax that produced it, so a reader can tell a wiki-link from a Markdown one.
    pub syntax: &'static str,
}

impl Link {
    fn to_json(&self) -> serde_json::Value {
        json!({
            "embed": self.embed,
            "target": self.target,
            "label": self.label,
            "fragment": self.fragment,
            "fragment_is_block": self.fragment_is_block,
            "syntax": self.syntax,
            // A vault link is a note-to-note reference, and nothing here claims the target exists:
            // resolving a target is a different job from reading one.
            "resolved": false,
        })
    }
}

/// Parse one `[[...]]` body into its parts. The body is everything between the double brackets.
fn parse_wiki_body(body: &str) -> (String, Option<String>, Option<String>, bool) {
    // `[[Target|label]]`: the label is everything after the first pipe.
    let (head, label) = match body.split_once('|') {
        Some((head, label)) => (head, Some(label.trim().to_string())),
        None => (body, None),
    };
    // `[[Target#fragment]]`: the fragment is everything after the first hash.
    let (target, fragment) = match head.split_once('#') {
        Some((target, fragment)) => {
            let fragment = fragment.trim();
            let is_block = fragment.starts_with('^');
            let value = fragment.trim_start_matches('^').trim().to_string();
            (target.trim().to_string(), Some((value, is_block)))
        }
        None => (head.trim().to_string(), None),
    };
    match fragment {
        Some((value, is_block)) if !value.is_empty() => (target, label, Some(value), is_block),
        _ => (target, label, None, false),
    }
}

/// Every relationship the note declares, in the order they appear.
///
/// Order is kept because a citation that names "the third link" has to mean something.
pub fn links_in(markdown: &str) -> Vec<Link> {
    links_with_external(markdown)
        .into_iter()
        .filter(|link| !external_target(&link.target))
        .collect()
}

fn external_target(target: &str) -> bool {
    target.contains(":") || target.starts_with("//")
}

/// Bounded consumers also need to report external links without following them.
pub fn links_with_external(markdown: &str) -> Vec<Link> {
    let markdown = mask_code(markdown);
    let bytes: Vec<char> = markdown.chars().collect();
    let mut links = Vec::new();
    let mut index = 0usize;
    while index < bytes.len() {
        if bytes[index] == '\\' {
            index += 2;
            continue;
        }
        // `![[` or `[[`
        let embed = bytes[index] == '!'
            && index + 2 < bytes.len()
            && bytes[index + 1] == '['
            && bytes[index + 2] == '[';
        let plain = bytes[index] == '[' && index + 1 < bytes.len() && bytes[index + 1] == '[';
        if !embed && !plain {
            // A Markdown link `[text](target)`; skipped when it is the head of a wiki-link.
            if bytes[index] == '[' && index + 1 < bytes.len() && bytes[index + 1] != '[' {
                if let Some((mut link, next)) = markdown_link(&bytes, index) {
                    link.embed = index > 0 && bytes[index - 1] == '!';
                    links.push(link);
                    index = next;
                    continue;
                }
            }
            index += 1;
            continue;
        }
        let start = if embed { index + 3 } else { index + 2 };
        // The body ends at the first `]]`. A nested `[[` inside is not a thing Obsidian writes, and
        // treating it as one would invent structure.
        let mut end = start;
        let mut found = None;
        while end + 1 < bytes.len() {
            if bytes[end] == ']' && bytes[end + 1] == ']' {
                found = Some(end);
                break;
            }
            // A newline inside is not a valid wiki-link; stopping prevents a stray `[[` early in a
            // long file from swallowing everything after it.
            if bytes[end] == '\n' {
                break;
            }
            end += 1;
        }
        let Some(end) = found else {
            index += 1;
            continue;
        };
        let body: String = bytes[start..end].iter().collect();
        let (target, label, fragment, fragment_is_block) = parse_wiki_body(&body);
        if !target.is_empty() {
            links.push(Link {
                embed,
                target,
                label,
                fragment,
                fragment_is_block,
                syntax: "wiki",
            });
        }
        index = end + 2;
    }
    links
}

// Mask code without interpreting it as links. Unclosed fences remain code.
// This is deliberately a small syntax adapter, not a Markdown renderer.
fn mask_code(markdown: &str) -> String {
    let mut result = String::new();
    let mut fence: Option<(char, usize)> = None;
    for line in markdown.split_inclusive('\n') {
        let trimmed = line.trim_start_matches(' ');
        let indent = line.len() - trimmed.len();
        let first = trimmed.chars().next().unwrap_or(' ');
        let count = trimmed.chars().take_while(|c| *c == first).count();
        let marker = indent <= 3 && matches!(first, '`' | '~') && count >= 3;
        if let Some((ch, n)) = fence {
            result.extend(line.chars().map(|c| if c == '\n' { c } else { ' ' }));
            if marker && ch == first && count >= n && trimmed[count..].trim().is_empty() {
                fence = None;
            }
        } else if marker && (first != '`' || !trimmed[count..].contains('`')) {
            // A backtick in a backtick fence's info string makes the line prose.
            fence = Some((first, count));
            result.extend(line.chars().map(|c| if c == '\n' { c } else { ' ' }));
        } else if indent >= 4 || line.starts_with('\t') {
            result.extend(line.chars().map(|c| if c == '\n' { c } else { ' ' }));
        } else {
            result.push_str(line);
        }
    }
    let mut chars: Vec<char> = result.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\\' {
            i += 2;
            continue;
        }
        if chars[i] != '`' {
            i += 1;
            continue;
        }
        let n = chars[i..].iter().take_while(|c| **c == '`').count();
        let mut end = i + n;
        let mut close = None;
        while end < chars.len() {
            if chars[end] == '`' {
                let count = chars[end..].iter().take_while(|c| **c == '`').count();
                if count == n {
                    close = Some(end + n);
                    break;
                }
                end += count;
            } else {
                end += 1;
            }
        }
        if let Some(end) = close {
            for c in &mut chars[i..end] {
                if *c != '\n' {
                    *c = ' ';
                }
            }
            i = end;
        } else {
            i += n;
        }
    }
    chars.into_iter().collect()
}

/// Exact, unique definitions only. This is not slug generation, section parsing
/// or a mapping to an editor block. Code, Setext/rich headings and duplicate
/// definitions remain unsupported. Documents containing HTML or Markdown container
/// syntax outside code are refused: their nesting/lazy continuations require a
/// semantic adapter. The caller separately supplies a pinned block.
pub fn unique_fragment_definition(markdown: &str, fragment: &str, is_block: bool) -> bool {
    if fragment.is_empty() {
        return false;
    }
    if is_block
        && !fragment
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
    {
        return false;
    }
    let mut count = 0;
    let masked = mask_code(markdown);
    if masked.lines().any(|line| {
        let line = line.trim_start();
        let after_digits = line.trim_start_matches(|c: char| c.is_ascii_digit());
        let marker_end =
            |tail: &str| matches!(tail.as_bytes().first(), None | Some(b' ' | b'\t' | b'\r'));
        let unordered =
            matches!(line.as_bytes().first(), Some(b'-' | b'+' | b'*')) && marker_end(&line[1..]);
        let ordered = (1..=9).contains(&(line.len() - after_digits.len()))
            && matches!(after_digits.as_bytes().first(), Some(b'.' | b')'))
            && marker_end(&after_digits[1..]);
        line.contains('<') || line.starts_with('>') || unordered || ordered
    }) {
        return false;
    }
    for (line, masked_line) in markdown.lines().zip(masked.lines()) {
        let trimmed = line.trim_start_matches(' ');
        if line.len() - trimmed.len() > 3 || trimmed.starts_with('\t') {
            continue;
        }
        // Derive every byte boundary from the original string. mask_code preserves
        // character positions, not UTF-8 byte positions; it may only exclude a
        // candidate, never create indentation, a heading prefix or a line ending.
        let exposed = |start: usize, end: usize| {
            let candidate = &line[start..end];
            candidate.chars().eq(masked_line
                .chars()
                .skip(line[..start].chars().count())
                .take(candidate.chars().count()))
        };
        let (definition, start, end) = if is_block {
            let trimmed = trimmed.trim_end();
            let definition = trimmed
                .rsplit_once('^')
                .filter(|(before, _)| before.is_empty() || before.ends_with(char::is_whitespace))
                .map(|(_, id)| id);
            let end = line.trim_end().len();
            let start = definition.map_or(end, |id| end - id.len() - 1);
            (definition, start, end)
        } else {
            let hashes = trimmed.bytes().take_while(|b| *b == b'#').count();
            if (1..=6).contains(&hashes) && trimmed[hashes..].starts_with(' ') {
                let title = trimmed[hashes..].trim();
                // Rich heading markup requires a separate semantic adapter.
                if trimmed[hashes..].contains(['*', '_', '`', '[', ']', '<', '>', '#', '\\']) {
                    (None, 0, 0)
                } else {
                    (
                        Some(title),
                        line.len() - trimmed.len(),
                        line.trim_end().len(),
                    )
                }
            } else {
                (None, 0, 0)
            }
        };
        if definition == Some(fragment) && exposed(start, end) {
            count += 1;
        }
    }
    count == 1
}

/// Returns the level of one plain top-level ATX heading. Parsed aliases of the
/// same visible title also count against uniqueness, including rich and Setext headings.
pub(crate) fn unique_plain_atx_heading(markdown: &str, fragment: &str) -> Option<u8> {
    unique_plain_atx_section(markdown, fragment).map(|(level, _)| level)
}

/// Select the heading and its following source text up to the first peer or
/// ancestor heading, including rich/Setext boundaries recognized by CommonMark.
pub(crate) fn unique_plain_atx_section<'a>(
    markdown: &'a str,
    fragment: &str,
) -> Option<(u8, &'a str)> {
    use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};

    struct Heading<'a> {
        level: u8,
        top_level: bool,
        start: usize,
        source: &'a str,
        title: String,
    }

    if fragment.is_empty() || fragment.contains('#') || fragment.chars().any(char::is_control) {
        return None;
    }
    let normalized_title = |text: &str| {
        text.split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
    };
    let wanted = normalized_title(fragment);
    let markdown = markdown.strip_prefix('\u{feff}').unwrap_or(markdown);
    let mut depth = 0;
    let mut heading: Option<Heading<'_>> = None;
    let mut matching_headings = 0;
    let mut selection = None;
    let mut end = None;
    for (event, range) in
        Parser::new_ext(markdown, Options::ENABLE_YAML_STYLE_METADATA_BLOCKS).into_offset_iter()
    {
        match event {
            Event::Start(tag) => {
                if let Tag::Heading { level, .. } = tag {
                    heading = Some(Heading {
                        level: level as u8,
                        top_level: depth == 0,
                        start: range.start,
                        source: markdown[range].trim_end_matches(['\r', '\n']),
                        title: String::new(),
                    });
                }
                depth += 1;
            }
            Event::End(tag) => {
                depth -= 1;
                if matches!(tag, TagEnd::Heading(_)) {
                    let entry = heading.take().expect("Markdown heading start");
                    if entry.top_level
                        && end.is_none()
                        && selection.is_some_and(|(level, _)| entry.level <= level)
                    {
                        end = Some(entry.start);
                    }
                    if normalized_title(&entry.title) == wanted {
                        matching_headings += 1;
                        if entry.top_level
                            && entry.title == fragment
                            && entry.source
                                == format!("{} {fragment}", "#".repeat(entry.level.into()))
                        {
                            selection = Some((entry.level, entry.start));
                        }
                    }
                }
            }
            // HTML can contribute headings outside the Markdown heading events.
            Event::Html(_) | Event::InlineHtml(_) => return None,
            Event::Text(text) | Event::Code(text) => {
                if let Some(entry) = &mut heading {
                    entry.title.push_str(&text);
                }
            }
            Event::SoftBreak | Event::HardBreak => {
                if let Some(entry) = &mut heading {
                    entry.title.push(' ');
                }
            }
            _ => {}
        }
    }
    if matching_headings != 1 {
        return None;
    }
    let (level, start) = selection?;
    Some((level, &markdown[start..end.unwrap_or(markdown.len())]))
}

/// A Markdown inline link starting at `index`, which points at `[`.
fn markdown_link(bytes: &[char], index: usize) -> Option<(Link, usize)> {
    let mut cursor = index + 1;
    let mut depth = 1usize;
    while cursor < bytes.len() && depth > 0 {
        // Escaped delimiters belong to the label, never start a destination.
        if bytes[cursor] == '\\' && cursor + 1 < bytes.len() && bytes[cursor + 1] != '\n' {
            cursor += 2;
            continue;
        }
        match bytes[cursor] {
            '[' => depth += 1,
            ']' => depth -= 1,
            '\n' => return None,
            _ => {}
        }
        cursor += 1;
    }
    if depth != 0 || cursor >= bytes.len() || bytes[cursor] != '(' {
        return None;
    }
    let label: String = bytes[index + 1..cursor - 1].iter().collect();
    let open = cursor;
    cursor += 1;
    let mut close = None;
    let mut depth = 1usize;
    while cursor < bytes.len() {
        // Keep escaped bytes verbatim; the bounded consumer reports unsupported
        // destinations instead of interpreting a prefix as another member.
        if bytes[cursor] == '\\' && cursor + 1 < bytes.len() && bytes[cursor + 1] != '\n' {
            cursor += 2;
            continue;
        }
        match bytes[cursor] {
            '(' => depth += 1,
            ')' => {
                depth -= 1;
                if depth == 0 {
                    close = Some(cursor);
                    break;
                }
            }
            '\n' => return None,
            _ => {}
        }
        cursor += 1;
    }
    let close = close?;
    let target: String = bytes[open + 1..close].iter().collect();
    let target = target.trim().to_string();
    // An external URL is not a vault relationship, so it is not a vault link.
    if target.is_empty() {
        return None;
    }
    let (target, fragment, fragment_is_block) = match target.split_once('#') {
        Some((target, fragment)) => (
            target.to_owned(),
            Some(fragment.trim_start_matches('^').to_owned()),
            fragment.starts_with('^'),
        ),
        None => (target, None, false),
    };
    Some((
        Link {
            embed: false,
            target,
            label: Some(label.trim().to_string()).filter(|value| !value.is_empty()),
            fragment,
            fragment_is_block,
            syntax: "markdown",
        },
        close + 1,
    ))
}

/// A note's links, plus what this parse does not do.
pub fn note_links(markdown: &str) -> serde_json::Value {
    let links = links_in(markdown);
    let embeds = links.iter().filter(|link| link.embed).count();
    let markdown_links = links
        .iter()
        .filter(|link| link.syntax == "markdown")
        .count();
    json!({
        "schema": "archeaxis.vault-links/v1",
        "count": links.len(),
        "embeds": embeds,
        "markdown_syntax": markdown_links,
        "links": links.iter().map(Link::to_json).collect::<Vec<_>>(),
        "not_done_here": [
            "resolving a target: nothing checks that the note a link names exists",
            "persisting the graph: no table stores these relationships yet, which is the gap the vault round-trip test names",
            "block reference definitions: a `^id` line is not recorded as a target",
            "tags and front-matter fields, which are neither links nor embeds",
        ],
    })
}

/// One note's links, stored. Returns how many were written.
///
/// `resolve` answers "which knowledge item is this target, if any?". Two deliberate choices live in
/// this signature:
///
/// * the resolver is a parameter, so this function makes no assumption about where a vault's notes
///   live. The Core does not walk a directory, and a resolver supplied here cannot make it start.
/// * an unresolved target is stored with `target_knowledge_id` NULL rather than dropped. A vault
///   routinely links to a note that has not been imported, and **the dangling links are the useful
///   part**: they are how a reader learns the vault is incomplete. Dropping them would make an
///   incomplete vault look complete.
///
/// The write is idempotent per note: the previous rows for that note are replaced, so re-parsing a
/// note after an edit does not accumulate stale relationships.
pub fn record_links<F>(
    conn: &mut Connection,
    source_knowledge_id: &str,
    markdown: &str,
    resolve: F,
) -> rusqlite::Result<usize>
where
    F: Fn(&str) -> Option<String>,
{
    let links = links_in(markdown);
    let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    tx.execute(
        "DELETE FROM vault_links WHERE source_knowledge_id=?1",
        [source_knowledge_id],
    )?;
    for (ordinal, link) in links.iter().enumerate() {
        // A self-link is a real thing a note may write ("see the heading above"), and it is kept
        // rather than filtered: dropping it would report a vault where every note is an island.
        let target = resolve(&link.target);
        tx.execute(
            "INSERT INTO vault_links(source_knowledge_id, target_ref, target_knowledge_id, embed,
                                     fragment, fragment_is_block, syntax, ordinal)
             VALUES(?1,?2,?3,?4,?5,?6,?7,?8)",
            rusqlite::params![
                source_knowledge_id,
                link.target,
                target,
                if link.embed { 1 } else { 0 },
                link.fragment,
                if link.fragment_is_block { 1 } else { 0 },
                link.syntax,
                ordinal as i64,
            ],
        )?;
    }
    tx.commit()?;
    Ok(links.len())
}

/// What the store holds for one note: declared links, whether each resolved, and the counts a
/// reader needs to tell a complete note from an incomplete vault.
pub fn stored_links(
    conn: &Connection,
    source_knowledge_id: &str,
) -> rusqlite::Result<serde_json::Value> {
    let mut statement = conn.prepare(
        "SELECT target_ref, target_knowledge_id, embed, fragment, fragment_is_block, syntax
         FROM vault_links WHERE source_knowledge_id=?1 ORDER BY ordinal",
    )?;
    let rows = statement.query_map([source_knowledge_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Option<String>>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, Option<String>>(3)?,
            row.get::<_, i64>(4)?,
            row.get::<_, String>(5)?,
        ))
    })?;
    let mut links = Vec::new();
    for row in rows {
        let (target_ref, target_knowledge_id, embed, fragment, fragment_is_block, syntax) = row?;
        let resolved = target_knowledge_id.is_some();
        links.push(json!({
            "target_ref": target_ref,
            "target_knowledge_id": target_knowledge_id,
            // Stated per link rather than once for the note, because one note typically has both.
            "resolved": resolved,
            "embed": embed == 1,
            "fragment": fragment,
            "fragment_is_block": fragment_is_block == 1,
            "syntax": syntax,
            "resolution_note": if resolved {
                "the target is a note this workspace holds"
            } else {
                "the target is not imported here; the link is kept because a dangling link is how a                  reader learns the vault is incomplete"
            },
        }));
    }
    let dangling = links
        .iter()
        .filter(|link| link["resolved"] == false)
        .count();
    let embeds = links.iter().filter(|link| link["embed"] == true).count();
    Ok(json!({
        "schema": "archeaxis.vault-links-stored/v1",
        "source_knowledge_id": source_knowledge_id,
        "count": links.len(),
        "resolved": links.len() - dangling,
        "dangling": dangling,
        "embeds": embeds,
        "links": links,
    }))
}

/// Whether a knowledge item exists, used as the default resolver's first step.
pub fn knowledge_exists(conn: &Connection, knowledge_id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM knowledge WHERE knowledge_id=?1)",
        [knowledge_id],
        |row| row.get(0),
    )
}

/// Look up a knowledge item whose body is exactly this note, which is how a vault note imported as
/// its own source is found again. Returns `None` when the note is not here, which is a fact about the
/// vault rather than a failure.
pub fn knowledge_for_note(conn: &Connection, note_body: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT knowledge_id FROM knowledge WHERE body=?1 LIMIT 1",
        [note_body],
        |row| row.get(0),
    )
    .optional()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn authored_vault_markdown_matches_inline_writeback_bytes() {
        let blocks = json!([
            {"type":"heading","attrs":{"level":2,"obsidian_block_suffix":""},"content":[{"type":"text","text":"例"}]},
            {"type":"paragraph","attrs":{"obsidian_block_suffix":" ^marker\n"},"content":[
                {"type":"text","text":"双","marks":[{"type":"bold"}]},
                {"type":"text","text":"链","marks":[{"type":"bold"}]},
                {"type":"hardBreak"},
                {"type":"text","text":"<核对&>!'\"","marks":[{"type":"bold","attrs":{}}]},
                {"type":"text","text":" [[Later]]"}
            ]}
        ]);
        assert_eq!(
            authored_markdown(blocks.as_array().unwrap()).as_deref(),
            Some("## 例\n\n**双链**  \n<strong>&lt;核对&amp;&gt;!'\"</strong> [[Later]] ^marker\n")
        );
        let marks = json!([{"type":"paragraph","content":[
            {"type":"text","text":"a\u{0345}","marks":[{"type":"bold"}]},
            {"type":"text","text":"x*y","marks":[{"type":"bold","attrs":null}]}
        ]}]);
        assert_eq!(
            authored_markdown(marks.as_array().unwrap()).as_deref(),
            Some("<strong>a\u{0345}</strong><strong>x*y</strong>")
        );
        let unicode_16 = json!([{"type":"paragraph","content":[{"type":"text","text":"\u{1c89}","marks":[{"type":"bold"}]}]}]);
        assert_eq!(
            authored_markdown(unicode_16.as_array().unwrap()).as_deref(),
            Some("<strong>\u{1c89}</strong>")
        );
    }

    #[test]
    fn authored_vault_markdown_refuses_unknown_or_attributed_marks() {
        for marks in [
            json!([{"type":"italic"}]),
            json!([{"type":"bold"},{"type":"italic"}]),
            json!([{"type":"bold","attrs":{"unknown":true}}]),
        ] {
            let blocks = json!([{"type":"paragraph","content":[{"type":"text","text":"[[Later]]","marks":marks}]}]);
            assert!(authored_markdown(blocks.as_array().unwrap()).is_none());
        }
    }

    #[test]
    fn backticks_in_an_info_string_do_not_swallow_later_vault_links() {
        // CommonMark 0.31.2 example 145 is inline code in a paragraph.
        let markdown = "``` aa ```\n\n[[Target]] and [Target](Target.md)\n\n\
                        ```md\n[[Inside]]\n```\n\n\
                        ~~~ aa ``` ~~~\n[[AlsoInside]]\n~~~\n";
        let links = links_in(markdown);
        assert_eq!(links.len(), 2);
        assert_eq!(
            (links[0].syntax, links[0].target.as_str()),
            ("wiki", "Target")
        );
        assert_eq!(
            (links[1].syntax, links[1].target.as_str()),
            ("markdown", "Target.md")
        );
    }

    #[test]
    fn a_plain_wiki_link_is_a_relationship() {
        let links = links_in("see [[Knowledge Version]] for the rest");
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].target, "Knowledge Version");
        assert!(!links[0].embed);
        assert_eq!(links[0].label, None);
        assert_eq!(links[0].fragment, None);
    }

    #[test]
    fn a_label_is_kept_apart_from_the_target() {
        let links = links_in("[[Evidence Anchor|the anchor concept]]");
        assert_eq!(links[0].target, "Evidence Anchor");
        assert_eq!(links[0].label.as_deref(), Some("the anchor concept"));
    }

    #[test]
    fn a_heading_fragment_is_not_a_block_fragment() {
        let heading = links_in("[[Note#Heading]]");
        assert_eq!(heading[0].target, "Note");
        assert_eq!(heading[0].fragment.as_deref(), Some("Heading"));
        assert!(!heading[0].fragment_is_block);

        let block = links_in("[[Note#^abc123]]");
        assert_eq!(block[0].fragment.as_deref(), Some("abc123"));
        assert!(block[0].fragment_is_block);
    }

    #[test]
    fn a_fragment_and_a_label_can_appear_together() {
        let links = links_in("[[Note#Heading|see here]]");
        assert_eq!(links[0].target, "Note");
        assert_eq!(links[0].fragment.as_deref(), Some("Heading"));
        assert_eq!(links[0].label.as_deref(), Some("see here"));
    }

    #[test]
    fn an_embed_is_a_different_relationship_from_a_link() {
        // A link says "see also"; an embed says "this is part of me". Collapsing them would lose the
        // distinction the vault is expressing.
        let links = links_in("![[diagram.png]] and [[diagram.png]]");
        assert_eq!(links.len(), 2);
        assert!(links[0].embed, "the first is an embed");
        assert!(!links[1].embed, "the second is a link");
        assert_eq!(links[0].target, links[1].target);
    }

    #[test]
    fn a_markdown_link_is_kept_because_a_vault_may_mix_the_two() {
        let links = links_in("see [the note](notes/atomic.md) for detail");
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].syntax, "markdown");
        assert_eq!(links[0].target, "notes/atomic.md");
        assert_eq!(links[0].label.as_deref(), Some("the note"));
    }

    #[test]
    fn an_external_url_is_not_a_vault_relationship() {
        let links = links_in("[docs](https://example.com/page) and [mail](mailto:a@b.c)");
        assert!(links.is_empty(), "{links:?}");
    }

    #[test]
    fn order_is_kept_because_a_citation_may_name_the_nth_link() {
        let links = links_in("[[one]] then [[two]] then [[three]]");
        let targets: Vec<&str> = links.iter().map(|link| link.target.as_str()).collect();
        assert_eq!(targets, vec!["one", "two", "three"]);
    }

    #[test]
    fn an_unterminated_bracket_does_not_swallow_the_rest_of_the_file() {
        // A stray `[[` early in a long note must not make everything after it one link.
        let links = links_in("[[unclosed\n\nsome text\n\n[[closed]]");
        assert_eq!(links.len(), 1, "{links:?}");
        assert_eq!(links[0].target, "closed");
    }

    #[test]
    fn an_empty_target_is_not_a_link() {
        assert!(links_in("[[]] and [[|label]]").is_empty());
    }

    #[test]
    fn the_document_says_what_it_does_not_do() {
        let document = note_links("[[a]]");
        assert_eq!(document["count"], 1);
        let gaps = document["not_done_here"].as_array().unwrap();
        // persisting the graph is the named gap, and it must stay named
        assert!(
            gaps.iter()
                .any(|gap| gap.as_str().unwrap().contains("persisting the graph"))
        );
        assert!(
            gaps.iter()
                .any(|gap| gap.as_str().unwrap().contains("resolving a target"))
        );
        // nothing claims a target was resolved
        assert_eq!(document["links"][0]["resolved"], false);
    }
}
