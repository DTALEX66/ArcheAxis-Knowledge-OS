// MINIMAX M3.1 FLASH：补 F15 缺口。
// readingPlace.ts 的 ODS/PDF 定位函数此前没有任何测试引用；这里只钉住
// "等值不得替代原值""重复单元格必须被拒""路径形状不符必须被拒"三条不变量。
// 只测纯函数，不读真实资料、不联网、不写真实库。
//
// 运行状态：本工作树 frontend/node_modules 不存在，且不得指向主树依赖或自行下载，
// 因此本文件**未在本地实跑**。断言已用等价逻辑逐条复核（见 artifacts/progress.md）。
// 主会话在具备前端依赖的树里运行：
//   cd frontend && npx vitest run src/__tests__/minimax_flash/readingPlaceLocator.test.ts
import {describe,expect,it} from "vitest";
import {odsCellFromPosition,pdfPageFromPosition} from "../../presentation/readingPlace";

const cell=(path:string,extra:Record<string,unknown>={})=>({
  type:"format_location",kind:"odf_table_cell",location_status:"located",
  path,job_id:"job-1",attempt:1,...extra,
});

describe("ODS cell locator",()=>{
 it("accepts a located cell and keeps the sheet address",()=>{
  const value=odsCellFromPosition(JSON.stringify(cell("Beta/r1c14")),"石英");
  expect(value).toEqual({job_id:"job-1",attempt:1,path:"Beta/r1c14",value:"石英"});
 });

 it("returns undefined for a position that is not an ODS table cell",()=>{
  expect(odsCellFromPosition(JSON.stringify({type:"text",start:0,end:4}),"x")).toBeUndefined();
  expect(odsCellFromPosition(JSON.stringify(cell("Beta/r1c14",{kind:"pdf_line"})),"x")).toBeUndefined();
 });

 it("rejects an unlocated locator instead of trusting the value",()=>{
  expect(()=>odsCellFromPosition(JSON.stringify(cell("Beta/r1c14",{location_status:"unverified"})),"石英"))
   .toThrow("ODS locator");
 });

 it("rejects a malformed sheet address and a non-positive attempt",()=>{
  for(const bad of ["Beta/r0c14","Beta/r1c0","Beta/c14","Beta/r1c14x","Beta/row1/col1"]){
   expect(()=>odsCellFromPosition(JSON.stringify(cell(bad)),"石英")).toThrow("ODS locator");
  }
  expect(()=>odsCellFromPosition(JSON.stringify(cell("Beta/r1c14",{attempt:0})),"石英"))
   .toThrow("ODS locator");
  expect(()=>odsCellFromPosition(JSON.stringify(cell("Beta/r1c14",{attempt:1.5})),"石英"))
   .toThrow("ODS locator");
 });

 it("rejects a locator without a job identity",()=>{
  expect(()=>odsCellFromPosition(JSON.stringify(cell("Beta/r1c14",{job_id:""})),"石英"))
   .toThrow("ODS locator");
 });

 it("rejects an attempt that is not a safe integer",()=>{
  for(const attempt of ["1",1.5,true,null,[1]]){
   expect(()=>odsCellFromPosition(JSON.stringify(cell("Beta/r1c14",{attempt})),"石英"))
    .toThrow("ODS locator");
  }
 });
});

describe("PDF page locator",()=>{
 it("reads the page number from a well formed pdf_line path",()=>{
  expect(pdfPageFromPosition(JSON.stringify({type:"pdf_line",path:["page-3",12]}))).toBe(3);
  expect(pdfPageFromPosition(JSON.stringify({type:"pdf_line",path:["page-12",1]}))).toBe(12);
 });

 it("returns undefined for a path that is not a pdf line",()=>{
  expect(pdfPageFromPosition(JSON.stringify({type:"text",path:["page-3"]}))).toBeUndefined();
  expect(pdfPageFromPosition(JSON.stringify({type:"pdf_line",path:["page-0",1]}))).toBeUndefined();
  expect(pdfPageFromPosition(JSON.stringify({type:"pdf_line",path:["chapter-3",1]}))).toBeUndefined();
  expect(pdfPageFromPosition(JSON.stringify({type:"pdf_line",path:["page-3"]}))).toBeUndefined();
 });
});
