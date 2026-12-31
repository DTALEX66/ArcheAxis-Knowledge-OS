import type { ResourceItem, ResourcePage, ResourceScope } from "../api/personalResources";
type SourceRow={source_id:string;sha256:string;original_name:string;imported_at?:string;source_revision?:string};

export const ORIGINAL_TEST_SCOPE={workspace_id:"synthetic-workspace",restore_epoch:"synthetic-epoch"};

export function directoryFixture(rows:readonly SourceRow[], payload?:Record<string,unknown>):ResourcePage {
  const body=payload?.body as {filter?:{kind?:string;library?:string;q?:string};limit?:number;cursor?:string|null}&ResourceScope;
  if(body?.filter?.kind!=="source"||body.filter.library!=="materials"||body.limit!==24)
    throw new Error("Expected the real source-kind catalogue query");
  const query=(body.filter.q??"").toLowerCase();
  const matching=rows.filter(row=>row.original_name.toLowerCase().includes(query));
  const offset=body.cursor ? Number(body.cursor.replace(/^fixture:/,"")) : 0;
  if(!Number.isSafeInteger(offset)||offset<0)throw new Error("Opaque fixture cursor mismatch");
  const items:ResourceItem[]=matching.slice(offset,offset+24).map(row=>{
    const format=row.original_name.split(".").at(-1)?.toLowerCase()??"original";
    return {pin:{kind:"source",id:row.source_id,revision:row.sha256},title:row.original_name,
      category:({png:"image",mp3:"audio",mp4:"video",html:"web"} as Record<string,string>)[format]??"original",
      library:"materials",version:null,page:"03",summary:"原件尚无文本转换结果",format,tags:[],status:"unparsed",
      created_at:row.imported_at??null,updated_at:row.imported_at??null,source_id:row.source_id,source_revision:row.sha256,
      preview:"original",ai_status:"not_applicable",ai_scope:null,relations:[],detail:null,locator:null,current:true,
      permissions:{read:true,organize:true},favorite:false,collections:[],viewed_at:null};
  });
  return {schema:"archeaxis.personal-resources/v1",workspace_id:body.workspace_id,restore_epoch:body.restore_epoch,
    revision:0,total:matching.length,items,next_cursor:offset+items.length<matching.length?`fixture:${offset+items.length}`:null,
    collections:[],views:[],facets:{categories:[],formats:[],tags:[],statuses:[],ai_statuses:[]}};
}
