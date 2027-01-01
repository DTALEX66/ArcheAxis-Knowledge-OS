import {it,expect,vi} from "vitest";
import {fireEvent,render,screen} from "@testing-library/react";
import {StructuredModelConnection} from "../components/StructuredModelConnection";
it("makes all 41 presets discoverable but does not enable unsupported protocols or keep old credentials",()=>{
 const add=vi.fn();render(<StructuredModelConnection profiles={{}} providers={{}} disabled={false} onAdd={add} onCancel={vi.fn()}/>);
 const select=screen.getByLabelText("供应商预设") as HTMLSelectElement;
 expect(select.querySelectorAll("option")).toHaveLength(42);
 fireEvent.change(select,{target:{value:"gemini"}});
 expect(screen.getByLabelText("服务端点")).toHaveValue("https://generativelanguage.googleapis.com");
 expect(screen.getByLabelText("服务协议")).toHaveValue("gemini");
 fireEvent.change(screen.getByLabelText("安全凭证引用"),{target:{value:"aak_cred_"+"a".repeat(32)}});
 fireEvent.change(select,{target:{value:"anthropic"}});
 expect(screen.getByLabelText("安全凭证引用")).toHaveValue("");
 expect(screen.getByLabelText("服务协议")).toHaveValue("anthropic");
 fireEvent.change(select,{target:{value:"azure-openai"}});
 expect(screen.getByText(/尚未接入此服务的正式协议/)).toBeInTheDocument();
 expect(screen.getByText("加入配置草稿")).toBeDisabled();expect(add).not.toHaveBeenCalled();
});

it("separates five connection methods and never accepts credentials or runnable configurations for reserved account, subscription or CLI modes",()=>{
 const add=vi.fn();render(<StructuredModelConnection profiles={{}} providers={{}} disabled={false} onAdd={add} onCancel={vi.fn()}/>);
 const method=screen.getByLabelText("接入方式");
 expect((method as HTMLSelectElement).options).toHaveLength(5);
 for(const value of ["account","subscription","official_cli"]){
  fireEvent.change(method,{target:{value}});
  expect(screen.getByText("尚未接入执行器。")).toBeInTheDocument();
  const account=screen.queryByRole("region",{name:"ChatGPT 官方连接"});
  if(value==="account"){
    expect(account).toBeVisible();
    expect(account).toHaveTextContent("未启用业务推理");
    expect(screen.getByRole("link",{name:"ChatGPT 开源应用登录与授权"})).toHaveAttribute("href","https://developers.openai.com/siwc/token-sharing-open-source/sign-in");
  }else expect(account).toBeNull();
  expect(screen.queryByLabelText("写入新密钥")).not.toBeInTheDocument();
  expect(screen.queryByText("加入配置草稿")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("服务模型 ID")).not.toBeInTheDocument();
  expect(screen.getByRole("region",{name:"新增供应商与模型"}).querySelectorAll("a[href^='https://']").length).toBeGreaterThan(0);
 }
 fireEvent.change(method,{target:{value:"local_service"}});
 expect(screen.getByLabelText("服务位置")).toHaveValue("local");
 expect(screen.queryByLabelText("写入新密钥")).not.toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("供应商预设"),{target:{value:"gemini"}});
 expect(method).toHaveValue("api");
 expect(screen.getByLabelText("服务位置")).toHaveValue("cloud");
 expect(screen.getByLabelText("安全凭证引用")).toHaveValue("");
 fireEvent.change(screen.getByLabelText("安全凭证引用"),{target:{value:"aak_cred_"+"a".repeat(32)}});
 fireEvent.change(method,{target:{value:"account"}});
 fireEvent.change(method,{target:{value:"api"}});
 expect(screen.getByLabelText("安全凭证引用")).toHaveValue("");
 expect(add).not.toHaveBeenCalled();
});

it("allows explicit supported API and local profiles through the same draft path, but never from reserved methods",()=>{
 const add=vi.fn();render(<StructuredModelConnection profiles={{}} providers={{}} disabled={false} onAdd={add} onCancel={vi.fn()}/>);
 fireEvent.change(screen.getByLabelText("供应商预设"),{target:{value:"gemini"}});
 for(const [label,value] of [["安全凭证引用","aak_cred_"+"a".repeat(32)],["模型配置标识","model"],["模型显示名称","model"],["服务模型 ID","model-id"]]){
  fireEvent.change(screen.getByLabelText(label),{target:{value}});
 }
 fireEvent.click(screen.getByText("加入配置草稿"));
 expect(add).toHaveBeenCalledOnce();
 expect(add.mock.calls[0][3]).toMatchObject({destination:"cloud",protocol:"gemini",credential_ref:"aak_cred_"+"a".repeat(32),auth:"x-goog-api-key"});
 fireEvent.change(screen.getByLabelText("接入方式"),{target:{value:"local_service"}});
 for(const [label,value] of [["供应商标识","local"],["供应商名称","Local service"],["服务端点","http://127.0.0.1:1234/v1"]]){
  fireEvent.change(screen.getByLabelText(label),{target:{value}});
 }
 fireEvent.click(screen.getByText("加入配置草稿"));
 expect(add).toHaveBeenCalledTimes(2);
 expect(add.mock.calls[1][3]).toMatchObject({destination:"local",protocol:"openai",credential_ref:null,auth:"none"});
});
