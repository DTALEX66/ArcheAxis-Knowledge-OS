import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act, within } from "@testing-library/react";
import { CanonicalExpressionSpace } from "../spaces/CanonicalExpressionSpace";
import { LearningLibraryTabs } from "../spaces/LearningLibraryTabs";
import { surfaceCommands } from "../presentation/contextActions";
import { createHash, webcrypto } from "node:crypto";
import userEvent from "@testing-library/user-event";
const bridge = vi.hoisted(() => ({ call: vi.fn(), realDialog: false }));
vi.mock("../api/core", () => ({ coreCommand: bridge.call }));
vi.mock("../design-system/AaosPrimitives", async importOriginal => {
    const real=await importOriginal<typeof import("../design-system/AaosPrimitives")>();
    // Keep existing lifecycle fixtures, but expose any supplied trigger and
    // exercise the actual Radix dialog for the focused keyboard regression.
    return {...real,AaosDialog:(props:Parameters<typeof real.AaosDialog>[0])=>bridge.realDialog
      ? <real.AaosDialog {...props}/>
      : <>{props.trigger}{props.open?<div role="dialog">{props.children}</div>:null}</>};
});
type J = Record<string, any>;
let docs: Map<string, J>, requests: J[];
function dto(id: string, text: string, version = 1) { return { document_id: id, title: id, version, source_id: null, source_revision: null, content_sha256: "a".repeat(64), text_projection: text, blocks: [], editor_json: { type: "doc", attrs: { retained: "inert", archeaxis_expression: { schema: "archeaxis.expression/v1", nodes: [{ id: "n1", type: "text", x: 0, y: 0, width: 240, height: 160, text }], edges: [], capability_metadata: { qualification: "NOT_EXECUTED" } } }, content: [{ type: "paragraph", attrs: { block_id: `block_${id}`, preserved_body_field: "original" } }] } }; }
// SIMULATED codec behavior: every body paragraph without a stable block ID receives one.
function normalizeEditor(editor: J): J { const next = structuredClone(editor); next.content = next.content.map((node: J, i: number) => ({ ...node, attrs: { ...node.attrs, block_id: node.attrs?.block_id ?? `assigned_block_${i}` } })); return next; }
beforeEach(() => {
    docs = new Map([['doc_a', dto('doc_a', 'A')], ['doc_b', dto('doc_b', 'B')]]);
    requests = [];
    bridge.call.mockReset();
    bridge.realDialog=false;
    bridge.call.mockImplementation(async (op: string, p: J = {}) => {
        if (op === 'documents_list')
            return { documents: [...docs.values()], snapshot_count: docs.size, next_cursor: null };
        if (op === 'document_get')
            return structuredClone(docs.get(p.document_id));
        if (op === 'document_create') {
            requests.push(structuredClone(p));
            let d = docs.get(p.body.create_request_id);
            if (!d) {
                d = { ...dto(p.body.create_request_id, ''), editor_json: normalizeEditor(p.body.editor_json) };
                docs.set(d.document_id, d);
            }
            return structuredClone(d);
        }
        if (op === 'document_draft') {
            requests.push(structuredClone(p));
            const d = docs.get(p.document_id)!;
            if (d.version !== p.body.expected_version)
                throw new Error('409');
            const next = { ...d, version: d.version + 1, editor_json: normalizeEditor(p.body.editor_json) };
            docs.set(d.document_id, next);
            return structuredClone(next);
        }
        if (op === 'document_version')
            return dto(p.document_id, 'HISTORY', p.version);
        throw new Error(op);
    });
});
function edit(text: string) {
    if (!screen.queryByLabelText('节点文字 1')) {
        if (!screen.queryByRole('button',{name:'添加文本节点'}))fireEvent.click(screen.getByRole('button',{name:'新表达草稿'}));
        fireEvent.click(screen.getByRole('button', { name: '添加文本节点' }));
    }
    fireEvent.change(screen.getByLabelText('节点文字 1'), { target: { value: text } });
}
async function open(name: string) { fireEvent.click(await screen.findByRole('button', { name: new RegExp('^' + name + ' ·') })); await waitFor(() => expect(screen.getByLabelText('节点文字 1')).toHaveValue(name === 'doc_a' ? 'A' : 'B')); }
it("restores the latest deleted canvas node and its connectors without writing or reviving a stale draft",async()=>{
    bridge.realDialog=true;
    render(<CanonicalExpressionSpace/>);
    await open("doc_a");
    const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
    click("添加文本节点");
    fireEvent.change(screen.getByLabelText("节点文字 2"),{target:{value:"侧光"}});
    const origin=screen.getByLabelText("连线起点") as HTMLSelectElement;
    const target=screen.getByLabelText("连线终点") as HTMLSelectElement;
    fireEvent.change(origin,{target:{value:origin.options[1].value}});
    fireEvent.change(target,{target:{value:target.options[2].value}});
    fireEvent.change(screen.getByLabelText("新连线文字"),{target:{value:"条件"}});
    click("添加连线");
    const initial=screen.getByRole("article",{name:"节点 1"}).style.left;
    expect(screen.getByLabelText("连线 1")).toHaveValue("条件");
    click("删除节点 1");
    expect(screen.queryByLabelText("连线 1")).toBeNull();
    click("撤销删除");
    expect(screen.getByLabelText("节点文字 1")).toHaveValue("A");
    expect(screen.getByLabelText("节点文字 2")).toHaveValue("侧光");
    expect(screen.getByRole("article",{name:"节点 1"}).style.left).toBe(initial);
    expect(screen.getByLabelText("连线 1")).toHaveValue("条件");
    expect(screen.getByRole("region",{name:"画布滚动区域"})).toHaveFocus();
    expect(screen.queryByRole("button",{name:"撤销删除"})).toBeNull();
    click("删除节点 2");
    edit("未提交的新文字");
    expect(screen.queryByRole("button",{name:"撤销删除"})).toBeNull();
    click("删除节点 1");
    click("doc_b · v1");
    await screen.findByRole("dialog",{name:"切换表达对象？"});
    click("保留草稿并切换");
    await waitFor(()=>expect(screen.getByLabelText("节点文字 1")).toHaveValue("B"));
    expect(screen.queryByRole("button",{name:"撤销删除"})).toBeNull();
    expect(requests).toHaveLength(0);
});
it("limits each expression menu to the original row and retains the existing dirty draft guard", async () => {
  render(<CanonicalExpressionSpace/>);
  const row=(await screen.findByRole("button",{name:/^doc_b ·/})).closest("li")!;
  const commands=surfaceCommands(row);
  expect(JSON.parse(row.dataset.contextIdentity!)).toEqual(["doc_b",1,"a".repeat(64)]);
  expect(commands.map(c=>c.label)).toEqual(["核对原文 · v1"]);
  expect(requests).toHaveLength(0);
  await open("doc_a");
  edit("本地未保存的草稿");
  const target=screen.getByRole("button",{name:/^doc_b ·/}).closest("li")!;
  const action=surfaceCommands(target)[0];
  expect(action.current()).toBe(true);
  await act(async()=>{await action.run();});
  fireEvent.click(await screen.findByRole("button",{name:"取消切换"}));
  expect(screen.getByLabelText("节点文字 1")).toHaveValue("本地未保存的草稿");
  expect(bridge.call.mock.calls.filter(([op,p])=>op==="document_get" && p?.document_id==="doc_b")).toHaveLength(0);
  expect(requests).toHaveLength(0);
});
it("separates unverified ordinary documents from exact verified expression objects and defers tools until a selection",async()=>{
 const ordinary={...dto("ordinary","普通文档"),editor_json:{type:"doc",content:[]}};
 docs.set("ordinary",ordinary);
 render(<CanonicalExpressionSpace/>);
 const pending=await screen.findByRole("region",{name:"待核对文档"});
 const verified=screen.getByRole("region",{name:"已核对表达对象"});
 expect(within(verified).queryByRole("button",{name:/ordinary/})).toBeNull();
 expect(within(pending).getByRole("button",{name:/ordinary ·/})).toBeVisible();
 expect(screen.queryByText("保存核对与历史")).toBeNull();
 expect(screen.queryByRole("button",{name:"审阅对象切换"})).not.toBeInTheDocument();
 expect(screen.queryByText("上下文与来源")).toBeNull();
 expect(screen.queryByText("动画、仿真与空间说明")).toBeNull();
 fireEvent.click(within(pending).getByRole("button",{name:/ordinary ·/}));
 expect(await screen.findByText(/只读原文 ordinary/)).toBeVisible();
 expect(within(pending).getByText("非表达文档 · 只读原文")).toBeVisible();
 fireEvent.click(within(pending).getByRole("button",{name:/doc_a ·/}));
 await waitFor(()=>expect(within(verified).getByRole("button",{name:/doc_a ·/})).toBeVisible());
 expect(within(pending).queryByRole("button",{name:/doc_a ·/})).toBeNull();
 expect(screen.getByText("保存核对与历史")).toBeVisible();
 expect(requests).toHaveLength(0);
});
it("checks at most twelve loaded fixed identities without opening a board or mislabeling failure and version change",async()=>{
 docs.set("ordinary",{...dto("ordinary","ordinary"),editor_json:{type:"doc",content:[]}});
 docs.set("changed",dto("changed","old"));docs.set("unavailable",dto("unavailable","old"));
 for(let i=0;i<20;i++)docs.set("extra_"+i,dto("extra_"+i,"extra"));
 const previous=bridge.call.getMockImplementation()!;
 bridge.call.mockImplementation(async(op:string,p:J)=>op==="document_get"&&p.document_id==="changed"?dto("changed","new",2):op==="document_get"&&p.document_id==="unavailable"?Promise.reject(Error("read failed")):previous(op,p));
 render(<CanonicalExpressionSpace/>);
 const button=await screen.findByRole("button",{name:"核对已加载文档（最多 12 份）"});
 await waitFor(()=>expect(button).toBeEnabled());fireEvent.click(button);
 await waitFor(()=>expect(bridge.call.mock.calls.filter(([op])=>op==="document_get")).toHaveLength(12));
 expect(await screen.findByText("版本已变化 · 请刷新")).toBeVisible();
 expect(screen.getByText("读取未完成 · 可重试")).toBeVisible();
 expect(screen.getByText("非表达文档 · 只读原文")).toBeVisible();
 expect(within(screen.getByRole("region",{name:"已核对表达对象"})).getByRole("button",{name:"doc_a · v1"})).toBeVisible();
 expect(screen.queryByRole("region",{name:"表达画布与节点工具"})).toBeNull();
 expect(requests).toHaveLength(0);
});
it('keeps object drafts through cancelled and confirmed switching and theme rerender', async () => { const v = render(<CanonicalExpressionSpace />); await open('doc_a'); edit('UNSAVED A'); fireEvent.click(screen.getByRole('button', { name: /^doc_b ·/ })); fireEvent.click(screen.getByRole('button', { name: '取消切换' })); expect(screen.getByLabelText('节点文字 1')).toHaveValue('UNSAVED A'); fireEvent.click(screen.getByRole('button', { name: /^doc_b ·/ })); fireEvent.click(screen.getByRole('button', { name: '保留草稿并切换' })); await waitFor(() => expect(screen.getByLabelText('节点文字 1')).toHaveValue('B')); fireEvent.click(screen.getByRole('button', { name: /^doc_a ·/ })); expect(screen.getByLabelText('节点文字 1')).toHaveValue('UNSAVED A'); document.documentElement.dataset.aaosTheme = 'white'; v.rerender(<CanonicalExpressionSpace />); expect(screen.getByLabelText('节点文字 1')).toHaveValue('UNSAVED A'); });
it("uses the real controlled dialog with no phantom trigger; Escape and Cancel return keyboard focus, confirmation retains both fixed drafts",async()=>{
    bridge.realDialog=true;
    const user=userEvent.setup();
    render(<CanonicalExpressionSpace/>);await open("doc_a");edit("UNSAVED A");
    const opener=screen.getByRole("button",{name:"doc_b · v1"});
    const region=screen.getByRole("region",{name:"表达工作区"});
    expect(screen.queryByRole("button",{name:"审阅对象切换"})).not.toBeInTheDocument();
    opener.focus();await user.keyboard("{Enter}");
    const dialog=await screen.findByRole("dialog",{name:"切换表达对象？"});
    expect(dialog).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(()=>expect(screen.queryByRole("dialog",{name:"切换表达对象？"})).toBeNull());
    await waitFor(()=>expect(opener).toHaveFocus());
    expect(screen.getByLabelText("节点文字 1")).toHaveValue("UNSAVED A");
    await user.keyboard("{Enter}");
    await user.click(within(await screen.findByRole("dialog",{name:"切换表达对象？"})).getByRole("button",{name:"取消切换"}));
    await waitFor(()=>expect(opener).toHaveFocus());
    expect(screen.getByLabelText("节点文字 1")).toHaveValue("UNSAVED A");
    await user.keyboard("{Enter}");
    await user.click(within(await screen.findByRole("dialog",{name:"切换表达对象？"})).getByRole("button",{name:"保留草稿并切换"}));
    await waitFor(()=>expect(screen.getByLabelText("节点文字 1")).toHaveValue("B"));
    await waitFor(()=>expect(region).toHaveFocus());
    expect(screen.queryByRole("dialog",{name:"切换表达对象？"})).toBeNull();
    await user.click(screen.getByRole("button",{name:"doc_a · v1"}));
    await waitFor(()=>expect(screen.getByLabelText("节点文字 1")).toHaveValue("UNSAVED A"));
    expect(screen.queryByRole("button",{name:"审阅对象切换"})).not.toBeInTheDocument();
    expect(requests).toHaveLength(0);
});
it('initial create acknowledgement loss retries identical client key and frozen payload while retaining later editing', async () => {
    const original = bridge.call.getMockImplementation()!;
    let first = true;
    bridge.call.mockImplementation(async (op: string, p: J) => {
        const result = await original(op, p);
        if (op === 'document_create' && first) {
            first = false;
            throw new Error('lost ack');
        }
        return result;
    });
    render(<CanonicalExpressionSpace />);
    edit('FIRST');
    fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' }));
    await screen.findByRole('alert');
    edit('LATER');
    fireEvent.click(screen.getByRole('button', { name: '重试原保存请求' }));
    await screen.findByText(/随后编辑仍是未保存草稿/);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(docs.size).toBe(3);
    expect(screen.getByLabelText('节点文字 1')).toHaveValue('LATER');
    fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' }));
    await screen.findByText('表达草稿已保存并读回核对。');
    expect(requests[2].body.expected_version).toBe(1);
    expect(requests[2].body.editor_json.attrs.archeaxis_expression.nodes[0].text).toBe('LATER');
});
it('late successful save updates base version without replacing newly edited board', async () => {
    let resolve: (v: any) => void = () => { };
    const original = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, p: J) => {
        const result = await original(op, p);
        if (op === 'document_draft')
            await new Promise(r => { resolve = r; });
        return result;
    });
    render(<CanonicalExpressionSpace />);
    await open('doc_a');
    edit('SEND');
    fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' }));
    await waitFor(() => expect(requests).toHaveLength(1));
    edit('LATER');
    await act(async () => resolve(null));
    await screen.findByText(/随后编辑仍是未保存草稿/);
    expect(screen.getByLabelText('节点文字 1')).toHaveValue('LATER');
    expect(requests[0].body.expected_version).toBe(1);
});
it('409 failure keeps original editor and never claims success', async () => { const original = bridge.call.getMockImplementation()!; bridge.call.mockImplementation((op: string, p: J) => op === 'document_draft' ? Promise.reject(new Error('409 conflict')) : original(op, p)); render(<CanonicalExpressionSpace />); await open('doc_a'); edit('CONFLICT DRAFT'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByRole('alert'); expect(screen.getByLabelText('节点文字 1')).toHaveValue('CONFLICT DRAFT'); expect(screen.queryByText('表达草稿已保存并读回核对。')).toBeNull(); });
it('history reads saved ID/version and does not replace unsaved current board', async () => { render(<CanonicalExpressionSpace />); await open('doc_a'); edit('CURRENT'); fireEvent.click(screen.getByRole('button', { name: '读取历史（只读）' })); await waitFor(() => expect(screen.getByLabelText('节点文字 1')).toHaveValue('HISTORY')); expect(screen.getByLabelText('节点文字 1')).toHaveAttribute('readonly'); fireEvent.click(screen.getByRole('button', { name: '回到保留草稿' })); expect(screen.getByLabelText('节点文字 1')).toHaveValue('CURRENT'); expect(bridge.call).toHaveBeenCalledWith('document_version', { document_id: 'doc_a', version: 1 }); });
it('list failure is visible instead of empty success and foreign document remains untouched', async () => { bridge.call.mockRejectedValue(new Error('503')); render(<CanonicalExpressionSpace />); await screen.findByText('文档列表读取失败，请刷新文档。'); expect(requests).toHaveLength(0); });
it('preserves foreign document attrs and inert capability metadata on save', async () => { render(<CanonicalExpressionSpace />); await open('doc_a'); edit('CHANGED'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.attrs.retained).toBe('inert'); expect(requests[0].body.editor_json.attrs.archeaxis_expression.capability_metadata).toEqual({ qualification: 'NOT_EXECUTED' }); });
it('readback key ordering differences do not produce false save failure', async () => {
    const original = bridge.call.getMockImplementation()!;
    bridge.call.mockImplementation(async (op: string, p: J) => {
        const result = await original(op, p);
        if (op === 'document_get') {
            const { editor_json, ...rest } = result;
            return { ...rest, editor_json: { content: editor_json.content, attrs: editor_json.attrs, type: editor_json.type } };
        }
        return result;
    });
    render(<CanonicalExpressionSpace />);
    await open('doc_a');
    edit('ORDER');
    fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' }));
    await screen.findByText('表达草稿已保存并读回核对。');
});
it('publishes aggregate dirty and clears on unmount', async () => { const states: boolean[] = []; const listener = (e: Event) => states.push((e as CustomEvent<{owner:string;dirty:boolean}>).detail.dirty); window.addEventListener('archeaxis-draft-dirty', listener); const v = render(<CanonicalExpressionSpace />); edit('DIRTY'); expect(states.at(-1)).toBe(true); v.unmount(); expect(states.at(-1)).toBe(false); window.removeEventListener('archeaxis-draft-dirty', listener); });
it.each(['version','hash'])('does not silently adopt a changed %s from a stale list', async mismatch => {
    render(<CanonicalExpressionSpace />);
    await open('doc_a');
    docs.set('doc_b', { ...dto('doc_b','REPLACEMENT',mismatch === 'version' ? 2 : 1),
        content_sha256: (mismatch === 'hash' ? 'c' : 'a').repeat(64) });
    fireEvent.click(screen.getByRole('button', { name: 'doc_b · v1' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('列表版本或内容已变化');
    expect(screen.getByLabelText('节点文字 1')).toHaveValue('A');
    expect(screen.getByRole('button', {name:'查看诊断：表达操作失败'})).toBeEnabled();
    expect(requests).toHaveLength(0);
});
it('retains an edited cached version and identifies it after a refresh returns a newer one', async () => {
    render(<CanonicalExpressionSpace />);
    await open('doc_a'); edit('UNSAVED');
    fireEvent.click(screen.getByRole('button', {name:'doc_b · v1'}));
    fireEvent.click(screen.getByRole('button', {name:'保留草稿并切换'}));
    await waitFor(() => expect(screen.getByLabelText('节点文字 1')).toHaveValue('B'));
    docs.set('doc_a',dto('doc_a','REPLACEMENT',2));
    fireEvent.click(screen.getByRole('button', {name:'刷新文档'}));
    fireEvent.click(await screen.findByRole('button', {name:'doc_a · v2'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('原版本的本地草稿');
    expect(screen.getByLabelText('节点文字 1')).toHaveValue('UNSAVED');
    expect(requests).toHaveLength(0);
});
it.each([true,false])('ignores a late historical reply after the newer selection succeeds=%s', async success => {
    docs.set('doc_a',dto('doc_a','A',2));
    const original=bridge.call.getMockImplementation()!;
    let complete!: (value:unknown)=>void;
    bridge.call.mockImplementation(async(op:string,p:J)=>{
        if(op !== 'document_version')return original(op,p);
        if(p.version===1)return new Promise(resolve=>{complete=resolve;});
        return { ...dto('doc_a','SECOND',2),content_sha256:(success?'a':'b').repeat(64) };
    });
    render(<CanonicalExpressionSpace/>);await open('doc_a');edit('KEEP');
    const read=screen.getByRole('button',{name:'读取历史（只读）'});
    fireEvent.click(read);
    fireEvent.change(screen.getByLabelText('历史版本'),{target:{value:'2'}});
    fireEvent.click(read);
    if(success)await screen.findByText(/正在查看第 2 版历史/);
    else expect(await screen.findByRole('alert')).toHaveTextContent('历史读取失败');
    await act(async()=>complete(dto('doc_a','LATE',1)));
    expect(screen.getByLabelText('节点文字 1')).toHaveValue(success?'SECOND':'KEEP');
    if(success){
        expect(screen.getByRole('button',{name:'保存表达草稿'})).toBeDisabled();
        expect(screen.getByLabelText('知识版本')).toBeDisabled();
        fireEvent.click(screen.getByRole('button',{name:'回到保留草稿'}));
        expect(screen.getByLabelText('节点文字 1')).toHaveValue('KEEP');
    }else expect(screen.getByRole('button',{name:'查看诊断：表达操作失败'})).toBeEnabled();
    expect(requests).toHaveLength(0);
});
it('late document selection never overwrites edits made while get was pending', async () => {
    const original = bridge.call.getMockImplementation()!;
    let done: (v: any) => void = () => { };
    bridge.call.mockImplementation(async (op: string, p: J) => {
        const d = await original(op, p);
        if (op === 'document_get' && p.document_id === 'doc_b')
            await new Promise(r => { done = r; });
        return d;
    });
    render(<CanonicalExpressionSpace />);
    await open('doc_a');
    fireEvent.click(screen.getByRole('button', { name: /^doc_b ·/ }));
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith('document_get', { document_id: 'doc_b' }));
    edit('DURING READ');
    await act(async () => done(null));
    await screen.findByText(/期间新增编辑仍保留/);
    expect(screen.getByLabelText('节点文字 1')).toHaveValue('DURING READ');
});
it('real Board adds verified 来源原件 reference without embedding bytes in Document', async () => { vi.stubGlobal('crypto', webcrypto); const sha = 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb'; const original = bridge.call.getMockImplementation()!; bridge.call.mockImplementation((op: string, p: J) => op === 'sources_list' ? Promise.resolve({ sources: [{ source_id: 'source_cas_a', sha256: sha, source_revision: 'rev_a', original_name: 'fixture.png', imported_at: 'SIMULATED' }] }) : op === 'source_original' ? Promise.resolve({ source_id: 'source_cas_a', sha256: sha, name: 'fixture.png', media_type: 'image/png', content_base64: 'YQ==' }) : original(op, p)); vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:SIMULATED-CAS'), revokeObjectURL: vi.fn() })); render(<CanonicalExpressionSpace />); fireEvent.click(screen.getByRole('button',{name:'新表达草稿'}));fireEvent.click(screen.getByRole('button', { name: '读取媒体来源' })); await waitFor(() => expect(screen.getByText('fixture.png')).toBeInTheDocument()); fireEvent.change(screen.getByLabelText('来源原件'), { target: { value: 'source_cas_a' } }); fireEvent.click(screen.getByRole('button', { name: '添加媒体节点' })); await screen.findByLabelText('媒体说明 1'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.attrs.archeaxis_expression.nodes[0].media).toEqual({ source_id: 'source_cas_a', sha256: sha, media_type: 'image/png' }); expect(JSON.stringify(requests[0])).not.toContain('content_base64'); vi.unstubAllGlobals(); });
it('SVG source is retained outside board and never executed as media', async () => { const original = bridge.call.getMockImplementation()!; bridge.call.mockImplementation((op: string, p: J) => op === 'sources_list' ? Promise.resolve({ sources: [{ source_id: 'svg_source', sha256: 'a'.repeat(64), original_name: 'unsafe.svg' }] }) : op === 'source_original' ? Promise.resolve({ source_id: 'svg_source', sha256: 'a'.repeat(64), media_type: 'image/svg+xml', content_base64: 'PHN2Zy8+' }) : original(op, p)); render(<CanonicalExpressionSpace />); fireEvent.click(screen.getByRole('button',{name:'新表达草稿'}));fireEvent.click(screen.getByRole('button', { name: '读取媒体来源' })); await screen.findByText('unsafe.svg'); fireEvent.change(screen.getByLabelText('来源原件'), { target: { value: 'svg_source' } }); fireEvent.click(screen.getByRole('button', { name: '添加媒体节点' })); await screen.findByText(/媒体不支持、来源或文件指纹/); expect(screen.queryByLabelText('媒体说明 1')).toBeNull(); expect(requests).toHaveLength(0); });
it('course with mismatching explicit knowledge is rejected without upgrading references', async () => { const original = bridge.call.getMockImplementation()!; bridge.call.mockImplementation((op: string, p: J) => op === 'search' ? Promise.resolve({ items: [{ knowledge_id: 'knowledge_v1', head: 'Knowledge', status: 'accepted', active: true }] }) : op === 'knowledge_get' ? Promise.resolve({ knowledge_id: 'knowledge_v1', version: 'knowledge_v1', status: 'accepted' }) : op === 'course_list' ? Promise.resolve({ items: [{ manifest_id: 'stale_course', title: 'Stale', stale: true }] }) : op === 'teaching_list' ? Promise.resolve({ items: [], next_cursor: null }) : op === 'course_get' ? Promise.resolve({ stale: true, manifest: { manifest_id: 'stale_course' }, bindings: [] }) : original(op, p)); render(<CanonicalExpressionSpace />); fireEvent.click(screen.getByRole('button',{name:'新表达草稿'}));fireEvent.click(screen.getByRole('button', { name: '查找实际知识' })); await screen.findByText('Knowledge · 已接受'); fireEvent.change(screen.getByLabelText('知识版本'), { target: { value: 'knowledge_v1' } }); await screen.findByText(/上下文真实身份已核对/); fireEvent.click(screen.getByRole('button', { name: '读取实际课程与方案' })); await screen.findByText(/Stale/); fireEvent.change(screen.getByLabelText('课程'), { target: { value: 'stale_course' } }); await screen.findByText(/上下文不匹配或读取失败/); expect(screen.getByLabelText('课程')).toHaveValue(''); expect(screen.getByLabelText('知识版本')).toHaveValue('knowledge_v1'); });
it('history view disables current-version export without claiming a historical package', async () => { render(<CanonicalExpressionSpace />); await open('doc_a'); fireEvent.click(screen.getByRole('button', { name: '读取历史（只读）' })); await waitFor(() => expect(screen.getByLabelText('节点文字 1')).toHaveValue('HISTORY')); expect(screen.getByRole('button', { name: '导出已保存快照 / 引用' })).toBeDisabled(); expect(screen.getByRole('button', { name: '导出已保存 JSON Canvas' })).toBeDisabled(); expect(bridge.call).not.toHaveBeenCalledWith('document_export', expect.anything()); });
function canvasPreview(saved: J, overrides: J = {}) {
    const content = JSON.stringify({ nodes: [{ id: 'n1', type: 'text', x: 0, y: 0, width: 240, height: 160, text: 'A' }], edges: [] });
    const manifest = { schema: 'archeaxis-canvas-export/v1', reconstruction_scope: 'AUTHORED_EXPRESSION_STATIC_LAYOUT',
        document: saved, canvas_sha256: createHash('sha256').update(content).digest('hex'),
        loss: ['integer_geometry', 'media_reference_only', 'snapshot_context_only'].map(code => ({ code, message: code })),
        ...overrides };
    return { document_id: saved.document_id, version: saved.version, format: 'canvas', source_revision: saved.source_revision,
        files: [{ path: 'document.canvas', media_type: 'application/json', content },
            { path: 'manifest.json', media_type: 'application/json', content: JSON.stringify(manifest) }] };
}
it('writes only the fixed saved JSON Canvas and reports the declared static layout losses', async () => {
    vi.stubGlobal('crypto', webcrypto);
    try {
        const original = bridge.call.getMockImplementation()!;
        const saved = docs.get('doc_a')!;
        bridge.call.mockImplementation((op: string, p: J) => {
            if (op === 'document_export') return Promise.resolve(canvasPreview(saved));
            if (op === 'document_export_save') return Promise.resolve({ document_id: 'doc_a', version: 1, format: 'canvas',
                directory: 'exports/doc_a/canvas/v1-example', files: ['document.canvas', 'manifest.json'] });
            return original(op, p);
        });
        render(<CanonicalExpressionSpace />);
        expect(screen.queryByRole('button', { name: '导出已保存 JSON Canvas' })).toBeNull();
        await open('doc_a');
        edit('UNSAVED');
        fireEvent.click(screen.getByRole('button', { name: '导出已保存 JSON Canvas' }));
        const receipt = await screen.findByText(/已导出 JSON Canvas 静态布局/);
        expect(receipt).toHaveTextContent('部分坐标或尺寸已取整。媒体仅保留引用。上下文仅保留在快照中。损失详情见 manifest.json。');
        expect(bridge.call).toHaveBeenCalledWith('document_export', { document_id: 'doc_a', format: 'canvas' });
        expect(bridge.call).toHaveBeenCalledWith('document_export_save', { document_id: 'doc_a', format: 'canvas', expected_version: 1, expected_content_sha256: saved.content_sha256 });
        expect(screen.getByLabelText('节点文字 1')).toHaveValue('UNSAVED');
        expect(requests).toHaveLength(0);
    } finally { vi.unstubAllGlobals(); }
});
it.each(['snapshot', 'digest', 'scope'])('refuses a Canvas preview with a mismatching %s before disk write', async field => {
    vi.stubGlobal('crypto', webcrypto);
    try {
        const original = bridge.call.getMockImplementation()!;
        const saved = docs.get('doc_a')!;
        const invalid = { snapshot: { document: { ...saved, title: 'DIFFERENT' } },
            digest: { canvas_sha256: 'f'.repeat(64) }, scope: { reconstruction_scope: 'TEXT_NODE_PLAIN_TEXT_ONLY' } };
        bridge.call.mockImplementation((op: string, p: J) => op === 'document_export'
            ? Promise.resolve(canvasPreview(saved, invalid[field as keyof typeof invalid])) : original(op, p));
        render(<CanonicalExpressionSpace />);
        await open('doc_a');
        fireEvent.click(screen.getByRole('button', { name: '导出已保存 JSON Canvas' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('JSON Canvas 导出未确认');
        expect(bridge.call).not.toHaveBeenCalledWith('document_export_save', expect.anything());
    } finally { vi.unstubAllGlobals(); }
});
it('standalone historical course remains a valid reference without formal knowledge adoption', async () => { const original = bridge.call.getMockImplementation()!; bridge.call.mockImplementation((op: string, p: J) => op === 'course_list' ? Promise.resolve({ items: [{ manifest_id: 'old_course', title: 'Historical', stale: true }] }) : op === 'course_get' ? Promise.resolve({ stale: true, manifest: { manifest_id: 'old_course' }, bindings: [] }) : op === 'teaching_list' ? Promise.resolve({ items: [], next_cursor: null }) : original(op, p)); render(<CanonicalExpressionSpace />); fireEvent.click(screen.getByRole('button',{name:'新表达草稿'}));fireEvent.click(screen.getByRole('button', { name: '读取实际课程与方案' })); await screen.findByText(/Historical/); fireEvent.change(screen.getByLabelText('课程'), { target: { value: 'old_course' } }); await screen.findByText(/上下文真实身份已核对/); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.attrs.archeaxis_expression.context).toMatchObject({ course_id: 'old_course' }); expect(bridge.call).not.toHaveBeenCalledWith('knowledge_get', expect.anything()); });
it('pending geometry participates in Shell dirty and blocks stale save/history/object switch until completed', async () => { const states: boolean[] = []; const listener = (e: Event) => states.push((e as CustomEvent<{owner:string;dirty:boolean}>).detail.dirty); window.addEventListener('archeaxis-draft-dirty', listener); render(<CanonicalExpressionSpace />); await open('doc_a'); edit('BOARD'); fireEvent.focus(screen.getByLabelText('节点文字 1')); const x = screen.getByLabelText('X 坐标'); fireEvent.change(x, { target: { value: '-' } }); await waitFor(() => expect(states.at(-1)).toBe(true)); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText(/未发送旧画布/); fireEvent.click(screen.getByRole('button', { name: '读取历史（只读）' })); await screen.findByText(/历史读取未改变当前输入/); fireEvent.click(screen.getByRole('button', { name: /^doc_b ·/ })); await screen.findByText(/当前输入保留/); expect(x).toHaveValue('-'); expect(requests).toHaveLength(0); expect(screen.getByLabelText('节点文字 1')).toHaveValue('BOARD'); fireEvent.change(x, { target: { value: '-10' } }); fireEvent.blur(x); await waitFor(() => expect(screen.queryByText('位置或连线未提交，请完成或取消编辑。')).toBeNull()); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.attrs.archeaxis_expression.nodes[0].x).toBe(-10); window.removeEventListener('archeaxis-draft-dirty', listener); });
it('unknown expression fields are shown as readonly original JSON and never stripped or overwritten', async () => { docs.get('doc_b')!.editor_json.attrs.archeaxis_expression.unknown_payload = { keep: 'complete' }; const before = structuredClone(docs.get('doc_b')); render(<CanonicalExpressionSpace />); await open('doc_a'); fireEvent.click(screen.getByRole('button', { name: /^doc_b ·/ })); await screen.findByText(/原始文档仅只读查看/); expect(screen.getByText(/"unknown_payload"/)).toHaveTextContent('complete'); expect(screen.getByLabelText('节点文字 1')).toHaveValue('A'); expect(docs.get('doc_b')).toEqual(before); expect(requests).toHaveLength(0); });
it('unknown draft acknowledgement stays failure until explicit exact readback reconciliation then preserves later edit', async () => {
    const original = bridge.call.getMockImplementation()!;
    let first = true;
    bridge.call.mockImplementation(async (op: string, p: J) => {
        const result = await original(op, p);
        if (op === 'document_draft' && first) {
            first = false;
            throw new Error('ack lost');
        }
        return result;
    });
    render(<CanonicalExpressionSpace />);
    await open('doc_a');
    edit('SEND');
    fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' }));
    await screen.findByRole('alert');
    edit('LATER');
    fireEvent.click(screen.getByRole('button', { name: '核对最新保存版本（不覆盖草稿）' }));
    await screen.findByText(/已从本地知识库读回，与上次保存一致/);
    expect(screen.getByLabelText('节点文字 1')).toHaveValue('LATER');
    expect(requests).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' }));
    await screen.findByText('表达草稿已保存并读回核对。');
    expect(requests[1].body.expected_version).toBe(2);
    expect(docs.get('doc_a')!.version).toBe(3);
});
it('three inert capability notes preserve nested metadata and reject excess UTF8 without changing qualification', async () => { docs.get('doc_a')!.editor_json.attrs.archeaxis_expression.capability_metadata = { qualification: 'NOT_EXECUTED', nested: { scene: ['original', 3] } }; const capability = vi.fn(); render(<CanonicalExpressionSpace onOpenCapability={capability}/>); await open('doc_a'); fireEvent.change(screen.getByLabelText('动画产物说明'), { target: { value: '动画分步说明' } }); fireEvent.change(screen.getByLabelText('仿真参数说明'), { target: { value: '质量=1；时间步0.1；未执行' } }); fireEvent.change(screen.getByLabelText('空间 XR 场景说明'), { target: { value: '房间—记忆位置；未执行' } }); fireEvent.change(screen.getByLabelText('动画产物说明'), { target: { value: '字'.repeat(1366) } }); await screen.findByText(/超出 4096 UTF-8 字节/); expect(screen.getByLabelText('动画产物说明')).toHaveValue('动画分步说明'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.attrs.archeaxis_expression.capability_metadata).toEqual({ qualification: 'NOT_EXECUTED', nested: { scene: ['original', 3] }, animation_note: '动画分步说明', simulation_note: '质量=1；时间步0.1；未执行', spatial_note: '房间—记忆位置；未执行' }); fireEvent.click(screen.getByRole('button', { name: '查看动画产物说明能力状态' })); expect(capability).toHaveBeenCalledWith('CAP-0070'); fireEvent.click(screen.getByRole('button', { name: '查看空间 XR 场景说明能力状态' })); expect(capability).toHaveBeenCalledWith('CAP-0080'); });
it('pending relation text blocks saving old edges until explicit cancellation then allows save', async () => { render(<CanonicalExpressionSpace />); await open('doc_a'); edit('BOARD'); fireEvent.change(screen.getByLabelText('新连线文字'), { target: { value: 'UNCOMMITTED EDGE' } }); await screen.findByText('位置或连线未提交，请完成或取消编辑。'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText(/未发送旧画布/); expect(requests).toHaveLength(0); fireEvent.click(screen.getByRole('button', { name: '取消未提交连线' })); await waitFor(() => expect(screen.getByLabelText('新连线文字')).toHaveValue('')); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.attrs.archeaxis_expression.edges).toEqual([]); });
it('new expression uses empty body matching normalized Core create shape and exact readback succeeds', async () => { render(<CanonicalExpressionSpace />); edit('CAPTION'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.content).toEqual([]); expect(docs.get(requests[0].body.create_request_id)!.editor_json).toEqual(requests[0].body.editor_json); expect(normalizeEditor({ type: 'doc', content: [{ type: 'paragraph' }] }).content[0].attrs.block_id).toBe('assigned_block_0'); });
it('explicit new expression after an existing object also has no placeholder body block', async () => { render(<CanonicalExpressionSpace />); await open('doc_a'); fireEvent.click(screen.getByRole('button', { name: '新表达草稿' })); edit('NEW CAPTION'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.content).toEqual([]); expect(requests[0].body.editor_json.attrs.archeaxis_expression.nodes[0].text).toBe('NEW CAPTION'); });
it('existing normalized body retains stable block IDs and unknown body fields under full-envelope comparison', async () => { render(<CanonicalExpressionSpace />); await open('doc_a'); edit('CHANGED EXPRESSION'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByText('表达草稿已保存并读回核对。'); expect(requests[0].body.editor_json.content).toEqual([{ type: 'paragraph', attrs: { block_id: 'block_doc_a', preserved_body_field: 'original' } }]); expect(docs.get('doc_a')!.editor_json.content).toEqual(requests[0].body.editor_json.content); });
it('expression-only match never hides loss of an unknown ordinary body field in readback', async () => { const original = bridge.call.getMockImplementation()!; bridge.call.mockImplementation(async (op: string, p: J) => { const d = await original(op, p); if (op === 'document_get' && d.version === 2)
    delete d.editor_json.content[0].attrs.preserved_body_field; return d; }); render(<CanonicalExpressionSpace />); await open('doc_a'); edit('BOARD MATCHES'); fireEvent.click(screen.getByRole('button', { name: '保存表达草稿' })); await screen.findByRole('alert'); expect(screen.queryByText('表达草稿已保存并读回核对。')).toBeNull(); expect(screen.getByLabelText('节点文字 1')).toHaveValue('BOARD MATCHES'); expect(screen.getByRole('button', { name: '重试原保存请求' })).toBeEnabled(); });

it("a local drag preview cannot save a prior dirty draft until release, then one explicit CAS save retains the final position",async()=>{
 render(<CanonicalExpressionSpace/>);await open("doc_a");edit("RETAINED TEXT");
 const handle=screen.getByLabelText("拖动节点 1");
 Object.defineProperties(handle,{setPointerCapture:{value:vi.fn()},hasPointerCapture:{value:()=>true},releasePointerCapture:{value:vi.fn()}});
 function dragEvent(type:string,x:number,y:number){const e=new MouseEvent(type,{bubbles:true,button:0,clientX:x,clientY:y});Object.defineProperties(e,{pointerId:{value:1},isPrimary:{value:true}});fireEvent(handle,e);}
 dragEvent("pointerdown",100,100);dragEvent("pointermove",125,130);dragEvent("pointermove",150,160);
 expect(requests).toHaveLength(0);
 expect(await screen.findByText(/位置或连线未提交/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"保存表达草稿"}));
 await screen.findByText(/未发送旧画布/);expect(requests).toHaveLength(0);
 fireEvent.keyDown(handle,{key:"Escape"});expect(screen.getByLabelText("节点文字 1")).toHaveValue("RETAINED TEXT");
 dragEvent("pointerdown",100,100);dragEvent("pointermove",135,145);dragEvent("pointerup",140,150);
 expect(requests).toHaveLength(0);
 fireEvent.click(screen.getByRole("button",{name:"保存表达草稿"}));
 await screen.findByText("表达草稿已保存并读回核对。");
 expect(requests).toHaveLength(1);expect(requests[0].document_id).toBe("doc_a");
 expect(requests[0].body.expected_version).toBe(1);
 expect(requests[0].body.editor_json.attrs.archeaxis_expression.nodes[0]).toMatchObject({id:"n1",text:"RETAINED TEXT",x:40,y:50});
 expect(requests[0].body.editor_json.attrs.retained).toBe("inert");
});


it("focus canvas keeps the actual outer workspace toolkit and source binding mounted without business writes",async()=>{
 render(<CanonicalExpressionSpace/>);
 fireEvent.click(await screen.findByRole("button",{name:"doc_a · v1"}));
 const node=await screen.findByLabelText("节点文字 1"),viewport=screen.getByRole("region",{name:"画布滚动区域"}),toolkit=screen.getByRole("region",{name:"已核对表达对象"});
 const toolbar=screen.getByRole("button",{name:"专注画布"});
 fireEvent.click(toolbar);expect(toolkit).not.toBeVisible();expect(screen.getByLabelText("节点文字 1")).toBe(node);
 fireEvent.keyDown(viewport,{key:"Escape"});
 expect(toolkit).toBeVisible();expect(screen.getByRole("region",{name:"画布滚动区域"})).toBe(viewport);
 expect(screen.getByLabelText("节点文字 1")).toBe(node);
 expect(requests).toHaveLength(0);
});

it("SIMULATED: the retained canvas keeps one page title, its real actions, fixed object and return", async () => {
    const back=vi.fn();
    render(<LearningLibraryTabs page="21" active openPage={vi.fn()} parentReturn={<button onClick={back}>返回学习库</button>}>
        <CanonicalExpressionSpace headerInParent/>
    </LearningLibraryTabs>);
    expect(screen.getAllByRole("heading",{name:/^画布与视觉表达$/})).toHaveLength(1);
    expect(screen.queryByRole("heading",{name:/^表达工作区$/})).toBeNull();
    const region=screen.getByRole("region",{name:"表达工作区"});
    const actions=within(region).getByRole("group",{name:"表达操作"});
    expect(actions.parentElement).toHaveClass("stitch-expression-status-strip");
    expect(within(actions).getByRole("button",{name:"新表达草稿"})).toBeVisible();
    await open("doc_a");
    const node=screen.getByLabelText("节点文字 1");
    node.focus();
    edit("RETAINED CANVAS CHANGE");
    expect(node).toHaveFocus();
    expect(within(actions).getByRole("button",{name:"保存表达草稿"})).toBeEnabled();
    fireEvent.click(within(actions).getByRole("button",{name:"保存表达草稿"}));
    await screen.findByText("表达草稿已保存并读回核对。");
    expect(docs.get("doc_a")!.editor_json.attrs.archeaxis_expression.nodes[0].text).toBe("RETAINED CANVAS CHANGE");
    expect(screen.getAllByRole("button",{name:"返回学习库"})).toHaveLength(1);
    fireEvent.click(screen.getByRole("button",{name:"返回学习库"}));
    expect(back).toHaveBeenCalledOnce();
});
it("P21 keeps document verification and reserved capability policy behind named disclosures without hiding real status or actions",async()=>{
 const user=userEvent.setup(), capability=vi.fn(); render(<CanonicalExpressionSpace onOpenCapability={capability}/>);
 const pending=await screen.findByRole("region",{name:"待核对文档"});
 expect(within(pending).getByRole("button",{name:"核对已加载文档（最多 12 份）"})).toBeVisible();
 const rule=within(pending).getByText("不按标题推断类型。只有读回同一文档、版本和摘要且格式有效，才显示为表达对象。");
 expect(rule).not.toBeVisible();
 await user.click(within(pending).getByText("查看核对规则"));expect(rule).toBeVisible();
 await user.click(within(pending).getByText("查看核对规则"));
 await user.click(screen.getByRole("button",{name:"新表达草稿"}));
 expect(screen.getByRole("region",{name:"表达画布与节点工具"})).toBeVisible();
 const support=screen.getByText("动画、仿真与空间说明").closest("details")!;
 expect(support).not.toHaveAttribute("open");
 const link=within(support).getByText("能力与资格");
 expect(link).not.toBeVisible();
 await user.click(within(support).getByText("动画、仿真与空间说明"));
 expect(link).toBeVisible();await user.click(link);expect(capability).toHaveBeenCalledWith("CAP-0160");
 expect(within(support).getByText("仅保存文字说明，尚不支持运行动画、仿真或空间场景。")).toBeVisible();
 const context=screen.getByText("上下文与来源").closest("details")!;
 expect(within(context).getByText("文档保留版本，媒体只引用已保存的原件。")).not.toBeVisible();
 expect(requests).toHaveLength(0);
});
