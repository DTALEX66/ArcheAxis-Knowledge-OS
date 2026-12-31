import { describe, expect, it } from "vitest";
import { directoryFixture, ORIGINAL_TEST_SCOPE } from "../test/originalDirectoryFixture";
import { originalDirectoryPin, originalDirectoryQuery, verifyOriginalDirectoryPage } from "../presentation/originalDirectory";
const hash="a".repeat(64);
const rows=Array.from({length:1001},(_,i)=>({source_id:"src-"+i,sha256:hash,original_name:i===1000?"早期网页.html":`原件-${i}.pdf`}));
const query=(q="",cursor:null|string=null)=>({body:{...ORIGINAL_TEST_SCOPE,...originalDirectoryQuery(q,cursor)}});
describe("original source pin and complete cursor windows (synthetic backend)",()=>{
  it("reads a 1001-item window including older resources, with all five source categories independent of file type",()=>{
    const first=verifyOriginalDirectoryPage(directoryFixture(rows,query()),0);
    expect(first.items).toHaveLength(24);expect(first.total).toBe(1001);
    const second=verifyOriginalDirectoryPage(directoryFixture(rows,query("",first.next_cursor)),1);
    expect(second.items[0].pin.id).toBe("src-24");
    const old=verifyOriginalDirectoryPage(directoryFixture(rows,query("早期网页")),0);
    expect(old.total).toBe(1);expect(old.items[0].category).toBe("web");
    expect(originalDirectoryPin(old.items[0])).toEqual({source_id:"src-1000",source_revision:hash,sha256:hash});
    const mixed=directoryFixture(["a.pdf","b.html","c.png","d.mp3","e.mp4"].map((original_name,i)=>({source_id:"kind-"+i,sha256:hash,original_name})),query());
    expect(verifyOriginalDirectoryPage(mixed,0).items.map(item=>item.category)).toEqual(["original","web","image","audio","video"]);
  });
  it("refuses duplicate, derived, inaccessible, unmatched pin and invalid terminal windows",()=>{
    const page=directoryFixture(rows,query());
    const row=page.items[0];
    for(const invalid of [
      {...page,items:[row,...page.items.slice(0,-1)]},
      {...page,items:[{...row,pin:{...row.pin,kind:"document"}},...page.items.slice(1)]},
      {...page,items:[{...row,permissions:{read:false,organize:false}},...page.items.slice(1)]},
      {...page,items:[{...row,source_revision:"b".repeat(64)},...page.items.slice(1)]},
      {...page,next_cursor:null},
      {...page,total:25,items:[row]},
      {...page,next_cursor:""},
    ])expect(()=>verifyOriginalDirectoryPage(invalid,0)).toThrow();
  });
  it("distinguishes a true search miss from short pages and checks exact terminal offset",()=>{
    const empty=directoryFixture(rows,query("missing"));
    expect(verifyOriginalDirectoryPage(empty,0).total).toBe(0);
    const tail=directoryFixture(rows,query("","fixture:984"));
    expect(verifyOriginalDirectoryPage(tail,41).items).toHaveLength(17);
    expect(tail.next_cursor).toBeNull();
    expect(()=>verifyOriginalDirectoryPage(tail,40)).toThrow();
  });
});
