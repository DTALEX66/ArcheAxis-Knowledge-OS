// @vitest-environment node
import { init } from "echarts/core";
import { expect, it } from "vitest";
import "../components/OpenMaicWhiteboardChart";
import { parseWhiteboardChartData, whiteboardChartOption } from "../presentation/openMaicWhiteboardChart";

const sample = { labels: ["First", "Second", "Third"], legends: ["Observed", "Expected"],
  series: [[2, 5, 8], [3, 1, 4]] };

it("renders all eight donor whiteboard chart types with the registered ECharts SVG engine", () => {
  for (const chartType of ["bar", "column", "line", "pie", "ring", "area", "radar", "scatter"]) {
    const chart = parseWhiteboardChartData({ chartType, data: sample });
    if (!chart) throw new Error(`Chart type ${chartType} was not accepted`);
    const option = whiteboardChartOption(chart);
    if (chartType === "bar") expect(option).toMatchObject({ xAxis: { type: "category", data: sample.labels } });
    if (chartType === "column") expect(option).toMatchObject({ yAxis: { type: "category", data: sample.labels } });
    if (chartType === "scatter") expect(option.series).toMatchObject([{ data: [[2, 3], [5, 1], [8, 4]] }]);
    if (chartType === "ring") expect(option.series).toMatchObject([{ radius: ["40%", "70%"] }]);
    const rendered = init(null, undefined, { renderer: "svg", ssr: true, width: 480, height: 260 });
    try {
      rendered.setOption(option);
      expect(rendered.renderToSVGString()).toMatch(/<path\s/);
    } finally { rendered.dispose(); }
  }
});

it("rejects unlabelled category data, invalid coordinates and non-literal palette entries", () => {
  const payload = { chartType: "column", data: sample };
  expect(parseWhiteboardChartData({ ...payload, data: { ...sample, labels: ["Only one"] } })).toBeNull();
  expect(parseWhiteboardChartData({ ...payload, data: { ...sample, series: [[Infinity]] } })).toBeNull();
  expect(parseWhiteboardChartData({ ...payload, themeColors: ["url(#remote)"] })).toBeNull();
});
