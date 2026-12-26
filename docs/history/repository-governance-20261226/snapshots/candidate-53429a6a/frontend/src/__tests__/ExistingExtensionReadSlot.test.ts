import {describe,it,expect,vi} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {createElement} from "react";
import {RESOURCE_CATALOG} from "../api/generated/resource-catalog";
import {CAPABILITY_ENABLED_BASIS,readResourceHandshake,readCapabilityDecision,readCapabilityPermission,hasConfirmedCapabilitySetting,capabilitySettingKnownFlag} from "../api/capabilitySettings";
import {projectResourceReadSlot,projectReceiptReadSlot,verifiedReceiptIdentity,workspaceSettingObservation,type ReceiptIdentity} from "../presentation/existingExtensionReadSlot";
import {ExistingResourceReadSlot,ExistingReceiptReadSlot,WORKSPACE_SETTING_LABEL} from "../components/ExistingExtensionReadSlot";

import { coreCommand } from "../api/core";
import { readTemplateState, changeTemplate, type TemplateState } from "../templates/templateLifecycle";
vi.mock("../api/core",()=>({coreCommand:vi.fn()}));

const speech=RESOURCE_CATALOG.entries.find(entry=>entry.stable_key==="fasterwhisper")!;
const course=RESOURCE_CATALOG.entries.find(entry=>entry.stable_key==="openmaic")!;
const canvas=RESOURCE_CATALOG.entries.find(entry=>entry.stable_key==="jsoncanvas")!;
const row={capability:"media.transcribe",enabled:true,enabled_basis:CAPABILITY_ENABLED_BASIS,health:"healthy"};
const observations=(...rows:unknown[])=>({state:"read" as const,rows:readResourceHandshake({capabilities:rows})});
const receipt:ReceiptIdentity={task_id:"synthetic-task",conditions:'{"answer":"合成，不是真实数据"}',knowledge_version:"fixed@v1",
  method_version:"method@1",tool_version:"tool@1",model_version:"model@1",scope:"runtime.answer",
  outcome:"succeeded",failure:null,retest_of:null};

describe("P15 actual source catalog + observed read contract",()=>{
  it("only exact declared route identifies current row",()=>{
    expect(speech.declared_runtime_route).toBe("media.transcribe");
    expect(projectResourceReadSlot(speech,observations(row))).toMatchObject({state:"observed",setting:"confirmed-enabled",health:"healthy"});
    expect(projectResourceReadSlot(canvas,observations(row))).toMatchObject({state:"not-observed",setting:"unknown"});
  });
  it("openmaic declaration does not mean execution or install",()=>{
    expect(course.declared_runtime_route).toBeNull();
    expect(projectResourceReadSlot(course,observations({...row,capability:"openmaic"})).state).toBe("unregistered");
  });
  it("read pending, not read and failed are distinct",()=>{
    for(const [state,expected] of [["not_read","not-read"],["reading","reading"],["failed","read-failed"]] as const)
      expect(projectResourceReadSlot(speech,{state})).toMatchObject({state:expected,setting:"unknown",health:undefined});
  });
  it("empty host list is not connected",()=>expect(projectResourceReadSlot(speech,observations()).state).toBe("not-observed"));
  it("duplicate routes rejected by actual parser and consumer",()=>{
    expect(()=>observations(row,row)).toThrow();
    expect(projectResourceReadSlot(speech,{state:"read",rows:[row,row]}).state).toBe("ambiguous");
  });
  it("malformed boolean or health is rejected by actual parser",()=>{
    expect(()=>observations({...row,enabled:"true"})).toThrow();
    expect(()=>observations({...row,health:1})).toThrow();
  });
  it("true without exact permission basis is unknown",()=>{
    expect(workspaceSettingObservation({...row,enabled_basis:"different"})).toBe("unknown");
    expect(workspaceSettingObservation({capability:row.capability,enabled:true})).toBe("unknown");
  });
  it("false without basis remains unknown, unavailable to execute or change",()=>expect(workspaceSettingObservation({capability:row.capability,enabled:false})).toBe("unknown"));
  it("confirmed workspace disabled is distinct from grant",()=>expect(workspaceSettingObservation({...row,enabled:false})).toBe("confirmed-disabled"));
  it("SSR makes unknown permission explicit and no fabricated action",()=>{
    const slot=projectResourceReadSlot(speech,observations({capability:row.capability,enabled:true}));
    const markup=renderToStaticMarkup(createElement(ExistingResourceReadSlot,{slot,healthLabel:()=>"尚未确认"}));
    expect(markup).toContain(WORKSPACE_SETTING_LABEL.unknown);
    expect(markup).toContain("实际结果质量均尚未核实");
    expect(markup).toContain("查看诊断：资源连接详细信息");
    expect(markup).not.toContain("media.transcribe");
    expect(markup).not.toContain("工作区开关已确认启用");
  });
});
describe("P22 immutable existing historical identity",()=>{
  it("verified exact receipt preserves version, never current authorization",()=>{
    expect(projectReceiptReadSlot(receipt,{...receipt})).toMatchObject({state:"historical",currentAuthorization:"not-read",versions:{knowledge_version:"fixed@v1",method_version:"method@1"}});
  });
  for(const key of Object.keys(receipt) as (keyof ReceiptIdentity)[])
    it("rejects mismatched "+key,()=>expect(projectReceiptReadSlot(receipt,{...receipt,[key]:key==="outcome"?"failed":"changed"}).state).toBe("unconfirmed"));
  it("rejects missing or malformed identity",()=>{
    expect(verifiedReceiptIdentity({...receipt,knowledge_version:undefined})).toBe(false);
    expect(verifiedReceiptIdentity({...receipt,conditions:[]})).toBe(false);
    expect(verifiedReceiptIdentity({...receipt,outcome:"unknown"})).toBe(false);
    expect(verifiedReceiptIdentity([])).toBe(false);
  });
  it("historical failure stays failure; version missing stays null",()=>{
    const failed={...receipt,outcome:"failed" as const,knowledge_version:null};
    expect(projectReceiptReadSlot(failed,failed)).toMatchObject({state:"historical",currentAuthorization:"not-read",outcome:"failed",versions:{knowledge_version:null}});
  });
  it("historical UI has no grant or raw conditions",()=>{
    const markup=renderToStaticMarkup(createElement(ExistingReceiptReadSlot,{slot:projectReceiptReadSlot(receipt,receipt)}));
    expect(markup).toContain("fixed@v1");
    expect(markup).toContain("未读取；不得从历史记录推断");
    expect(markup).not.toContain(receipt.conditions);
    expect(markup).not.toContain("<button");
  });
  it("unconfirmed receipt displays no historical version",()=>{
    const markup=renderToStaticMarkup(createElement(ExistingReceiptReadSlot,{slot:projectReceiptReadSlot(receipt,{})}));
    expect(markup).toContain("任务记录尚未确认");
    expect(markup).not.toContain("fixed@v1");
  });
});

describe("DSH future explicit unknown compatibility (synthetic only)",()=>{
  for(const enabled of [true,false]) {
    const unknownRow={...row,enabled,enabled_known:false};
    it("explicit unknown overrides "+enabled+" even with legacy basis",()=>{
      const result=observations(unknownRow).rows[0];
      expect(result.enabled_known).toBe(false);
      expect(hasConfirmedCapabilitySetting(result)).toBe(false);
      expect(workspaceSettingObservation(result)).toBe("unknown");
      expect(projectResourceReadSlot(speech,observations(unknownRow)).setting).toBe("unknown");
      expect(()=>readCapabilityPermission({capabilities:[unknownRow]},row.capability)).toThrow();
      expect(()=>readCapabilityDecision({capability:unknownRow},row.capability,enabled)).toThrow();
      const markup=renderToStaticMarkup(createElement(ExistingResourceReadSlot,{slot:projectResourceReadSlot(speech,observations(unknownRow)),healthLabel:()=>"正常"}));
      expect(markup).toContain("工作区开关状态未知");
      expect(markup).not.toContain("工作区开关已确认");
      expect(markup).toContain("查看诊断：资源连接详细信息");
      expect((markup.match(/<button/g)||[]).length).toBe(1);
      expect(markup).not.toContain("media.transcribe");
    });
  }
  it("missing or true flag preserves exact legacy basis confirmation",()=>{
    for(const setting of [row,{...row,enabled_known:true}]){
      expect(hasConfirmedCapabilitySetting(setting)).toBe(true);
      expect(readCapabilityPermission({capabilities:[setting]},row.capability)).toBe(true);
      expect(readCapabilityDecision({capability:setting},row.capability,true)).toEqual(setting);
    }
  });
  it("DSH unreadable settings false/known false/UNKNOWN is explicit unknown",()=>{
    const denied={capability:row.capability,enabled:false,enabled_known:false,enabled_basis:"UNKNOWN: the capability record could not be read, so whether this capability is enabled is unknown; execution is refused until the record is readable"};
    expect(projectResourceReadSlot(speech,observations(denied)).setting).toBe("unknown");
    expect(()=>readCapabilityPermission({capabilities:[denied]},row.capability)).toThrow();
    expect(()=>readCapabilityDecision({capability:denied},row.capability,false)).toThrow();
  });
  it("known flag never substitutes missing or different authority basis",()=>{
    const wrong={capability:row.capability,enabled:false,enabled_known:true,enabled_basis:"other"};
    expect(hasConfirmedCapabilitySetting(wrong)).toBe(false);
    expect(workspaceSettingObservation(wrong)).toBe("unknown");
    expect(()=>readCapabilityDecision({capability:wrong},row.capability,false)).toThrow();
  });
  it("invalid confidence is rejected, not silently treated as true",()=>{
    for(const enabled_known of ["false",0,null]){
      expect(()=>observations({...row,enabled_known})).toThrow();
      expect(capabilitySettingKnownFlag(enabled_known)).toBe(false);
    }
  });
  it("503/error object is not a capability readback",()=>{
    const failed={status:503,body:{schema:"archeaxis.capability-refusal/v1",code:"AAK-CAP-002",message:"capability media.transcribe cannot run: the workspace capability settings could not be read, so its permission state is unknown; execution is refused until the record is readable",capability:"media.transcribe",capability_state:"UNKNOWN",retryable:true}};
    expect(()=>readResourceHandshake(failed)).toThrow();
    expect(()=>readCapabilityDecision(failed,row.capability,false)).toThrow();
    expect(()=>readCapabilityDecision(failed.body,row.capability,false)).toThrow();
    expect(projectResourceReadSlot(speech,{state:"failed"})).toMatchObject({state:"read-failed",setting:"unknown"});
  });
});

describe("existing T3 dedicated state does not accept a future explicit unknown flag",()=>{
  const definition={version:1,sha256:"a".repeat(64),snapshot:{template_id:"T3" as const,version:1,name:"synthetic",kind:"first-party-data-only" as const,fields:{},paragraphs:[]}};
  const state:TemplateState={capability:"template.T3",enabled:true,installed:true,state_epoch:2,definition,available_definitions:[definition]};
  it("old valid epoch and definition remain allowed",()=>{
    expect(readTemplateState(state)).toBe(state);
    expect(readTemplateState({...state,enabled_known:true}).enabled).toBe(true);
  });
  it("explicit unknown template neither displays confirmed state nor sends change",async()=>{
    const unknown={...state,enabled:false,enabled_known:false};
    expect(()=>readTemplateState(unknown)).toThrow();
    vi.mocked(coreCommand).mockReset();
    await expect(changeTemplate(unknown,"enable")).rejects.toThrow();
    expect(coreCommand).not.toHaveBeenCalled();
  });
  it("new unknown template readback never confirms a sent change",async()=>{
    vi.mocked(coreCommand).mockReset();
    vi.mocked(coreCommand).mockResolvedValue({capability:{...state,enabled:false,enabled_known:false,state_epoch:3}});
    await expect(changeTemplate(state,"disable")).rejects.toThrow();
    expect(coreCommand).toHaveBeenCalledTimes(1);
  });
});
