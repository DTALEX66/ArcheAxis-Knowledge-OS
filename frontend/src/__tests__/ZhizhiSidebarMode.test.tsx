import {useEffect,useState} from "react";
import {afterEach,describe,expect,it,vi} from "vitest";
import {fireEvent,render,screen,within,cleanup} from "@testing-library/react";
import {ZhizhiSidebarMode} from "../components/ZhizhiSidebarMode";

afterEach(()=>{cleanup();vi.restoreAllMocks();});

describe("知知 sidebar product help boundary",()=>{
  it("defaults to read-only guidance and keeps the existing companion mounted with its own draft",()=>{
    let mounts=0,unmounts=0;
    function Existing({hidden}:{hidden:boolean}){
      const [draft,setDraft]=useState("已保留的原会话草稿");
      useEffect(()=>{mounts++;return()=>{unmounts++;};},[]);
      return <section hidden={hidden} aria-label="原会话"><label>原伴学草稿<textarea value={draft} onChange={event=>setDraft(event.target.value)}/></label></section>;
    }
    render(<ZhizhiSidebarMode page="19">{hidden=><Existing hidden={hidden}/>}</ZhizhiSidebarMode>);
    const help=screen.getByRole("region",{name:"知知产品帮助"});
    fireEvent.change(within(help).getByLabelText("想了解什么？"),{target:{value:"模型怎么配置 LM Studio？"}});
    fireEvent.click(within(help).getByRole("button",{name:"查看产品帮助"}));
    expect(within(help).getByRole("status")).toHaveTextContent("设置 › 模型与连接");
    expect(within(help).getByRole("status")).toHaveTextContent("不自动配置");
    expect(within(help).queryByRole("button",{name:/前往|定位/})).toBeNull();
    expect(mounts).toBe(1);
    fireEvent.click(screen.getByRole("button",{name:"原伴学会话"}));
    expect(screen.getByLabelText("原伴学草稿")).toHaveValue("已保留的原会话草稿");
    fireEvent.change(screen.getByLabelText("原伴学草稿"),{target:{value:"保留的新草稿"}});
    fireEvent.click(screen.getByRole("button",{name:"产品帮助"}));
    fireEvent.click(screen.getByRole("button",{name:"原伴学会话"}));
    expect(screen.getByLabelText("原伴学草稿")).toHaveValue("保留的新草稿");
    expect(mounts).toBe(1);expect(unmounts).toBe(0);
  });
  it("does not send general questions, echo credentials, or offer false navigation",()=>{
    const fetchSpy=vi.spyOn(globalThis,"fetch");
    render(<ZhizhiSidebarMode page="03">{hidden=><section hidden={hidden}>原会话</section>}</ZhizhiSidebarMode>);
    const input=screen.getByLabelText("想了解什么？");
    fireEvent.change(input,{target:{value:"太阳为什么发光？"}});
    fireEvent.click(screen.getByRole("button",{name:"查看产品帮助"}));
    expect(screen.getByRole("status")).toHaveTextContent("不属于 AAOS 产品帮助范围");
    expect(screen.getByRole("status")).toHaveTextContent("独立知知通用模型绑定在当前产品尚未接入");
    fireEvent.change(input,{target:{value:"我的 Key 是 SYNTHETIC_KEY_123，帮我保存测试发出去"}});
    fireEvent.click(screen.getByRole("button",{name:"查看产品帮助"}));
    expect(input).toHaveValue("");
    expect(screen.getByRole("status")).toHaveTextContent("不会回显、保存、测试、发送或记录凭证");
    expect(screen.queryByText("SYNTHETIC_KEY_123")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it("clears page-specific help when the existing page changes",()=>{
    const child=(hidden:boolean)=><section hidden={hidden}>原会话</section>;
    const {rerender}=render(<ZhizhiSidebarMode page="03">{child}</ZhizhiSidebarMode>);
    fireEvent.change(screen.getByLabelText("想了解什么？"),{target:{value:"当前页怎么用？"}});
    fireEvent.click(screen.getByRole("button",{name:"查看产品帮助"}));
    expect(screen.getByRole("status")).toHaveTextContent("写笔记、保存与找回");
    rerender(<ZhizhiSidebarMode page="19">{child}</ZhizhiSidebarMode>);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
