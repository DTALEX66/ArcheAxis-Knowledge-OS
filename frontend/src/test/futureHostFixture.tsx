import type {ReactNode} from "react";
import {vi} from "vitest";
import {CoreWorkingStateSession,type WorkingRead} from "../presentation/coreWorkingState";
import {CoreWorkingStateProvider} from "../presentation/useCoreWorkingState";
import * as contract from "../presentation/futureHostSlot";
export const HOST_FIXTURE_SCOPE={workspaceId:"a".repeat(32),restoreEpoch:"initial"};
export async function futureHostFixture(){
 const read:WorkingRead={schema:"archeaxis.ui-working-state/v1",workspace_id:HOST_FIXTURE_SCOPE.workspaceId,restore_epoch:HOST_FIXTURE_SCOPE.restoreEpoch,state_revision:0,state:{drafts:{},opened_documents:[],active_document:null,page_id:null,pending_original:null},draft_digests:{},pending_document_id:null,recovery_candidates:null,recovery_requires_confirmation:false};
 const call=vi.fn(async()=>structuredClone(read));const session=new CoreWorkingStateSession({read:call,write:call,clearSaved:call,recover:call});await session.load();
 return {wrap:(children:ReactNode)=><CoreWorkingStateProvider session={session}>{children}</CoreWorkingStateProvider>,spy:vi.spyOn(contract,"reserveFutureHostSlot"),call};
}
