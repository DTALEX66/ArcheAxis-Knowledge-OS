import { useEffect, useRef } from "react";
import { BarChart, LineChart, PieChart, RadarChart, ScatterChart } from "echarts/charts";
import { GridComponent, LegendComponent, RadarComponent } from "echarts/components";
import { init, use } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import { whiteboardChartOption, type WhiteboardChartData } from "../presentation/openMaicWhiteboardChart";
import { useAaosTheme } from "../design-system/ThemeProvider";

use([BarChart, LineChart, PieChart, RadarChart, ScatterChart, GridComponent, LegendComponent, RadarComponent, SVGRenderer]);

const chartNames = { bar: "柱状图", column: "条形图", line: "折线图", pie: "饼图", ring: "环形图",
  area: "面积图", radar: "雷达图", scatter: "散点图" };

export function OpenMaicChartValues({ chart }: { chart: WhiteboardChartData }) {
  const { labels, legends, chartType, series } = chart;
  if (chartType === "scatter") {
    return <table aria-label="散点坐标"><thead><tr><th scope="col">X</th><th scope="col">Y</th></tr></thead>
      <tbody>{series[0].map((x, index) => <tr key={index}><td>{x}</td><td>{series[1]?.[index] ?? x}</td></tr>)}</tbody></table>;
  }
  const values = chartType === "pie" || chartType === "ring" ? series.slice(0, 1) : series;
  return <table aria-label="图表数据"><thead><tr><th scope="col">类别</th>{values.map((_, index) =>
    <th key={index} scope="col">{legends[index] || `系列 ${index + 1}`}</th>)}</tr></thead>
    <tbody>{labels.map((label, index) => <tr key={index}><th scope="row">{label}</th>{values.map((row, column) =>
      <td key={column}>{row[index]}</td>)}</tr>)}</tbody></table>;
}

export function OpenMaicChartPlot({ chart, label, matchAxisColor }: {
  chart: WhiteboardChartData; label: string; matchAxisColor?: boolean;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const { theme } = useAaosTheme();
  const axisTheme = matchAxisColor ? theme : undefined;
  useEffect(() => {
    const target = plot.current;
    if (!target) return;
    const rendered = init(target, undefined, { renderer: "svg" });
    rendered.setOption(whiteboardChartOption(chart, axisTheme ? getComputedStyle(target).color : undefined));
    const size = new ResizeObserver(() => rendered.resize());
    size.observe(target);
    return () => { size.disconnect(); rendered.dispose(); };
  }, [chart, axisTheme]);
  return <div ref={plot} role="img" aria-label={label} style={{ width: "100%", height: "100%" }} />;
}

export function OpenMaicWhiteboardChart({ chart }: { chart: WhiteboardChartData }) {
  return <>
    <OpenMaicChartPlot chart={chart} label={`白板${chartNames[chart.chartType]}`} />
    <details><summary>查看图表数据</summary><OpenMaicChartValues chart={chart} /></details>
  </>;
}
