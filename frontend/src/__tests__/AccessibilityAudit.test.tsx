import { expect, it } from "vitest";
import { render } from "@testing-library/react";
import { auditAriaLabels, auditColorContrast } from "../test/accessibility";

it("does not mistake a text input value for its accessible name",()=>{
 const {container}=render(<input defaultValue="private draft"/>);expect(auditAriaLabels(container)).toHaveLength(1);
});
it("recognizes a real wrapping label but rejects a broken labelledby reference",()=>{
 const {container,rerender}=render(<label>模型名称<input/></label>);expect(auditAriaLabels(container)).toHaveLength(0);
 rerender(<input aria-labelledby="missing"/>);expect(auditAriaLabels(container)).toHaveLength(1);
});
it("requires normal text contrast for 18px text and uses 24px for large text",()=>{
 const {container,rerender}=render(<p style={{color:"rgb(119, 119, 119)",backgroundColor:"rgb(255, 255, 255)",fontSize:18}}>readable text</p>);
 expect(auditColorContrast(container).filter(i=>i.severity==="error")).toHaveLength(1);
 rerender(<p style={{color:"rgb(119, 119, 119)",backgroundColor:"rgb(255, 255, 255)",fontSize:24}}>large text</p>);expect(auditColorContrast(container).filter(i=>i.severity==="error")).toHaveLength(0);
});
it("evaluates translucent text against its actual solid background",()=>{
 const {container}=render(<p style={{color:"rgba(0, 0, 0, 0.1)",backgroundColor:"rgb(255, 255, 255)"}}>translucent</p>);
 expect(auditColorContrast(container)).toEqual([expect.objectContaining({severity:"error",issue:expect.stringContaining("1.25:1")})]);
});
it("resolves transparent ancestors and inherited group opacity without reversing the layers",()=>{
 const surface=(opacity:number)=><section style={{background:"white"}}>
   <div style={{opacity,background:"rgba(0,0,0,.05)"}}><h3 style={{fontSize:16,color:"black"}}>标题</h3></div>
 </section>;
 const {container,rerender}=render(surface(1));
 expect(auditColorContrast(container)).toEqual([]);
 rerender(surface(.25));
 expect(auditColorContrast(container)).toEqual([expect.objectContaining({severity:"error",issue:expect.stringContaining("Insufficient")})]);
});
it("blocks unknown backgrounds and never treats a gradient as its plain fallback color",()=>{
 const {container,rerender}=render(<small style={{color:"white"}}>no known background</small>);
 expect(auditColorContrast(container)).toEqual([expect.objectContaining({severity:"error",issue:expect.stringContaining("not evaluated")})]);
 rerender(<div style={{backgroundColor:"white",backgroundImage:"linear-gradient(white, black)"}}>
   <span style={{color:"black"}}>gradient</span>
 </div>);
 expect(auditColorContrast(container)).toEqual([expect.objectContaining({severity:"error",issue:expect.stringContaining("not evaluated")})]);
});
it("counts visible text once and does not qualify a hidden sample",()=>{
 const {container}=render(<section style={{background:"white"}}>
   <p style={{color:"black"}}><span style={{color:"white"}}>low</span></p>
   <p hidden style={{color:"white"}}>hidden</p>
   <details><summary style={{color:"black"}}>open</summary><p style={{color:"white"}}>not shown</p></details>
 </section>);
 expect(auditColorContrast(container)).toEqual([expect.objectContaining({element:"span",severity:"error"})]);
});
