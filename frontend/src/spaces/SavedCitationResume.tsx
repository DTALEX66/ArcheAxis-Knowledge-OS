import { useId, useRef, useState } from "react";
import { coreCommand } from "../api/core";
import type { AnchorDto, AnchorsListDto, SourceDto, SourcesListDto } from "../api/generated/core-contract";
import type { SourceJourneyTarget } from "../presentation/sourceJourney";
import { citationLabel } from "../presentation/readingPlace";

function positionLabel(source: SourceDto, anchor: AnchorDto) {
  if (anchor.source_id !== source.source_id || anchor.source_revision !== source.source_revision ||
      anchor.location_status !== "located" || !anchor.anchor_id) return null;
  try {
    return citationLabel(source, anchor.position);
  } catch { /* An unreadable locator remains in the source history. */ }
  return null;
}

/** Read existing citations on demand. Neither loading nor browsing records a position. */
export function SavedCitationResume({ onRead }: {
  onRead: (target: SourceJourneyTarget) => boolean;

}) {
  const generation = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<SourceDto[]>([]);
  const [selected, setSelected] = useState<SourceDto>();
  const [anchors, setAnchors] = useState<AnchorDto[]>([]);
  const [message, setMessage] = useState("");

  function close() {
    generation.current++;
    setOpen(false);
  }

  async function load(source?: SourceDto) {
    const request = ++generation.current;
    setSelected(source);
    setAnchors([]);
    setMessage("正在读取…");
    try {
      if (!source) {
        setSources([]);
        const result = await coreCommand<SourcesListDto>("sources_list");
        if (request !== generation.current) return;

        const rows = result.sources.filter(row => /\.(srt|vtt|txt|md|pdf|ods)$/i.test(row.original_name));
        setSources(rows);
        setMessage(rows.length ? "请选择原件，再选择已保存的引文。" : "没有可读取引文的原件。");
      } else {
        const result = await coreCommand<AnchorsListDto>("anchors_list", { source_id: source.source_id });
        if (request !== generation.current) return;
        setAnchors(result.anchors);
        setMessage(result.anchors.length ? "" : "此原件没有已保存的引文。");
      }
    } catch {
      if (request === generation.current) setMessage("未能读取已保存的位置。请重新选择，原记录保留。");
    }
  }

  return <section className="orbit-citations" aria-label="手动引文回链"
    onBlur={event => {
      if (open && !event.currentTarget.contains(event.relatedTarget)) close();
    }}
    onKeyDown={event => {
      if (!open || event.key !== "Escape" || (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      trigger.current?.focus();
    }}>
    <button type="button" ref={trigger} aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => {
      if (open) close();
      else { setOpen(true); void load(); }
    }}>查找已保存引文</button>
    {open && <div className="orbit-pins" id={panelId}>
      {message && <p role="status">{message}</p>}
      <ul className="stitch-workbench-objects">{sources.map(row => <li key={row.source_id}>
        <button type="button" aria-pressed={selected?.source_id === row.source_id}
          onClick={() => void load(row)}>{row.original_name}</button>
        <small>原件版本 {row.source_revision.slice(0, 12)}</small>
      </li>)}</ul>
      {selected && <ul className="stitch-workbench-objects">{anchors.map(anchor => {
        const label = positionLabel(selected, anchor);
        return <li key={anchor.anchor_id}>{label ? <button type="button" onClick={() => {
          if (!onRead({ source_id: selected.source_id, source_revision: selected.source_revision,
            sha256: selected.sha256, resume: { anchor_id: anchor.anchor_id, position: anchor.position } }))
            setMessage("阅读页未打开，所选引文保留。");
        }}>定位 · {label}</button> : <span>此引文的位置无法核对，未跳转。</span>}</li>;
      })}</ul>}
    </div>}
  </section>;
}
