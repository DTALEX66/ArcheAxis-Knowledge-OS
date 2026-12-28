import { ApiError } from "./client";
import { coreCommand } from "./core";
import type {
  PersonalResourcePin, PersonalResourceItem, PersonalResourcePage, PersonalResourceFilter,
  PersonalResourceQuery, PersonalResourceDetail, PersonalResourceReceipt, PersonalResourceOrganize,
} from "./generated/core-contract";

export type ResourceItem = PersonalResourceItem;
export type ResourcePin = PersonalResourcePin;
export type ResourcePage = PersonalResourcePage;
export type ResourceFilter = PersonalResourceFilter;
export type ResourceSort = NonNullable<PersonalResourceQuery["sort"]>;
export type ResourceDetail = PersonalResourceDetail;
export type ResourceScope = Pick<PersonalResourceQuery,"workspace_id"|"restore_epoch">;
export type ResourceQuery = Omit<PersonalResourceQuery,keyof ResourceScope>;
type Change<T> = T extends unknown ? Omit<T,keyof ResourceScope|"expected_revision"> : never;
export type ResourceChange = Change<PersonalResourceOrganize>;

export const pinKey = ({kind,id,revision}:ResourcePin) => JSON.stringify([kind,id,revision]);
export const sameScope = (a:ResourceScope,b:ResourceScope) => a.workspace_id===b.workspace_id && a.restore_epoch===b.restore_epoch;
export const scopeOf = ({workspace_id,restore_epoch}:ResourceScope):ResourceScope => ({workspace_id,restore_epoch});

export async function readResourceScope():Promise<ResourceScope> {
  return scopeOf(await coreCommand<ResourceScope>("ui_state_read"));
}

const mismatch = () => new ApiError(409,"资源或工作区已变更，请刷新后重试。","incompatible");

export async function queryResources(scope:ResourceScope, query:ResourceQuery):Promise<ResourcePage> {
  const page=await coreCommand<ResourcePage>("personal_resources_query",{body:{...query,...scopeOf(scope)}});
  if (!sameScope(scope,page) || page.items.length>page.total || page.items.length>(query.limit??40)
    || new Set(page.items.map(item=>pinKey(item.pin))).size!==page.items.length
    || page.items.some(item=>!item.permissions.read)
    || (page.next_cursor!==null && (!page.items.length || page.next_cursor===query.cursor))) throw mismatch();
  return page;
}

export async function previewResource(scope:ResourceScope, pin:ResourcePin):Promise<ResourceDetail> {
  const detail=await coreCommand<ResourceDetail>("personal_resources_preview",{body:{...scopeOf(scope),pin}});
  if(!sameScope(scope,detail) || pinKey(detail.item.pin)!==pinKey(pin) || !detail.item.permissions.read) throw mismatch();
  return detail;
}

export async function organizeResource(scope:ResourceScope, revision:number, change:ResourceChange):Promise<PersonalResourceReceipt> {
  const receipt=await coreCommand<PersonalResourceReceipt>("personal_resources_organize",{
    body:{...change,...scopeOf(scope),expected_revision:revision},
  });
  if(!sameScope(scope,receipt) || receipt.revision!==revision+1)
    throw new ApiError(502,"整理结果未能确认，请刷新后核对。","incompatible");
  return receipt;
}
