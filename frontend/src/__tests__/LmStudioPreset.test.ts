import { describe, expect, it } from "vitest";
import { addLmStudioPreset, addLmStudioQuickConnection } from "../runtime/lmStudioPreset";
import type { ModelConfiguration } from "../api/generated/model-configuration-contract";

const empty: ModelConfiguration = {schema:"archeaxis.model-configuration/v1", revision:0, workspace_id:"a".repeat(32), restore_epoch:"initial", profiles:{}, bindings:[]};
const selected = {fast:"my-local-service",deep:"other-identifier"};
const inventory = [selected.deep, "unrelated", selected.fast];
describe("Local model choices", () => {
  it("never selects a model from list order or a familiar name", () => {
    expect(() => addLmStudioQuickConnection(empty, ["qwen3.5-4b", ...inventory], {fast:"",deep:""})).toThrow(/选择模型/);
    const one=addLmStudioQuickConnection(empty,inventory,{fast:selected.deep,deep:selected.deep});
    expect(Object.values(one.profiles).map(p=>p.model)).toEqual([selected.deep]);
  });
  it("fills eight product lanes without touching workspace identity, revision or input", () => {
    const result = addLmStudioPreset(empty, inventory, selected);
    expect(result).toMatchObject({revision:0,workspace_id:empty.workspace_id,restore_epoch:"initial"});
    expect(result.bindings).toHaveLength(8);
    for (const binding of result.bindings) {
      expect(result.profiles[binding.profile_id].model).toBe(selected[binding.lane]);
      expect(result.profiles[binding.profile_id].max_tokens).toBe(4096);
    }
    expect(empty.profiles).toEqual({}); expect(empty.bindings).toEqual([]);
    expect(addLmStudioPreset(result, [], selected)).toEqual(result);
  });
  it("preserves custom destinations and embedding identity, allocating around ID collisions", () => {
    const custom = {endpoint:"http://127.0.0.1:4321/v1",protocol:"openai" as const,model:"custom",credential_ref:null,max_tokens:512,timeout_s:30};
    const initial: ModelConfiguration = {...empty,revision:5,profiles:{"lmstudio-deep":custom,index:custom},bindings:[{purpose:"answer",lane:"deep",profile_id:"lmstudio-deep"},{purpose:"embedding",lane:"fast",profile_id:"index"}]};
    const result = addLmStudioPreset(initial, inventory, selected);
    expect(result.profiles["lmstudio-deep"]).toBe(custom);
    expect(result.profiles["lmstudio-deep-2"].model).toBe(selected.deep);
    expect(result.profiles["lmstudio-deep"].max_tokens).toBe(512);
    expect(result.profiles["lmstudio-deep-2"].max_tokens).toBe(4096);
    expect(result.bindings).toEqual(expect.arrayContaining(initial.bindings));
    expect(result.bindings.filter(binding => binding.purpose === "answer" && binding.lane === "deep")).toEqual([initial.bindings[0]]);
    expect(result.bindings.some(binding => binding.purpose === "document_check")).toBe(false);
  });
  it("refuses a missing user selection without partial writes", () => {
    expect(() => addLmStudioPreset(empty, [selected.fast, "elsewhere"], selected)).toThrow(/先加载/);
    expect(empty.profiles).toEqual({}); expect(empty.bindings).toEqual([]);
  });
  it("rejects excess profiles even when all product lanes were already bound", () => {
    const full = addLmStudioPreset(empty, inventory, selected);
    const template = full.profiles["lmstudio-fast"];
    const profiles = Object.fromEntries(Array.from({length:33}, (_,index) => [`profile-${index}`,template]));
    expect(() => addLmStudioPreset({...full,profiles}, inventory, selected)).toThrow(/32/);
  });
});
