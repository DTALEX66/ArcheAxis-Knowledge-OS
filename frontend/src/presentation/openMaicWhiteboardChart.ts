import type { EChartsOption } from "echarts";
import type { BarSeriesOption, LineSeriesOption } from "echarts/charts";

const chartTypes = ["bar", "column", "line", "pie", "ring", "area", "radar", "scatter"] as const;
export const defaultOpenMaicChartColors = ["#5b9bd5", "#ed7d31", "#a5a5a5", "#ffc000", "#4472c4"];
const maxSeries = 12;
const maxPoints = 128;

export type WhiteboardChartData = {
  chartType: typeof chartTypes[number];
  labels: string[];
  legends: string[];
  series: number[][];
  themeColors: string[];
};

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function validArray<T>(value: unknown, limit: number, valid: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.length <= limit && Array.from(value).every(valid);
}

function isChartType(value: unknown): value is WhiteboardChartData["chartType"] {
  return chartTypes.some(type => type === value);
}

const isLabel = (value: unknown): value is string => typeof value === "string" && value.length <= 160;
const isColor = (value: unknown): value is string =>
  typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
const isPoint = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isSeries = (value: unknown): value is number[] => validArray(value, maxPoints, isPoint);

export function parseWhiteboardChartData(action: unknown): WhiteboardChartData | null {
  const input = record(action);
  const data = record(input?.data);
  if (!input || !data) return null;
  const { chartType, themeColors } = input;
  const { labels, legends, series } = data;
  if (!isChartType(chartType) || !validArray(labels, maxPoints, isLabel) || !validArray(legends, maxSeries, isLabel)
    || !validArray(series, maxSeries, isSeries) || !series[0]?.length
    || (themeColors !== undefined && !validArray(themeColors, maxSeries, isColor))) return null;
  if (chartType === "pie" || chartType === "ring") {
    if (series[0].length > labels.length || series[0].some(value => value < 0)) return null;
  } else if (chartType === "radar") {
    if (labels.length < 3 || series.some(values => values.length !== labels.length)) return null;
  } else if (chartType !== "scatter" && (!labels.length || series.some(values => values.length > labels.length))) return null;
  return {
    chartType, labels: [...labels], legends: [...legends],
    series: series.map(values => [...values]),
    themeColors: [...(themeColors ?? defaultOpenMaicChartColors)],
  };
}

/** Follow the whiteboard's OpenMAIC 1.3.0 chart orientation and series order. */
export function whiteboardChartOption(chart: WhiteboardChartData, axisTextColor?: string): EChartsOption {
  const { chartType, labels, legends, series, themeColors } = chart;
  const base = { color: themeColors, animation: false, textStyle: { color: "currentColor" } };
  const legend = { bottom: 0, textStyle: axisTextColor ? { color: axisTextColor } : undefined };
  if (chartType === "pie" || chartType === "ring") {
    return {
      ...base, legend,
      series: [{
        type: "pie",
        radius: chartType === "ring" ? ["40%", "70%"] : "70%",
        stillShowZeroSum: false,
        data: series[0].map((value, index) => ({ value, name: labels[index] })),
      }],
    };
  }
  if (chartType === "radar") {
    return {
      ...base,
      legend: series.length > 1 ? legend : undefined,
      radar: { indicator: labels.map(name => ({ name })) },
      series: [{
        type: "radar",
        data: series.map((value, index) => ({ value, name: legends[index] })),
      }],
    };
  }

  const grid = { left: "4%", right: "4%", top: "8%", bottom: "12%",
    outerBoundsMode: "same" as const, outerBoundsContain: "axisLabel" as const };
  const numberAxis = { type: "value" as const, axisLabel: axisTextColor ? { color: axisTextColor } : undefined };
  if (chartType === "scatter") {
    return {
      ...base, grid, xAxis: numberAxis, yAxis: numberAxis,
      series: [{
        type: "scatter", symbolSize: 12,
        data: series[0].map((x, index) => [x, series[1]?.[index] ?? x]),
      }],
    };
  }

  const categoryAxis = {
    type: "category" as const, data: labels,
    boundaryGap: chartType !== "area",
    axisLabel: { interval: labels.length <= 8 ? 0 : "auto" as const, color: axisTextColor },
  };
  const horizontal = chartType === "column";
  const bars = chartType === "bar" || horizontal;
  return {
    ...base,
    legend: series.length > 1 ? { ...legend, type: "scroll", left: "4%", right: "4%" } : undefined,
    grid: {
      ...grid,
      top: bars ? grid.top : 22,
      bottom: series.length > 1 ? 26 : grid.bottom,
    },
    xAxis: horizontal ? numberAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : numberAxis,
    series: series.map((data, index): BarSeriesOption | LineSeriesOption => {
      const details = { data, name: legends[index], label: { show: true } };
      if (bars) return {
        ...details, type: "bar",
        itemStyle: { borderRadius: horizontal ? [0, 2, 2, 0] : [2, 2, 0, 0] },
      };
      return { ...details, type: "line", areaStyle: chartType === "area" ? {} : undefined };
    }),
  };
}
