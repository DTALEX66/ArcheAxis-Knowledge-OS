import {describe,expect,it,vi} from "vitest";
import {DocumentBusinessSessions, documentWriteFailure} from "../workspace/documentSessions";
it("keeps lease refusals actionable without exposing raw errors from a writer", async () => {
 const sessions = new DocumentBusinessSessions("workspace", "epoch");
 sessions.acquire("doc", "editor");
 const write = vi.fn().mockRejectedValue(new Error("处理失败 D:/private/sample-note.md"));
 await expect(sessions.write("doc", "reader", write).catch(documentWriteFailure)).resolves.toContain("只读");
 expect(write).not.toHaveBeenCalled();
 await expect(sessions.write("doc", "editor", write).catch(documentWriteFailure)).resolves.toBe(
   "未能确认写入结果，请保留当前内容并重新核对文档版本。"
 );
 expect(documentWriteFailure({status:409, message:"private"})).toContain("冲突");
 expect(documentWriteFailure("原始错误")).not.toContain("原始错误");
});

describe("stable document business sessions and actual write leases",()=>{
 it("reuses one object session across views and admits independent objects",async()=>{const sessions=new DocumentBusinessSessions("workspace","initial");const a=sessions.session("doc-a");expect(sessions.session("doc-a")).toBe(a);expect(sessions.session("doc-b").key).not.toBe(a.key);expect(sessions.acquire("doc-a","reader-a")).toBe(true);expect(sessions.acquire("doc-a","reader-b")).toBe(false);expect(sessions.acquire("doc-b","reader-b")).toBe(true);const action=vi.fn().mockResolvedValue("saved");await expect(sessions.write("doc-a","reader-b",action)).rejects.toThrow("只读");expect(action).not.toHaveBeenCalled();await expect(sessions.write("doc-a","reader-a",action)).resolves.toBe("saved");});
 it("keeps an in-flight write lease until completion even if the owner selects another object",async()=>{const sessions=new DocumentBusinessSessions("workspace","initial");sessions.acquire("doc-a","reader-a");let release!:(value:string)=>void;const pending=sessions.write("doc-a","reader-a",()=>new Promise<string>(done=>{release=done;}));sessions.release("doc-a","reader-a");expect(sessions.acquire("doc-a","reader-b")).toBe(false);await expect(sessions.write("doc-a","reader-a",async()=>"duplicate")).rejects.toThrow("保存进行中");release("known receipt");await pending;expect(sessions.acquire("doc-a","reader-b")).toBe(true);expect(sessions.session("doc-a").key).toBe("workspace:initial:document:doc-a");});
 it("failure releases the in-flight slot without granting ownership to another live view",async()=>{const sessions=new DocumentBusinessSessions("workspace","initial");sessions.acquire("doc-a","reader-a");await expect(sessions.write("doc-a","reader-a",async()=>{throw new Error("ACK lost");})).rejects.toThrow("ACK lost");expect(sessions.session("doc-a").inFlight).toBe(false);expect(sessions.acquire("doc-a","reader-b")).toBe(false);});
});
