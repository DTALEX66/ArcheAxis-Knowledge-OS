type Row = Record<string, unknown>;
type Answer = {
  assessmentId:string; knowledgeVersion:string; questionVersion:string|null;
  answer:string; correct:boolean; rating:number; nextReview:unknown; eventId:number;
};
export type ReviewSubmission = {body:Row; receipt:Row};

/** A restricted event wins over a state read that finished before revocation. */
export function hasRestrictedReview(raw: unknown, key: string, eventId?: unknown) {
  if (!object(raw) || raw.item_key !== key || !Array.isArray(raw.events)) return false;
  return raw.events.some(event => {
    if (!object(event) || (eventId !== undefined && event.event_id !== eventId)
      || typeof event.outcome !== "string") return false;
    try { return JSON.parse(event.outcome)?.restricted === true; }
    catch { return false; }
  });
}

function object(value:unknown):value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function matches(value:Row,body:Row) {
  const proof=value.review_evidence;
  return object(proof) && proof.schema === "archeaxis.learning-review-evidence/v2"
    && value.answer===body.answer && proof.correct===body.correct && proof.rating===body.rating
    && proof.knowledge_version===body.knowledge_version && proof.question_version===(body.question_version??null);
}

// A 2xx without the stored evidence cannot release the original pending request.
export function validateSubmission(body:Row, receipt:Row):ReviewSubmission {
  if (!Number.isSafeInteger(receipt.event_id) || Number(receipt.event_id)<1 || !matches(receipt,body)
    || (receipt.item_key!==undefined && receipt.item_key!==body.item_key)) throw new Error("review receipt mismatch");
  return {body,receipt};
}

function parseReview(event:unknown):Answer|null {
  if (!object(event) || event.kind!=="review" || !Number.isSafeInteger(event.event_id)
    || Number(event.event_id)<1 || typeof event.outcome!=="string") return null;
  let row:unknown;
  try { row=JSON.parse(event.outcome); } catch { return null; }
  if (!object(row) || typeof row.assessment_id!=="string" || !row.assessment_id
    || typeof row.answer!=="string" || !row.answer.trim()) return null;
  const evidence=row.review_evidence;
  if (!object(evidence) || evidence.schema!=="archeaxis.learning-review-evidence/v2"
    || typeof evidence.knowledge_version!=="string" || !evidence.knowledge_version
    || !(evidence.question_version===null || typeof evidence.question_version==="string")
    || typeof evidence.correct!=="boolean" || row.outcome!==(evidence.correct?"correct":"incorrect")
    || typeof evidence.rating!=="number" || !Number.isInteger(evidence.rating)
    || evidence.rating<1 || evidence.rating>4 || (evidence.rating===1)===evidence.correct) return null;
  return {assessmentId:row.assessment_id, knowledgeVersion:evidence.knowledge_version, questionVersion:evidence.question_version,
    answer:row.answer,correct:evidence.correct,rating:evidence.rating,nextReview:event.next_review,eventId:Number(event.event_id)};
}

/** Only show answers from this item. Old rows without typed evidence stay in the original readback. */
export function reviewAnswers(raw:unknown,key:string,submission?:ReviewSubmission) {
  if (!object(raw) || !Array.isArray(raw.events) || (raw.item_key!==undefined && raw.item_key!==key)
    || (raw.count!==undefined && raw.count!==raw.events.length)) throw new Error("review history mismatch");
  const rows:Answer[]=[];
  const seen=new Set<number>();
  if (raw.item_key===key) for (const event of raw.events) {
    if (object(event) && typeof event.event_id==="number") {
      if (seen.has(event.event_id)) throw new Error("review history conflict");
      seen.add(event.event_id);
    }
    const answer=parseReview(event);
    if (answer) rows.push(answer);
  }
  if (submission) {
    const {body,receipt}=submission;
    const saved=rows.find(row=>row.eventId===receipt.event_id);
    if (!saved || key!==body.item_key || saved.assessmentId!==body.assessment_id
      || saved.knowledgeVersion!==body.knowledge_version || saved.questionVersion!==(body.question_version??null)
      || saved.answer!==body.answer || saved.correct!==body.correct || saved.rating!==body.rating
      || saved.nextReview!==receipt.next_review) throw new Error("submitted review not in history");
  }
  return rows.sort((a,b)=>b.eventId-a.eventId);
}
