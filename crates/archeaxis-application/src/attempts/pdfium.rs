//! Invariants of the v2 projection only. The worker measures the geometry;
//! Core checks internal consistency before accepting its page and line claims.
use super::Line;
use serde_json::Value;

fn numbers<const N: usize>(v: &Value) -> Option<[f64; N]> {
    let a = v.as_array()?;
    if a.len() != N {
        return None;
    }
    let mut points = [0.0; N];
    for (point, value) in points.iter_mut().zip(a) {
        *point = value.as_f64().filter(|n| n.is_finite())?;
    }
    Some(points)
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-8 * b.abs().max(1.0)
}

fn valid_box(v: &Value) -> Option<[f64; 4]> {
    let b = numbers::<4>(v)?;
    (b[0] < b[2] && b[1] < b[3]).then_some(b)
}

fn page_geometry(g: &Value) -> Option<()> {
    if g["unit"] != "pdf-point-user-unit-1" || g["origin"] != "unrotated effective CropBox top-left"
    {
        return None;
    }
    let m = valid_box(&g["media_box"])?;
    let c = valid_box(&g["declared_crop_box"])?;
    let b = valid_box(&g["effective_crop_box"])?;
    if b != [
        m[0].max(c[0]),
        m[1].max(c[1]),
        m[2].min(c[2]),
        m[3].min(c[3]),
    ] {
        return None;
    }
    let [w, h] = numbers::<2>(&g["unrotated_size_pt"])?;
    if w <= 0.0 || h <= 0.0 || !close(b[2] - b[0], w) || !close(b[3] - b[1], h) {
        return None;
    }
    let display = match g["rotation_clockwise_degrees"].as_u64()? {
        0 | 180 => [w, h],
        90 | 270 => [h, w],
        _ => return None,
    };
    (numbers::<2>(&g["display_size_pt"])? == display).then_some(())
}

pub(super) fn page_facts_valid(facts: &[Value], empty: &[Value], markup: &Value) -> bool {
    if facts.iter().any(|fact| {
        fact["chars"].as_u64().is_none() || page_geometry(&fact["page_geometry"]).is_none()
    }) {
        return false;
    }
    let mut last = 0;
    for v in empty {
        let Some(p) = v.as_u64() else { return false };
        if p <= last || p > facts.len() as u64 {
            return false;
        }
        last = p;
    }
    markup["items"].as_array().is_some_and(|items| {
        items.iter().all(|row| {
            row["page"]
                .as_u64()
                .is_some_and(|page| (1..=facts.len() as u64).contains(&page))
                && numbers::<4>(&row["bbox"]).is_some()
                && row.get("vertices").is_none_or(|v| {
                    v.as_array()
                        .is_some_and(|vs| vs.iter().all(|xy| numbers::<2>(xy).is_some()))
                })
        })
    })
}

pub(super) fn raster_valid(page: &Value, raster: &Value) -> bool {
    let Some(size) = numbers::<2>(&page["display_size_pt"]) else {
        return false;
    };
    for (pt, dim, scale) in [
        (size[0], "width_px", "effective_scale_x"),
        (size[1], "height_px", "effective_scale_y"),
    ] {
        let Some(px) = raster[dim]
            .as_u64()
            .filter(|n| (1..=i32::MAX as u64).contains(n))
        else {
            return false;
        };
        // The adapter uses decimal point sizes and rounds up before rendering.
        // Snap tiny binary round-off at an exact pixel boundary only.
        let raw = pt * 150.0 / 72.0;
        let nearest = raw.round();
        let expected = if (raw - nearest).abs() <= 4.0 * f64::EPSILON * raw.abs() {
            nearest
        } else {
            raw.ceil()
        };
        if px as f64 != expected
            || !raster[scale]
                .as_f64()
                .is_some_and(|s| close(s, px as f64 / pt))
        {
            return false;
        }
    }
    true
}

/// Python joins page text with a single newline. A separator at page end
/// belongs to the previous page. Spans use Unicode scalar offsets.
pub(super) fn page_lines_valid(text: &str, lines: &[Line], params: &Value) -> bool {
    let Some(facts) = params["structure"]["page_facts"].as_array() else {
        return false;
    };
    let Some(empty) = params["pages_without_text"].as_array() else {
        return false;
    };
    let mut declared = empty.iter().peekable();
    let mut chars = text.chars();
    let mut lines = lines.iter().peekable();
    let mut end = 0usize;
    for (i, row) in facts.iter().enumerate() {
        if i > 0 {
            if chars.next() != Some('\n') {
                return false;
            }
            end += 1;
        }
        let Some(len) = row["chars"].as_u64().and_then(|n| usize::try_from(n).ok()) else {
            return false;
        };
        let mut blank = true;
        for _ in 0..len {
            let Some(ch) = chars.next() else {
                return false;
            };
            blank &= ch.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&ch);
        }
        let page = i + 1;
        let listed = declared
            .peek()
            .is_some_and(|p| p.as_u64() == Some(page as u64));
        if listed != blank {
            return false;
        }
        if listed {
            declared.next();
        }
        end += len;
        let key = format!("page-{page}");
        while let Some(line) = lines.next_if(|line| line.char_start <= end) {
            if line.path.len() != 2 || line.path[0] != key {
                return false;
            }
        }
    }
    chars.next().is_none() && lines.next().is_none() && declared.next().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn global_lines_still_need_the_correct_pdf_page() {
        let text = "第1页\n\n\nSecond page";
        let (mut lines, _) = super::super::expected_lines(text);
        let mut params = json!({"structure":{"page_facts":[{"chars":4},{"chars":0},{"chars":11}]},"pages_without_text":[2]});
        for (line, page) in lines.iter_mut().zip([1, 1, 2, 3]) {
            line.path.insert(0, format!("page-{page}"));
        }
        assert!(page_lines_valid(text, &lines, &params));
        lines[3].path[0] = "page-1".into();
        assert!(!page_lines_valid(text, &lines, &params));
        lines[3].path[0] = "page-3".into();
        params["structure"]["page_facts"][2]["chars"] = json!(10);
        assert!(!page_lines_valid(text, &lines, &params));
    }
}
