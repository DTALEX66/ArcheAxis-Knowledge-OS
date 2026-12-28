import { describe, expect, it } from "vitest";
import type { ResourceItem } from "../api/personalResources";
import { resourceLanding } from "../presentation/personalAssetVisit";

const digest="a".repeat(64);
function item(patch:Partial<ResourceItem>={}):ResourceItem {
  return {pin:{kind:"document",id:"doc1",revision:"7:"+digest},version:7,title:"记录",
    source_id:null,source_revision:null,relations:[],current:true,status:"current",page:"04",category:"graph",
    ...patch} as ResourceItem;
}

describe("我的资源专业页身份",()=>{
  it.each([["03","note"],["04","graph"],["05","research"],["21","canvas"],["13","skill"],["07","course"],["06","progress"]])(
    "只传递 %s 的受核文档版本 %s",(page,category)=>{
      expect(resourceLanding(item({page,category}))).toMatchObject({
        page,kind:"document",row:{document_id:"doc1",version:7,content_sha256:digest},
      });
      expect(resourceLanding(item({page,category,version:8}))).toBeUndefined();
      expect(resourceLanding(item({page,category,current:false}))).toBeUndefined();
    });
  it("only sends a readable current AI rubric to its exact P14 owner",()=>{
    const row=item({page:"14",library:"ai",category:"rubric",permissions:{read:true,organize:false},updated_at:null});
    expect(resourceLanding(row)).toEqual({kind:"rubric",page:"14",pin:{document_id:"doc1",version:7,content_sha256:digest},updatedAt:null});
    expect(resourceLanding({...row,updated_at:"2026-12-28T00:00:00Z"})).toMatchObject({updatedAt:"2026-12-28T00:00:00Z"});
    for(const bad of [{permissions:{read:false,organize:false}},{version:8},{status:"withdrawn"},{status:"historical"},{page:"03"},{library:"materials"},{source_id:"unrelated"},{pin:{kind:"document",id:"doc1",revision:"7:bad"}}]){
      expect(resourceLanding({...row,...bad} as ResourceItem)).toBeUndefined();
    }
  });
  it("转换结果不冒充可编辑画布，旧版本不跳头版",()=>{
    expect(resourceLanding(item({page:"21",category:"canvas",pin:{kind:"canvas",id:"other",revision:digest}})))
      .toEqual({page:"21",kind:"section"});
    expect(resourceLanding(item({status:"historical"}))).toBeUndefined();
    expect(resourceLanding(item({page:"23"}))).toBeUndefined();
  });
  it("只打开能同时确认课程和原生讲义的对象",()=>{
    const row=item({page:"07",category:"course",pin:{kind:"course",id:"course1",revision:digest},
      locator:{artifact_id:"lesson1",renderer:"native-lesson"},relations:[{kind:"artifact",id:"lesson1",revision:digest}]});
    expect(resourceLanding(row)).toEqual({page:"07",kind:"course",courseId:"course1",artifactId:"lesson1"});
    expect(resourceLanding({...row,relations:[]})).toEqual({page:"07",kind:"section"});
    expect(resourceLanding({...row,status:"stale"})).toEqual({page:"07",kind:"section"});
  });
  it("复习入口保留题目和知识版本，缺少绑定时不选择其他题",()=>{
    const row=item({page:"06",pin:{kind:"assessment",id:"test1",revision:digest},
      locator:{item_key:"learning:key"},relations:[{kind:"knowledge",id:"fact1",revision:"fact1"}]});
    expect(resourceLanding(row)).toEqual({kind:"review",page:"06",itemKey:"learning:key",assessment:"test1",knowledge:"fact1"});
    expect(resourceLanding({...row,relations:[]})).toEqual({page:"06",kind:"section"});
  });
  it("教学记录使用内容摘要，知识使用来源与锚点",()=>{
    expect(resourceLanding(item({page:"09",pin:{kind:"teaching",id:"proposal1",revision:digest}})))
      .toEqual({kind:"teaching",page:"09",recordId:"proposal1",hash:digest});
    expect(resourceLanding(item({page:"02",pin:{kind:"knowledge",id:"fact1",revision:"fact1"},
      source_id:"source1",source_revision:digest,locator:{anchor_id:"anchor1"}})))
      .toEqual({kind:"knowledge",page:"02",id:"fact1",source:"source1",anchor:"anchor1"});
  });
});
