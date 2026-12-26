import { useState } from "react";

// The first column is the bundled file adapter, never a shell expression supplied by the user.
const formats = [
  ["obsidian", "Obsidian", "选本地 Markdown 库，保留相对路径与附件。双向同步遇到两边都改过的笔记会保留冲突。"],
  ["siyuan", "思源笔记", "按批次保存块引用，再用 export-sy-archive 选定文档和版本，连同附件生成 .sy.zip。请先导入空笔记本。"],
  ["joplin", "Joplin", "导入 RAW 目录或先转换 JEX 包。选中保存版后可返回 JEX，接收库会重新分配笔记编号。"],
  ["logseq", "Logseq 文件版", "选择 Markdown 或 Org 文件图，保留目录与块引用。数据库版请使用另一项。"],
  ["logseq-db", "Logseq 数据库版", "使用 EDN 或离线数据库快照。以新图核对回送的 EDN 与块引用。"],
  ["zotero", "Zotero", "推荐 CSL JSON。导回原库可能新增重复条目，先在空库核对。附件和集合需单独保留。"],
  ["anki", "Anki", "先处理 APKG 或 COLPKG，再保存笔记。可将选中字段导成文本更新原卡，不能从编辑结果重建整副牌组。"],
  ["trilium", "Trilium Notes", "使用格式版本 2 的 HTML 导出包。部分内嵌附件只能随原包保留。"],
  ["notion", "Notion", "选择 Markdown 与 CSV 导出包，选中页面和表格可回送新压缩包。"],
  ["affine", "AFFiNE", "使用 BlockSuite 快照压缩包。仅部分纯文本修改可回送。"],
  ["appflowy", "AppFlowy", "使用旧版文件夹快照，不能直接打开在线工作区。"],
  ["outline", "Outline", "导入 Markdown 压缩包，在副本中回送所选笔记。"],
  ["docmost", "Docmost", "导入带页面清单的 HTML 压缩包，支持部分纯文本段落回写。"],
  ["wikijs", "Wiki.js", "使用第 3 版的本地文件存储目录，保留语言子目录。覆盖后若阅读页仍显示旧文，请核对页面源码并在 Wiki.js 重新渲染。"],
  ["bookstack", "BookStack", "使用便携压缩包，支持部分 HTML 正文回写。"],
  ["anytype", "Anytype", "使用已解压的 AnyBlock 第 2 版目录，保留原始对象与附件。"],
  ["evernote", "Evernote", "使用 ENEX 文件。带批注的笔记另存为副本。"],
  ["onenote", "OneNote", "使用 .one 分区文件，可返回原件或可读文本。"],
  ["yuque", "语雀", "使用已保存的公开目录与文档快照，不自动登录。"],
  ["feishu", "飞书", "使用已保存的文档块响应，在本地准备修改内容，不自动上传。"],
  ["confluence", "Confluence", "仅适用于指定旧版空间导出包（3.2，构建号 1810）。"],
  ["apple-notes", "Apple 备忘录", "仅支持选取的未加密笔记数据记录，保留原始字节。"],
  ["bear", "Bear", "使用备份或 TextPack。选中笔记可导出为独立 TextPack。"],
  ["craft", "Craft", "将已保存的简单集合导出为 CSV，供外部导入。"],
  ["heptabase", "Heptabase", "可导出已保存的公开白板投影或 Markdown 卡片。"],
  ["tana", "Tana", "选择 Tana 中间格式 2.1 文件，可返回指定版本副本。"],
  ["capacities", "Capacities", "仅支持 1.0 对象及部分文本属性，保留其他字段。"],
  ["remnote", "RemNote", "使用 rem.json 大纲，可返回原件或 Markdown。"],
  ["roam", "Roam Research", "使用已解压的图谱 JSON，核对页与块引用。"],
  ["ragflow", "RAGFlow", "工作流画布只作静态资料读取，可导出原件或 JSON Canvas。"],
  ["fastgpt", "FastGPT", "使用指定类型的数据集 CSV，仅回送支持的索引与元数据修改。"],
  ["maxkb", "MaxKB", "使用简体中文问答 CSV，可导出选定答案的修改。"],
  ["dify", "Dify", "使用知识流水线 YAML。静态查看和导出，不运行工作流。"],
  ["weknora", "WeKnora", "使用问答库导出的 JSON 数组，按问题或别名查固定答案，可取回原文件。"],
  ["git", "Git", "保存指定的仓库资料快照，不自动推送。"],
  ["markdown", "Markdown", "单篇文件可直接作为原件导入。要带走已保存的正文，在“文档导出”选择 Markdown。"],
  ["canvas", "JSON Canvas", "导入 .canvas 文件，核对原件后在阅读页打开画布。"],
] as const;

function hint(file: string) {
  const name = file.toLowerCase();
  return [[".jex","joplin"],[".sy.zip","siyuan"],[".sy","siyuan"],[".apkg","anki"],[".colpkg","anki"],
    [".enex","evernote"],[".md","markdown"],[".canvas","canvas"],[".one","onenote"],[".bear2bk","bear"],
    [".textpack","bear"],[".bs.zip","affine"]].find(([suffix])=>name.endsWith(suffix))?.[1];
}

export function KnowledgeFileHelp({ file = "", onShowFolder }: { file?: string; onShowFolder?: () => void }) {
  const [choice,setChoice] = useState<string>(() => hint(file) ?? "");
  const selected = formats.find(([key]) => key === choice);
  const adapter = selected && !["markdown","canvas"].includes(selected[0]) ? selected[0] : null;
  return <details className="knowledge-file-help">
    <summary>其他知识库怎么迁入或带回{selected ? ` · ${selected[1]}` : ""}</summary>
    <label>选择来源软件或格式
      <select value={choice} onChange={event=>setChoice(event.target.value)}>
        <option value="">选择一项</option>
        {formats.map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>
    </label>
    {selected && <p aria-live="polite">{selected[2]}</p>}
    {onShowFolder && choice === "obsidian" && <>
      <p>选择文件夹后点“开始处理本批文件”。转换完成后，用“映射此原件中的链接”为笔记建立草稿，再选定引用版本和附件。</p>
      <button type="button" onClick={onShowFolder}>导入笔记文件夹</button>
    </>}
    {adapter && <>
      <p>单文件导入只保存原件。结构化交换使用安装目录里的命令行工具，无需给外部软件装插件。</p>
      <p>在安装目录打开命令提示符，查看该格式支持的操作</p>
      <code>start-backend.cmd exchange {adapter} --help</code>
    </>}
  </details>;
}
