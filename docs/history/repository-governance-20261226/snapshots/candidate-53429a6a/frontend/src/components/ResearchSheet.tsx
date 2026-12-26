import { sheetAddress, sheetColumn } from "../presentation/sheetAddress";
import type { OdsWindow } from "../presentation/readingPlace";

export function ResearchSheet({ cell, version, comparing }: {
  cell: OdsWindow;
  version?: number;
  comparing: boolean;
}) {
  return <article className="tide-sheet" tabIndex={-1} aria-label="原件单元格">
    <header>
      <h5>{sheetAddress(cell.path)}</h5>
      <span className="study-chip" data-fixed="true">{comparing?"仅对比":"固定引文"}{version!==undefined?" · 研究 V"+version:""}</span>
    </header>
    <SheetWindowTable cell={cell}/>
    <small>定位记录 · {cell.path}　— 表示无可用的提取记录</small>
    {comparing&&<p role="status">仅查看另一个研究版本的同位置记录，原引文保持不变。</p>}
  </article>;
}

export function SheetWindowTable({cell}:{cell:OdsWindow}) {
  return (
    <table aria-label={cell.sheet+" 工作表局部"}>
      <thead><tr><th scope="col" aria-label="行号"/>{cell.columns.map(col=><th key={col} scope="col">{sheetColumn(col)}</th>)}</tr></thead>
      <tbody>{cell.rows.map(row=><tr key={row.number}>
        <th scope="row">{row.number}</th>
        {row.values.map((value,i)=><td key={cell.columns[i]}>
          {row.number===cell.row && cell.columns[i]===cell.column
            ? <mark aria-label={sheetAddress(cell.path)+" · "+cell.value}>{cell.value}</mark>
            : value===null?<span aria-label="无提取记录">—</span>:value}
        </td>)}
      </tr>)}</tbody>
    </table>
  );
}
