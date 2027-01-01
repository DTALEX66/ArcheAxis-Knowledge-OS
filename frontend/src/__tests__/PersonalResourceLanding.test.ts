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
  it.each([["classroom","candidate"],["courseware","saved"],["outline","candidate"]])("P23 sends only verified learning documents to P07 (%s)",(category,status)=>{
    const lesson=item({category,status,page:"07",library:"learning",permissions:{read:true,organize:false}});
    expect(resourceLanding(lesson)).toMatchObject({kind:"document",page:"07",category,
      row:{document_id:"doc1",version:7,content_sha256:digest}});
    for(const bad of [{library:"materials"},{page:"03"},{current:false},{status:"historical"},{status:"withdrawn"},
      {permissions:{read:false,organize:false}},{version:8},{pin:{...lesson.pin,revision:"7:invalid"}}]){
      expect(resourceLanding({...lesson,...bad} as ResourceItem)).toBeUndefined();
    }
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

it("P23 研究结论只接受固定文档、版本、指纹和结论标识",()=>{
  const origin={document_id:"study",version:4,content_sha256:digest,conclusion_id:"finding"};
  const row=item({page:"05",library:"research",category:"result",pin:{kind:"knowledge",id:"fact1",revision:"fact1"},
    permissions:{read:true} as ResourceItem["permissions"],locator:{anchor_id:"exact",research_origin:origin}});
  expect(resourceLanding(row)).toEqual({kind:"research-result",id:"fact1",page:"05",source:null,anchor:"exact",origin});
  expect(resourceLanding({...row,locator:{}})).toEqual({kind:"section",page:"05"});
  for(const change of [{library:"learning"},{permissions:{read:false}},{pin:{...row.pin,revision:"other"}},
      {locator:{research_origin:{...origin,version:0}}},{locator:{research_origin:{...origin,conclusion_id:""}}},
      {locator:{research_origin:{...origin,content_sha256:"uncertain"}}}])
    expect(resourceLanding({...row,...change} as ResourceItem)).toBeUndefined();
});

it("P23 复习卡同时保留测评和知识版本，未绑定测评的卡可独立打开",()=>{
  const assessment={kind:"assessment",id:"test1",revision:digest};
  const knowledge={kind:"knowledge",id:"knowledge1",revision:"knowledge1"};
  const card=item({page:"06",category:"card",pin:{kind:"card",id:"item1",revision:digest},relations:[assessment,knowledge]});
  expect(resourceLanding(card)).toEqual({kind:"review",page:"06",itemKey:"item1",assessment:"test1",knowledge:"knowledge1"});
  expect(resourceLanding({...card,relations:[assessment]})).toEqual({kind:"section",page:"06"});
  expect(resourceLanding({...card,relations:[assessment,{...knowledge,revision:"other"}]})).toEqual({kind:"section",page:"06"});
  expect(resourceLanding({...card,relations:[knowledge]})).toEqual({kind:"review",page:"06",itemKey:"item1"});
});

it.each(["plan","question"])("allows only a fixed learning document for %s",category=>{
  const row=item({page:"06",library:"learning",category,status:"saved",permissions:{read:true,organize:false}});
  expect(resourceLanding(row)).toMatchObject({page:"06",kind:"document",category,row:{document_id:"doc1",version:7,content_sha256:digest}});
  for(const other of [{page:"03"},{page:"07"},{library:"ai"},{version:null},{permissions:{read:false}},{status:"candidate"}])
    expect(resourceLanding({...row,...other} as ResourceItem)).toBeUndefined();
});
it.each([
  ["05","research","experiment","experiment","recorded",7,"7:"+digest],
  ["05","research","experiment","experiment","saved",null,"definition:"+digest],
  ["06","learning","activity","activity","current",null,digest],
  ["13","ai","authorization","document","revoked",7,"7:"+digest],
] as const)("opens only a scoped %s summary for %s %s %s %s", (page,library,category,kind,status,version,revision)=>{
  const row=item({page,library,category,version,status,pin:{kind,id:"fixed1",revision},permissions:{read:true,organize:false}});
  expect(resourceLanding(row)).toEqual({kind:"record-summary",page,category,pin:row.pin});
  for(const other of [{current:false},{library:"materials"},{page:"03"},{permissions:{read:false}},{version:3},{pin:{...row.pin,revision:"broken"}}])
    expect(resourceLanding({...row,...other} as ResourceItem)).toBeUndefined();
});
