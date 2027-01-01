import { coreCommand } from "../api/core";

/** Create an independent exercise using the existing fixed-version Core route.
 * Never choose a different knowledge revision or report a score here. */
export async function createFixedKnowledgeAssessment(
  itemKey:string, knowledgeId:string, sourceId:unknown, anchorId:unknown, stillCurrent:()=>boolean,
):Promise<boolean> {
  if(!stillCurrent())return false;
  await coreCommand("learning_reference",{item_key:itemKey,body:{knowledge_id:knowledgeId}});
  if(!stillCurrent())return false;
  const value=await coreCommand<unknown>("assessment_create",{item_key:itemKey,body:{knowledge_id:knowledgeId}});
  if(!stillCurrent())return false;
  if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid assessment");
  const assessment=value as Record<string,unknown>;
  if(assessment.restricted===true||assessment.item_key!==itemKey||assessment.knowledge_id!==knowledgeId||
    assessment.knowledge_version!==knowledgeId||assessment.source_id!==sourceId||assessment.anchor_id!==anchorId||
    typeof assessment.assessment_id!=="string"||!assessment.assessment_id.trim()||
    typeof assessment.question!=="string"||!assessment.question.trim())throw new Error("invalid assessment binding");
  return true;
}
