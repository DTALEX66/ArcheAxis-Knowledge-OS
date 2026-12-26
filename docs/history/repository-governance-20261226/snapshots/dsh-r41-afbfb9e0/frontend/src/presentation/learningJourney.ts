import {coreCommand} from "../api/core";
import type {CoreOperation} from "../api/generated/core-contract";
import {learningTitle} from "./learningTitle";
import {readCourse,type Course} from "../components/KnowledgeCoursePanel";
import {reviewAnswers} from "./learningReviewReadback";
import type {ReadingScope as ArchiveScope} from "./coreReadingPlace";
type ArchivedReview = {question:string;content:string;answers:ReturnType<typeof reviewAnswers>};
export type LearningJourneyTarget={item_key:string;display_title?:string;knowledge_id:string;knowledge_version:string;assessment_id:string;source_id:string|null;anchor_id:string|null;course?:Course;archivedReview?:ArchivedReview};
type LearningJourneyReader=(operation:CoreOperation,payload?:Record<string,unknown>)=>Promise<unknown>;
function record(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("invalid learning identity");return value as Record<string,unknown>;}
export function assertJourneyAssessment(value:unknown,target:LearningJourneyTarget){const a=record(value);if(a.item_key!==target.item_key||a.assessment_id!==target.assessment_id||a.knowledge_id!==target.knowledge_id||a.knowledge_version!==target.knowledge_version||a.source_id!==target.source_id||a.anchor_id!==target.anchor_id)throw new Error("learning assessment identity changed");}
/** Supersession permits inspecting a prior attempt, never entering the live practice or submission flow. */
async function archivedReview(course:Course,a:Record<string,unknown>,read:LearningJourneyReader,
                              scope:ArchiveScope|"standalone"):Promise<ArchivedReview>{
 const state=record(a.knowledge_state);
 if(state.knowledge_id!==course.knowledgeId||state.status!=="accepted"||state.currentness!=="superseded"||
    state.active!==false||typeof a.anchor_id!=="string"||!a.anchor_id||typeof a.question!=="string"||!a.question.trim()||
    typeof a.content!=="string"||!a.content.trim()||typeof a.item_key!=="string")throw Error("invalid historical assessment");
 const identity=scope==="standalone"?record(await read("reading_place_read",{})):scope;
 if(typeof identity.workspace_id!=="string"||!identity.workspace_id||typeof identity.restore_epoch!=="string"||!identity.restore_epoch)
   throw Error("missing historical workspace");
 const history=record(await read("learning_history",{item_key:a.item_key}));
 if(history.item_key!==a.item_key)throw Error("historical item mismatch");
 const answers=reviewAnswers(history,a.item_key).filter(row=>row.assessmentId===a.assessment_id&&
   row.knowledgeVersion===course.knowledgeId&&row.questionVersion===(a.question_version??null));
 // Authorize last. Core checks the original bytes, permissions, supersession and restore epoch on every read.
 const body={workspace_id:identity.workspace_id,restore_epoch:identity.restore_epoch,artifact_id:course.artifactId,
   knowledge_id:course.knowledgeId,source_id:course.sourceId,source_revision:course.sourceRevision};
 const receipt=record(await read("course_lesson_snapshot_read",{course_id:course.id,body}));
 if(receipt.schema!=="archeaxis.course-lesson-snapshot/v1"||receipt.course_id!==course.id||
    receipt.anchor_id!==a.anchor_id||receipt.stale!==true||receipt.worker_invoked!==false||
    Object.entries(body).some(([k,v])=>receipt[k]!==v)||
    !(receipt.status==="saved"&&typeof receipt.snapshot_sha256==="string"&&/^[a-f0-9]{64}$/.test(receipt.snapshot_sha256)||
      receipt.status==="summary_only"&&receipt.lesson===null&&receipt.snapshot_sha256===null))
   throw Error("historical course permission mismatch");
 return {question:a.question,content:a.content,answers};
}
/** Read the exact persisted assessment; never create a substitute or select a search hit. */
export async function resolveLearningJourney(item_key:string,read:LearningJourneyReader=coreCommand,archiveScope?:ArchiveScope|"standalone"):Promise<LearningJourneyTarget>{
 const a=record(await read("assessment_get",{item_key}));
 if(a.restricted===true)throw new Error("learning assessment access restricted");
 if(a.item_key!==item_key||typeof a.assessment_id!=="string"||!a.assessment_id||typeof a.knowledge_id!=="string"||!a.knowledge_id||a.knowledge_version!==a.knowledge_id||typeof a.question!=="string"||typeof a.content!=="string"||!(a.source_id===null||typeof a.source_id==="string")||!(a.anchor_id===null||typeof a.anchor_id==="string"))throw new Error("unverified assessment binding");
 const knowledge=record(await read("knowledge_get",{id:a.knowledge_id}));
 if(knowledge.knowledge_id!==a.knowledge_id||knowledge.status!=="accepted"||knowledge.source_id!==a.source_id||knowledge.anchor_id!==a.anchor_id)throw new Error("learning requires the exact accepted knowledge");
 let course:Course|undefined;
 if(item_key.startsWith("course:")){
  const match=/^course:([A-Za-z0-9][A-Za-z0-9_.-]{0,255}):artifact:([A-Za-z0-9][A-Za-z0-9_.-]{0,255})$/.exec(item_key);
  if(!match)throw new Error("invalid course learning key");
  course=readCourse(await read("course_get",{course_id:match[1]}),a.knowledge_id,undefined,archiveScope!==undefined);
  if(course.id!==match[1]||course.artifactId!==match[2]||course.sourceId!==a.source_id)throw new Error("course learning identity mismatch");
 }
 const archive=course?.stale&&archiveScope?await archivedReview(course,a,read,archiveScope):undefined;
 return {...(archive?{archivedReview:archive}:{}),item_key,display_title:learningTitle(course?.title,a.content),knowledge_id:a.knowledge_id,knowledge_version:a.knowledge_id,assessment_id:a.assessment_id,source_id:a.source_id as string|null,anchor_id:a.anchor_id as string|null,course};
}
