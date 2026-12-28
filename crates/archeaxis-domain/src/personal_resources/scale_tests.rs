//! Opt-in isolated synthetic domain scale fixture. No worker, model, HTTP,
//! host, browser, source checkout, or user workspace is operated by this test.
use super::{change, database, doc, list, request};
use crate::personal_resources::{Error, Query, preview, query, query_replay_probe};
use crate::{anchor, context_grant, course, document, knowledge, learning as study, source};
use archeaxis_store_sqlite::authorization_fence;
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::Write,
    time::Instant,
};

const SOURCES: usize = 600;
const SEEDS: usize = 100;
const LIMIT: usize = 40;
const RETURN_PAGES: usize = 20;

#[derive(Clone)]
struct Material {
    id: String,
    hash: String,
    format: &'static str,
    plain: Option<String>,
}
struct Fixture {
    sources: Vec<Material>,
    selected: Vec<usize>,
    first_note: Value,
    primary: Vec<Value>,
    research: Vec<Value>,
    knowledge: Vec<String>,
    grants: Vec<Value>,
    fanout_documents: BTreeSet<String>,
}

// Valid PDF with generated xref/stream length; PNG with CRC+zlib; PCM WAV silence.
// None of these raw inputs imply installed viewers, workers or format-wide qualification.
fn pdf_bytes(i: usize) -> Vec<u8> {
    let s = format!("BT /F1 12 Tf 30 80 Td (AAOS fixture {i:04}) Tj ET\n");
    let objs=[
      "<< /Type /Catalog /Pages 2 0 R >>".to_owned(),
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_owned(),
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 120] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>".to_owned(),
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_owned(),
      format!("<< /Length {} >>\nstream\n{}endstream",s.len(),s)];
    let mut b = b"%PDF-1.4\n".to_vec();
    let mut offsets = Vec::new();
    for (n, x) in objs.iter().enumerate() {
        offsets.push(b.len());
        writeln!(&mut b, "{} 0 obj\n{x}\nendobj", n + 1).unwrap();
    }
    let xref = b.len();
    write!(&mut b, "xref\n0 6\n0000000000 65535 f \n").unwrap();
    for n in offsets {
        writeln!(&mut b, "{n:010} 00000 n ").unwrap();
    }
    write!(
        &mut b,
        "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    )
    .unwrap();
    b
}
fn png_chunk(out: &mut Vec<u8>, ty: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(ty);
    out.extend_from_slice(data);
    let mut crc = !0_u32;
    for &octet in ty.iter().chain(data.iter()) {
        crc ^= u32::from(octet);
        for _ in 0..8 {
            crc = (crc >> 1) ^ if crc & 1 != 0 { 0xedb88320 } else { 0 };
        }
    }
    out.extend_from_slice(&(!crc).to_be_bytes());
}
fn png_bytes(i: usize) -> Vec<u8> {
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut head = Vec::new();
    head.extend_from_slice(&1_u32.to_be_bytes());
    head.extend_from_slice(&1_u32.to_be_bytes());
    head.extend_from_slice(&[8, 2, 0, 0, 0]);
    png_chunk(&mut out, b"IHDR", &head);
    let mut z = flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::fast());
    z.write_all(&[0, (i & 255) as u8, (i >> 8) as u8, 127])
        .unwrap();
    png_chunk(&mut out, b"IDAT", &z.finish().unwrap());
    png_chunk(&mut out, b"IEND", b"");
    out
}
fn wav_bytes(i: usize) -> Vec<u8> {
    let size = (80 + i as u32) * 2;
    let mut b = Vec::new();
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + size).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16_u32.to_le_bytes());
    b.extend_from_slice(&1_u16.to_le_bytes());
    b.extend_from_slice(&1_u16.to_le_bytes());
    b.extend_from_slice(&8000_u32.to_le_bytes());
    b.extend_from_slice(&16000_u32.to_le_bytes());
    b.extend_from_slice(&2_u16.to_le_bytes());
    b.extend_from_slice(&16_u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&size.to_le_bytes());
    b.resize(b.len() + size as usize, 0);
    b
}
fn source_bytes(i: usize) -> (&'static str, Vec<u8>, Option<String>) {
    let t = format!("fixture {i:04} ABCDEFGHIJKLMNOP\n真实合成来源 {i:04}\n");
    match i%10 {
      0=>("txt",t.clone().into_bytes(),Some(t)),
      1=>{let m=format!("# {t}");("md",m.clone().into_bytes(),Some(m))},
      2=>("html",format!("<!doctype html><html lang=\"zh\"><meta charset=\"utf-8\"><title>{i}</title><p>{t}</p></html>").into_bytes(),None),
      3=>("csv",format!("id,content\r\n{i},sample-{i}\r\n").into_bytes(),None),
      4=>("json",json!({"id":i,"content":t}).to_string().into_bytes(),None),
      5=>("srt",format!("1\n00:00:01,000 --> 00:00:02,000\nfixture {i}\n\n").into_bytes(),None),
      6=>("eml",format!("From: fixture@example.invalid\r\nTo: fixture@example.invalid\r\nSubject: Test {i}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{t}").into_bytes(),None),
      7=>("pdf",pdf_bytes(i),None),8=>("png",png_bytes(i),None),_=>("wav",wav_bytes(i),None)
    }
}
fn id(v: &Value) -> &str {
    v["document_id"].as_str().unwrap()
}
fn doc_pin(v: &Value) -> Value {
    json!({"kind":"document","id":id(v),"revision":format!("{}:{}",v["version"].as_i64().unwrap(),v["content_sha256"].as_str().unwrap())})
}
fn source_pin(s: &Material) -> Value {
    json!({"kind":"source","id":s.id,"revision":s.hash})
}
fn pk(v: &Value) -> String {
    serde_json::to_string(&v["pin"]).unwrap()
}
fn grant(k: &str, state: &str) -> Value {
    json!({"type":"doc","attrs":{"archeaxis_context_grant":{
      "schema":"archeaxis.context-grant/v1","purpose":"P23合成权限测试","consumer":"local-machine",
      "operations":["answer"],"knowledge_id":k,"provenance":[],"authorization_basis":"p23-test-never-display",
      "expires_at":null,"state":state}},"content":[]})
}
fn research_project(a: &Value, b: &Value, extra: Option<&Value>, i: usize) -> Value {
    let mut m = vec![
        json!({"id":"left","note":"固定来源一","reference":{"kind":"document","document_id":id(a),"version":1,"block_id":"block1"}}),
        json!({"id":"right","note":"固定来源二","reference":{"kind":"document","document_id":id(b),"version":1,"block_id":"block1"}}),
    ];
    if let Some(v) = extra {
        m.push(json!({"id":"privacy","note":"p23-private-research-marker","reference":{"kind":"document","document_id":id(v),"version":1,"block_id":"block1"}}));
    }
    json!({"type":"doc","attrs":{"archeaxis_research":{"schema":"archeaxis.research/v1","question":format!("合成专题 {i:04}"),"materials":m,"hypotheses":[],"methods":[],"experiments":[],"counterevidence":[],"conclusions":[],"unresolved":[]}},"content":[]})
}
fn seed_inputs(c: &mut Connection) -> Fixture {
    let tx = c.transaction().unwrap();
    let mut originals = Vec::new();
    for i in 0..SOURCES {
        let (format, bytes, plain) = source_bytes(i);
        let name = format!("同名合成原件.{format}");
        let url = format!("https://example.invalid/p23-fixture/{i}");
        let origin = (format == "html").then_some(source::OriginInfo {
            kind: "url",
            origin_ref: &url,
            original_name: Some(&name),
            received_at: None,
        });
        let source::ImportOutcome::Imported { source_id, sha256 } =
            source::import_source_tx(&tx, &bytes, &name, origin).unwrap()
        else {
            panic!("distinct synthetic source bytes expected at {i}");
        };
        originals.push(Material {
            id: source_id,
            hash: sha256,
            format,
            plain,
        });
    }
    tx.commit().unwrap();
    let first_note = document::create_optional(
        c,
        None,
        None,
        "独立笔记",
        doc("p23-original-independent-note"),
    )
    .unwrap();
    for i in 1..300 {
        document::create_optional(
            c,
            None,
            None,
            "独立笔记",
            doc(&format!("用户独立笔记 {i:04}")),
        )
        .unwrap();
    }
    // PERSONAL_EXPERIENCE is not an admitted knowledge_type in the generated
    // contract. Personal experience is a real V3 source_type on a legal kind.
    let experience_metadata = knowledge::KnowledgeV3Metadata {
        source_type: "personal_experience".into(),
        owner: "human".into(),
        support_level: "none".into(),
        confidence: None,
        risk_level: "low".into(),
        valid_from: None,
        valid_to: None,
        external_evidence: Vec::new(),
        requires_human_review: true,
    };
    let mut expected_experiences = BTreeSet::new();
    for i in 0..100 {
        let k = knowledge::create_knowledge_v3(
            c,
            "PERSONAL_DEFINITION",
            &format!("用户独立经验 {i:04}"),
            "candidate",
            None,
            None,
            "human",
            Some(&experience_metadata),
        )
        .unwrap();
        assert!(expected_experiences.insert(k));
    }
    // Assert the actual projection, not a label or inferred record count.
    let experience_page = list(
        c,
        json!({"filter":{"kind":"knowledge","category":"experience","library":"materials"},"limit":100}),
    )
    .unwrap();
    assert_eq!(experience_page["total"], 100);
    let experience_rows = experience_page["items"].as_array().unwrap();
    assert_eq!(experience_rows.len(), 100);
    let mut observed_experiences = BTreeSet::new();
    for row in experience_rows {
        assert_eq!(row["pin"]["kind"], "knowledge");
        assert_eq!(row["library"], "materials");
        assert_eq!(row["category"], "experience");
        assert_eq!(row["page"], "02");
        assert_eq!(row["status"], "candidate");
        assert!(row["source_id"].is_null());
        assert!(row["source_revision"].is_null());
        let key = row["pin"]["id"].as_str().unwrap();
        assert_eq!(row["pin"]["revision"], key);
        assert!(observed_experiences.insert(key.to_owned()));
    }
    assert_eq!(observed_experiences, expected_experiences);
    let experience_pin = experience_rows[0]["pin"].clone();
    let q = request(c, json!({"pin":experience_pin}));
    let detail = preview(c, q).unwrap();
    assert_eq!(detail["item"]["pin"], experience_pin);
    assert_eq!(detail["item"]["library"], "materials");
    assert_eq!(detail["item"]["category"], "experience");
    assert_eq!(detail["item"]["status"], "candidate");
    assert!(
        detail["item"]["detail"]
            .as_str()
            .unwrap()
            .contains("用户独立经验")
    );
    let selected = originals
        .iter()
        .enumerate()
        .filter(|(_, s)| s.plain.is_some())
        .take(SEEDS)
        .map(|(i, _)| i)
        .collect::<Vec<_>>();
    assert_eq!(selected.len(), SEEDS);
    Fixture {
        sources: originals,
        selected,
        first_note,
        primary: Vec::new(),
        research: Vec::new(),
        knowledge: Vec::new(),
        grants: Vec::new(),
        fanout_documents: BTreeSet::new(),
    }
}
fn add_doc(c: &mut Connection, s: &Material, text: &str) -> Value {
    document::create(c, &s.id, &s.hash, "同名来源笔记", doc(text)).unwrap()
}
fn expand_3000(c: &mut Connection, f: &mut Fixture) {
    for (j, &i) in f.selected.iter().enumerate() {
        let d = add_doc(c, &f.sources[i], &format!("p23-fixed-v1-{j:04}"));
        if j == 0 {
            f.fanout_documents.insert(id(&d).to_owned());
        }
        f.primary.push(d);
    }
    for (j, &i) in f.selected.iter().enumerate() {
        let s = &f.sources[i];
        let text = s.plain.as_ref().unwrap();
        // A literal TXT/MD copy uses the real receipt writer, not a worker job.
        source::record_transform(c, &s.id, "p23_text_fixture_copy", text, None).unwrap();
        let anc =
            anchor::add_anchor(c, &s.id, &s.hash, r#"{"type":"text","start":0,"end":6}"#).unwrap();
        let kid = knowledge::create_knowledge(
            c,
            "FACTUAL_CLAIM",
            &format!("p23合成知识 {j:04}"),
            "accepted",
            None,
            Some(&anc),
            "human",
        )
        .unwrap();
        f.knowledge.push(kid.clone());
        let research = research_project(
            &f.primary[j],
            &f.primary[(j + 1) % SEEDS],
            (j == 0).then_some(&f.first_note),
            j,
        );
        f.research
            .push(document::create_optional(c, None, None, "合成研究专题", research).unwrap());
        f.grants.push(
            document::create_optional(c, None, None, "合成授权记录", grant(&kid, "granted"))
                .unwrap(),
        );
        if j % 2 == 0 {
            let manifest = json!({"schema":"archeaxis.course-manifest/v1","manifest_id":format!("p23-scale-manifest-{j:04}"),
              "title":"合成课程","domain_pack_id":"general","status":"candidate",
              "knowledge_components":[{"component_id":"c1","kind":"fact","title":"合成固定证据","statement":"p23 synthetic source","source_ids":[s.id],"prerequisite_ids":[]}],
              "learning_objectives":[{"objective_id":"o1","title":"定位","statement":"验证来源","knowledge_component_ids":["c1"]}],
              "artifacts":[{"schema":"archeaxis.courseware-artifact/v1","artifact_id":format!("p23-scale-artifact-{j:04}"),"artifact_type":"lesson",
              "title":"合成原生讲义","domain_pack_id":"general","source_ids":[s.id],"knowledge_ids":["c1"],"renderer":"native-lesson",
              "renderer_version":"1.0.0","status":"candidate","interactive":false,"derived_only":true,"human_review_required":true}]});
            course::create_candidate(
                c,
                &manifest,
                &[course::CourseBinding {
                    component_id: "c1".into(),
                    knowledge_id: kid.clone(),
                    knowledge_version: kid.clone(),
                    source_id: s.id.clone(),
                    source_revision: s.hash.clone(),
                }],
            )
            .unwrap();
        } else {
            let card = format!("p23-scale-card-{j:04}");
            study::record_card_reference(c, &card, &kid, None).unwrap();
            study::create_assessment(c, &card, &kid).unwrap();
        }
        // primary + transform + anchor + knowledge + research + grant + two learning
        // objects + twelve actual source-linked notes = 20 per source.
        for n in 0..12 {
            let d = add_doc(c, s, &format!("p23 source-note {j:04}/{n:02}"));
            if j == 0 {
                f.fanout_documents.insert(id(&d).to_owned());
            }
        }
    }
}
fn expand_10000(c: &mut Connection, f: &mut Fixture) {
    // Human-authored notes ABOUT fixed original bytes, not OCR or ASR.
    for (i, s) in f.sources.iter().enumerate() {
        let tx = c.transaction().unwrap();
        for j in 0..10 {
            let d = document::create_optional_tx(
                &tx,
                Some(&s.id),
                Some(&s.hash),
                "来源笔记",
                doc(&format!("固定原件 {i:04} 人工附记 {j:02}")),
                None,
            )
            .unwrap();
            if i == f.selected[0] {
                f.fanout_documents.insert(id(&d).to_owned());
            }
        }
        tx.commit().unwrap();
    }
    let s = &f.sources[f.selected[0]];
    for group in 0..100 {
        let tx = c.transaction().unwrap();
        for n in 0..10 {
            let d = document::create_optional_tx(
                &tx,
                Some(&s.id),
                Some(&s.hash),
                "密集派生笔记",
                doc(&format!("密集来源笔记 {group:03}/{n:02}")),
                None,
            )
            .unwrap();
            f.fanout_documents.insert(id(&d).to_owned());
        }
        tx.commit().unwrap();
    }
}
fn emit(record: Value) {
    println!("AAOS_P23_SCALE {record}");
}
fn us(t: Instant) -> u64 {
    t.elapsed().as_micros() as u64
}
fn read_page(
    c: &mut Connection,
    n: usize,
    scenario: &str,
    sample: usize,
    page: usize,
    q: Value,
) -> Value {
    let t = Instant::now();
    let r = list(c, q).unwrap();
    let elapsed = us(t);
    let t = Instant::now();
    let bytes = serde_json::to_vec(&r).unwrap().len();
    emit(
        json!({"type":"query","population":n,"scenario":scenario,"sample":sample,"page":page,"elapsed_us":elapsed,
      "serialize_us":us(t),"response_bytes":bytes,"count":r["items"].as_array().unwrap().len(),"total":r["total"]}),
    );
    r
}
fn inspect(c: &mut Connection, n: usize, scenario: &str, sample: usize, pin: Value) -> Value {
    let q = request(c, json!({"pin":pin}));
    let t = Instant::now();
    let r = preview(c, q).unwrap();
    let elapsed = us(t);
    let t = Instant::now();
    let bytes = serde_json::to_vec(&r).unwrap().len();
    emit(
        json!({"type":"preview","population":n,"scenario":scenario,"sample":sample,"elapsed_us":elapsed,
        "serialize_us":us(t),"response_bytes":bytes,"related_count":r["related"].as_array().unwrap().len()}),
    );
    assert_eq!(r["item"]["pin"], pin);
    assert_eq!(r["item"]["permissions"]["read"], true);
    r
}
fn expect_totals(c: &mut Connection, n: usize) {
    let (materials, learning, research, ai, documents, knowledge) = match n {
        1000 => (1000, 0, 0, 0, 300, 100),
        3000 => (2600, 200, 100, 100, 1800, 200),
        10000 => (9600, 200, 100, 100, 8800, 200),
        _ => unreachable!(),
    };
    let mut libs = BTreeMap::new();
    for (lib, want) in [
        ("materials", materials),
        ("learning", learning),
        ("research", research),
        ("ai", ai),
    ] {
        let p = list(c, json!({"filter":{"library":lib},"limit":1})).unwrap();
        assert_eq!(p["total"], want, "library {lib}");
        libs.insert(lib, want);
    }
    let m = if n == 1000 { 0 } else { 100 };
    let l = if n == 1000 { 0 } else { 50 };
    let mut kinds = BTreeMap::new();
    for (kind, want) in [
        ("source", 600),
        ("document", documents),
        ("knowledge", knowledge),
        ("transform", m),
        ("anchor", m),
        ("course", l),
        ("artifact", l),
        ("assessment", l),
        ("card", l),
    ] {
        let p = list(c, json!({"filter":{"kind":kind},"limit":1})).unwrap();
        assert_eq!(p["total"], want, "kind {kind}");
        kinds.insert(kind, want);
    }
    emit(
        json!({"type":"population_verified","population":n,"libraries":libs,"kinds":kinds,
      "initial_independent_sources":600,"initial_independent_notes_and_experiences":400,"additional_derived_objects":n-1000}),
    );
}
fn assert_page(r: &Value, n: usize) -> Vec<String> {
    assert_eq!(r["total"], n);
    r["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| {
            assert_eq!(x["permissions"]["read"], true);
            assert!(x.get("search_text").is_none());
            assert!(x["detail"].is_null());
            pk(x)
        })
        .collect()
}
fn walk(c: &mut Connection, n: usize, repeats: usize, f: &Fixture, full: bool) {
    expect_totals(c, n);
    let warm = list(c, json!({"limit":LIMIT,"sort":"title_asc"})).unwrap();
    let first = assert_page(&warm, n);
    assert_eq!(first.len(), LIMIT);
    let mut canonical: Option<Vec<String>> = None;
    for r in 0..repeats {
        let t = Instant::now();
        let one = read_page(
            c,
            n,
            "revisit_one_page",
            r,
            1,
            json!({"limit":LIMIT,"sort":"title_asc"}),
        );
        assert_eq!(assert_page(&one, n), first);
        emit(
            json!({"type":"revisit_total","population":n,"scenario":"revisit_one_page","sample":r,"pages":1,"elapsed_us":us(t)}),
        );
        let mut cursor = Value::Null;
        let mut ordered = Vec::new();
        let mut uniq = BTreeSet::new();
        let t = Instant::now();
        for page in 1..=RETURN_PAGES {
            let p = read_page(
                c,
                n,
                "revisit_twenty_pages",
                r,
                page,
                json!({"limit":LIMIT,"sort":"title_asc","cursor":cursor}),
            );
            let pins = assert_page(&p, n);
            assert_eq!(pins.len(), LIMIT);
            for pin in pins {
                assert!(uniq.insert(pin.clone()));
                ordered.push(pin);
            }
            cursor = p["next_cursor"].clone();
            assert!(cursor.is_string());
        }
        assert_eq!(ordered.len(), RETURN_PAGES * LIMIT);
        assert_eq!(&ordered[..LIMIT], first.as_slice());
        if let Some(p) = &canonical {
            assert_eq!(p, &ordered);
        } else {
            canonical = Some(ordered);
        }
        emit(
            json!({"type":"revisit_total","population":n,"scenario":"revisit_twenty_pages","sample":r,"pages":RETURN_PAGES,"unique_pins":uniq.len(),"elapsed_us":us(t)}),
        );
        // Same 800 fixed ordered pins, from a new null cursor with a limit
        // allowed by the existing Core contract. Keep the original 40 x 20
        // measurements and run the proposed 100 x 8 path independently.
        let mut cursor = Value::Null;
        let mut adaptive = Vec::new();
        let mut adaptive_pages = Vec::new();
        let mut adaptive_uniq = BTreeSet::new();
        let mut adaptive_revision = None;
        let t = Instant::now();
        for page in 1..=8 {
            let p = read_page(
                c,
                n,
                "revisit_eight_pages_100",
                r,
                page,
                json!({"limit":100,"sort":"title_asc","cursor":cursor}),
            );
            if let Some(revision) = &adaptive_revision {
                assert_eq!(&p["revision"], revision);
            } else {
                adaptive_revision = Some(p["revision"].clone());
            }
            let pins = assert_page(&p, n);
            assert_eq!(pins.len(), 100);
            for pin in pins {
                assert!(adaptive_uniq.insert(pin.clone()));
                adaptive.push(pin);
            }
            cursor = p["next_cursor"].clone();
            assert!(cursor.is_string());
            adaptive_pages.push(p);
        }
        assert_eq!(adaptive.len(), 800);
        assert_eq!(&adaptive, canonical.as_ref().unwrap());
        emit(
            json!({"type":"revisit_total","population":n,"scenario":"revisit_eight_pages_100","sample":r,"pages":8,"request_limit":100,"unique_pins":adaptive_uniq.len(),"same_ordered_pins":true,"elapsed_us":us(t)}),
        );
        // One new read-only snapshot, no cross-request cache. Verify all
        // complete page projections and opaque boundaries, not just IDs.
        let probe = request(c, json!({"limit":100,"sort":"title_asc"}));
        let t = Instant::now();
        let batch = query_replay_probe(c, probe, 8, 2 * 1024 * 1024).unwrap();
        let elapsed = us(t);
        assert_eq!(batch, adaptive_pages);
        let t = Instant::now();
        let response_bytes = serde_json::to_vec(&batch).unwrap().len();
        let serialized = us(t);
        assert!(response_bytes <= 2 * 1024 * 1024);
        assert_eq!(batch.len(), 8);
        let advance = list(
            c,
            json!({"limit":100,"sort":"title_asc","cursor":batch[7]["next_cursor"]}),
        )
        .unwrap();
        assert_eq!(assert_page(&advance, n).len(), 100);
        assert!(
            assert_page(&advance, n)
                .iter()
                .all(|pin| !adaptive_uniq.contains(pin))
        );
        emit(
            json!({"type":"revisit_total","population":n,"scenario":"revisit_single_snapshot_eight_pages_100","sample":r,"pages":8,"request_limit":100,"queries":1,"unique_pins":800,"same_complete_pages":true,"response_bytes":response_bytes,"serialize_us":serialized,"elapsed_us":elapsed}),
        );
        let s = &f.sources[f.selected[0]];
        let result = inspect(c, n, "source_fanout", r, source_pin(s));
        let related: BTreeSet<String> = result["related"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|x| x["pin"]["kind"] == "document")
            .map(|x| x["pin"]["id"].as_str().unwrap().to_owned())
            .collect();
        assert!(f.fanout_documents.is_subset(&related));
        let p = read_page(
            c,
            n,
            "fixed_source_filter",
            r,
            1,
            json!({"limit":100,"filter":{"source_id":s.id,"source_revision":s.hash},"sort":"title_asc","group_by_source":true}),
        );
        assert!(p["total"].as_u64().unwrap() >= 1 + f.fanout_documents.len() as u64);
        for item in p["items"].as_array().unwrap() {
            assert_eq!(item["source_id"], s.id);
            assert_eq!(item["source_revision"], s.hash);
        }
        inspect(c, n, "independent_note", r, doc_pin(&f.first_note));
        if n > 1000 {
            let research = inspect(c, n, "two_source_research", r, doc_pin(&f.research[0]));
            for i in 0..2 {
                let pin = doc_pin(&f.primary[i]);
                assert!(
                    research["related"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|x| x["pin"] == pin)
                );
            }
        }
    }
    let p = list(
        c,
        json!({"filter":{"kind":"source","format":"txt","q":"同名合成原件"},"limit":100}),
    )
    .unwrap();
    assert_eq!(p["total"], 60);
    let got: BTreeSet<String> = p["items"].as_array().unwrap().iter().map(pk).collect();
    assert_eq!(got.len(), 60);
    assert!(
        f.sources
            .iter()
            .filter(|s| s.format == "txt")
            .all(|s| got.contains(&serde_json::to_string(&source_pin(s)).unwrap()))
    );
    // At 1k, always visit every row; at larger stages only when explicitly enabled.
    if full || n == 1000 {
        let mut cursor = Value::Null;
        let mut pins = BTreeSet::new();
        let mut page = 0;
        let t = Instant::now();
        loop {
            page += 1;
            let p = read_page(
                c,
                n,
                "full_sweep",
                0,
                page,
                json!({"limit":100,"sort":"title_asc","cursor":cursor}),
            );
            for pin in assert_page(&p, n) {
                assert!(pins.insert(pin));
            }
            cursor = p["next_cursor"].clone();
            if cursor.is_null() {
                break;
            }
            assert!(page <= n.div_ceil(100));
        }
        assert_eq!(pins.len(), n);
        emit(
            json!({"type":"complete_sweep","population":n,"pages":page,"unique_pins":n,"elapsed_us":us(t)}),
        );
    }
}
fn correctness(c: &mut Connection, n: usize, f: &Fixture) {
    let p = list(c, json!({"limit":1,"sort":"title_asc"})).unwrap();
    let old_cursor = p["next_cursor"].clone();
    assert!(old_cursor.is_string());
    let adaptive = list(c, json!({"limit":100,"sort":"title_asc"})).unwrap();
    let adaptive_cursor = adaptive["next_cursor"].clone();
    assert!(adaptive_cursor.is_string());
    assert!(matches!(
        list(c, json!({"limit":101})),
        Err(Error::Invalid(_))
    ));
    for (input, count, budget) in [
        (json!({"limit":40}), 2, 2 * 1024 * 1024),
        (json!({"limit":100}), 0, 2 * 1024 * 1024),
        (json!({"limit":100}), 9, 2 * 1024 * 1024),
        (json!({"limit":100}), 2, 1),
        (
            json!({"limit":100,"cursor":adaptive_cursor}),
            2,
            2 * 1024 * 1024,
        ),
    ] {
        let q = request(c, input);
        assert!(matches!(
            query_replay_probe(c, q, count, budget),
            Err(Error::Invalid(_))
        ));
    }
    let q = request(c, json!({"limit":100,"sort":"title_asc"}));
    let batch = query_replay_probe(c, q, 2, 2 * 1024 * 1024).unwrap();
    assert_eq!(batch[0], adaptive);
    let snapshot_cursor = batch[1]["next_cursor"].clone();
    assert!(snapshot_cursor.is_string());
    assert!(matches!(
        list(
            c,
            json!({"limit":40,"sort":"title_asc","cursor":adaptive_cursor})
        ),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        list(
            c,
            json!({"limit":100,"sort":"title_asc","cursor":old_cursor})
        ),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        list(
            c,
            json!({"limit":1,"sort":"title_desc","cursor":old_cursor})
        ),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        list(
            c,
            json!({"limit":1,"sort":"title_asc","filter":{"kind":"source"},"cursor":old_cursor})
        ),
        Err(Error::Conflict)
    ));
    let first = doc_pin(&f.first_note);
    assert_eq!(list(c, json!({"view":"viewed"})).unwrap()["total"], 0);
    change(c, json!({"action":"favorite_add","pin":first})).unwrap();
    change(
        c,
        json!({"action":"collection_add","pin":first,"name":"合成集合"}),
    )
    .unwrap();
    change(c, json!({"action":"viewed","pin":first})).unwrap();
    document::save(c, id(&f.first_note), 1, doc("p23-updated-v2")).unwrap();
    let old = inspect(c, n, "old_pin_after_new_version", 0, first.clone());
    assert_eq!(old["item"]["current"], false);
    assert!(
        old["item"]["detail"]
            .as_str()
            .unwrap()
            .contains("p23-original-independent-note")
    );
    let p = list(c, json!({"view":"favorites"})).unwrap();
    assert_eq!(p["total"], 1);
    assert_eq!(p["items"][0]["pin"], first);
    assert!(matches!(
        list(c, json!({"limit":1,"sort":"title_asc","cursor":old_cursor})),
        Err(Error::Conflict)
    ));
    // Same privacy transition the existing object-level regression uses.
    let mut private = doc("p23-private-contents-never-display");
    private["attrs"] = json!({"archeaxis_deeptutor_teaching_feedback_candidate":{}});
    document::save(c, id(&f.first_note), 2, private).unwrap();
    let q = request(c, json!({"pin":first}));
    assert!(matches!(preview(c, q), Err(Error::Missing)));
    assert_eq!(list(c, json!({"view":"favorites"})).unwrap()["total"], 0);
    assert_eq!(
        list(c, json!({"view":"collection","collection":"合成集合"})).unwrap()["total"],
        0
    );
    assert_eq!(list(c, json!({})).unwrap()["total"], n - 1);
    assert!(matches!(
        list(
            c,
            json!({"limit":100,"sort":"title_asc","cursor":adaptive_cursor})
        ),
        Err(Error::Conflict)
    ));

    assert!(matches!(
        list(
            c,
            json!({"limit":100,"sort":"title_asc","cursor":snapshot_cursor})
        ),
        Err(Error::Conflict)
    ));
    let q = request(c, json!({"limit":100,"view":"favorites"}));
    let fresh = query_replay_probe(c, q, 2, 2 * 1024 * 1024).unwrap();
    assert_eq!(fresh.len(), 1);
    assert_eq!(fresh[0]["total"], 0);
    assert!(fresh[0]["items"].as_array().unwrap().is_empty());
    assert!(fresh[0]["next_cursor"].is_null());
    if n > 1000 {
        let r = inspect(
            c,
            n,
            "unreadable_related_after_change",
            0,
            doc_pin(&f.research[0]),
        );
        assert!(
            !r["related"]
                .as_array()
                .unwrap()
                .iter()
                .any(|x| x["pin"]["id"] == id(&f.first_note))
        );
        assert_eq!(
            list(c, json!({"filter":{"q":"p23-private-research-marker"}})).unwrap()["total"],
            0
        );
        let kid = &f.knowledge[0];
        let kp = json!({"kind":"knowledge","id":kid,"revision":kid});
        let before = inspect(c, n, "grant_before_revocation", 0, kp.clone());
        assert_eq!(before["item"]["ai_status"], "active");
        let grant_adaptive_cursor =
            list(c, json!({"limit":100,"sort":"title_asc"})).unwrap()["next_cursor"].clone();

        assert!(grant_adaptive_cursor.is_string());
        let q = request(c, json!({"limit":100,"sort":"title_asc"}));
        let grant_batch = query_replay_probe(c, q, 2, 2 * 1024 * 1024).unwrap();
        assert_eq!(grant_batch[0]["next_cursor"], grant_adaptive_cursor);
        let grant_snapshot_cursor = grant_batch[1]["next_cursor"].clone();
        let mq = json!({"filter":{"kind":"knowledge","library":"materials"},"limit":1,"sort":"title_asc"});
        let p = list(c, mq.clone()).unwrap();
        let mut next = mq;
        next["cursor"] = p["next_cursor"].clone();
        assert!(next["cursor"].is_string());
        let snapshot = |v: &Value| context_grant::Consumption {
            document_id: id(v).to_owned(),
            version: v["version"].as_i64().unwrap(),
            content_sha256: v["content_sha256"].as_str().unwrap().to_owned(),
            purpose: "P23合成权限测试".into(),
        };
        let old_scope = snapshot(&f.grants[0]);
        let clock = u64::try_from(
            c.query_row("SELECT unixepoch('now')", [], |r| r.get::<_, i64>(0))
                .unwrap(),
        )
        .unwrap();
        assert!(
            context_grant::consume(c, &old_scope, context_grant::Operation::Answer, kid, clock)
                .is_ok()
        );
        let revoked = document::save(c, id(&f.grants[0]), 1, grant(kid, "revoked")).unwrap();
        assert!(
            context_grant::consume(c, &old_scope, context_grant::Operation::Answer, kid, clock)
                .is_err()
        );
        assert!(
            context_grant::consume(
                c,
                &snapshot(&revoked),
                context_grant::Operation::Answer,
                kid,
                clock
            )
            .is_err()
        );
        assert!(matches!(list(c, next), Err(Error::Conflict)));
        assert!(matches!(
            list(
                c,
                json!({"limit":100,"sort":"title_asc","cursor":grant_adaptive_cursor})
            ),
            Err(Error::Conflict)
        ));
        assert!(matches!(
            list(
                c,
                json!({"limit":100,"sort":"title_asc","cursor":grant_snapshot_cursor})
            ),
            Err(Error::Conflict)
        ));
        let q = request(
            c,
            json!({"limit":100,"sort":"title_asc","filter":{"kind":"knowledge","library":"materials"}}),
        );
        let fresh = query_replay_probe(c, q, 2, 2 * 1024 * 1024).unwrap();
        let selected = fresh
            .iter()
            .flat_map(|p| p["items"].as_array().unwrap())
            .find(|r| r["pin"] == kp)
            .expect("revoked knowledge status in fresh projection");
        assert_eq!(selected["ai_status"], "revoked");
        assert_eq!(selected["permissions"]["read"], true);
        let after = inspect(c, n, "grant_after_revocation", 0, kp);
        assert_eq!(after["item"]["ai_status"], "revoked");
        assert_eq!(selected["ai_scope"], after["item"]["ai_scope"]);
        let hist = inspect(
            c,
            n,
            "historical_grant_after_revocation",
            0,
            doc_pin(&f.grants[0]),
        );
        assert_eq!(hist["item"]["ai_status"], "revoked");
        assert!(hist["item"]["ai_scope"].is_null());
        assert!(
            !serde_json::to_string(&hist)
                .unwrap()
                .contains("p23-test-never-display")
        );
        assert_eq!(
            list(
                c,
                json!({"filter":{"q":"p23-private-contents-never-display"}})
            )
            .unwrap()["total"],
            0
        );
        // The two independently sourced V1 links must stay fixed after changing one head.
        let old = doc_pin(&f.primary[0]);
        document::save(c, id(&f.primary[0]), 1, doc("new source note head")).unwrap();
        let result = inspect(
            c,
            n,
            "fixed_reference_after_source_note_new_head",
            0,
            doc_pin(&f.research[0]),
        );
        assert!(
            result["related"]
                .as_array()
                .unwrap()
                .iter()
                .any(|x| x["pin"] == old)
        );
        let saved = inspect(c, n, "fixed_source_note_after_new_head", 0, old);
        assert_eq!(saved["item"]["current"], false);
        assert!(
            saved["item"]["detail"]
                .as_str()
                .unwrap()
                .contains("p23-fixed-v1-0000")
        );
    }
    let now = list(c, json!({"limit":1})).unwrap()["next_cursor"].clone();
    let stale: Query = request(c, json!({"limit":1,"cursor":now}));
    let now_adaptive = list(c, json!({"limit":100})).unwrap()["next_cursor"].clone();
    let stale_adaptive: Query = request(c, json!({"limit":100,"cursor":now_adaptive}));
    let q = request(c, json!({"limit":100}));
    let restore_batch = query_replay_probe(c, q, 2, 2 * 1024 * 1024).unwrap();
    let restore_cursor = restore_batch[1]["next_cursor"].clone();
    let stale_probe: Query = request(c, json!({"limit":100}));
    let tx = c.transaction().unwrap();
    authorization_fence::install_after_restore(&tx).unwrap();
    tx.commit().unwrap();
    assert!(matches!(query(c, stale), Err(Error::Conflict)));
    assert!(matches!(query(c, stale_adaptive), Err(Error::Conflict)));
    assert!(matches!(
        query_replay_probe(c, stale_probe, 2, 2 * 1024 * 1024),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        list(c, json!({"limit":100,"cursor":restore_cursor})),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        list(c, json!({"limit":100,"cursor":now_adaptive})),
        Err(Error::Conflict)
    ));
    assert!(matches!(
        list(c, json!({"limit":1,"cursor":now})),
        Err(Error::Conflict)
    ));
    emit(
        json!({"type":"correctness_boundary","population_before_mutation":n,"fixed_history":true,"private_pin_hidden":true,
       "favorite_hidden":true,"collection_hidden":true,"restore_stale_cursor_rejected":true,
       "grant_revocation_and_related_privacy_tested":n>1000,"two_source_fixed_version_tested":n>1000}),
    );
}
#[test]
#[ignore = "opt-in synthetic scale probe, not normal CI or release qualification"]
fn mixed_independent_1000_then_3000_10000_real_domain() {
    let max = std::env::var("AAOS_P23_SCALE_MAX")
        .unwrap_or_else(|_| "1000".into())
        .parse::<usize>()
        .unwrap();
    assert!([1000, 3000, 10000].contains(&max));
    let repeats = std::env::var("AAOS_P23_SCALE_REPEATS")
        .unwrap_or_else(|_| "3".into())
        .parse::<usize>()
        .unwrap();
    assert!((1..=10).contains(&repeats));
    let full = matches!(
        std::env::var("AAOS_P23_SCALE_FULL_SWEEP").as_deref(),
        Ok("1")
    );
    let (_dir, mut c) = database();
    let t = Instant::now();
    let mut f = seed_inputs(&mut c);
    emit(
        json!({"type":"seed","population":1000,"elapsed_us":us(t),"source_count":600,"independent_count":400,"fixture_scope":"synthetic_real_domain_writers_only"}),
    );
    walk(&mut c, 1000, repeats, &f, full);
    if max >= 3000 {
        let t = Instant::now();
        expand_3000(&mut c, &mut f);
        emit(
            json!({"type":"seed","population":3000,"additional_derived_objects":2000,"elapsed_us":us(t)}),
        );
        walk(&mut c, 3000, repeats, &f, full);
    }
    if max >= 10000 {
        let t = Instant::now();
        expand_10000(&mut c, &mut f);
        emit(
            json!({"type":"seed","population":10000,"additional_derived_objects":7000,"elapsed_us":us(t)}),
        );
        walk(&mut c, 10000, repeats, &f, full);
    }
    correctness(&mut c, max, &f);
    emit(
        json!({"type":"complete","max_population":max,"repeats":repeats,"full_sweep_at_scale":full,"result":"DOMAIN_ASSERTIONS_PASSED","browser":false,"physical_device":false,"worker_execution":false,"model_execution":false}),
    );
}
