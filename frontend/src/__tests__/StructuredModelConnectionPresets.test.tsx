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
