// Synthetic current Core response and separate readback for mounted review consumers.
export function storedReview(body:Record<string,unknown>,next:unknown="2026-10-20T08:00:00Z",id=1){
  const review_evidence={schema:"archeaxis.learning-review-evidence/v2",correct:body.correct,rating:body.rating,
    question_version:body.question_version??null,knowledge_version:body.knowledge_version};
  const receipt={event_id:id,next_review:next,answer:body.answer,review_evidence};
  const outcome=JSON.stringify({outcome:body.correct?"correct":"incorrect",assessment_id:body.assessment_id,
    answer:body.answer,review_evidence});
  const event={event_id:id,kind:"review",outcome,next_review:next};
  return {receipt,history:{item_key:body.item_key,count:1,events:[event]}};
}
