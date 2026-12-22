import { DEFAULT_INDICATORS, type IndicatorSettings } from "@/lib/charts/indicatorSettings";

import type { PhoneIchimoku, PhoneLineWidth } from "@/lib/phoneCharts/protocol";

const WIDTHS = new Set<number>([1, 2, 3, 4]);
const COLOR = /^#[0-9a-fA-F]{6}$/;

function widthOf(value: unknown, fallback: PhoneLineWidth): PhoneLineWidth {
  return WIDTHS.has(value as number) ? (value as PhoneLineWidth) : fallback;
}

function colorOf(value: unknown, fallback: string): string {
  return typeof value === "string" && COLOR.test(value) ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function period(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/** Copy the desktop Ichimoku block onto the phone bundle. */
export function toPhoneIchimoku(settings: IndicatorSettings): PhoneIchimoku {
  const ich = settings.ichimoku;
  return {
    visible: ich.visible,
    conversion: ich.conversion,
    base: ich.base,
    span: ich.span,
    displacement: ich.displacement,
    width: ich.width,
    conversionColor: ich.conversionColor,
    baseColor: ich.baseColor,
    spanAColor: ich.spanAColor,
    spanBColor: ich.spanBColor,
    laggingColor: ich.laggingColor,
    conversionVisible: ich.conversionVisible,
    baseVisible: ich.baseVisible,
    spanAVisible: ich.spanAVisible,
    spanBVisible: ich.spanBVisible,
    laggingVisible: ich.laggingVisible,
    cloudVisible: ich.cloudVisible,
    conversionWidth: ich.conversionWidth,
    baseWidth: ich.baseWidth,
    spanAWidth: ich.spanAWidth,
    spanBWidth: ich.spanBWidth,
    laggingWidth: ich.laggingWidth,
  };
}

/** Desktop defaults when a bundle omits Ichimoku or a field is missing. */
export function resolvePhoneIchimoku(raw: unknown): PhoneIchimoku {
  const base = toPhoneIchimoku(DEFAULT_INDICATORS);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const row = raw as Record<string, unknown>;
  return {
    visible: flag(row.visible, base.visible),
    conversion: period(row.conversion, 1, 200, base.conversion),
    base: period(row.base, 1, 200, base.base),
    span: period(row.span, 1, 400, base.span),
    displacement: period(row.displacement, 1, 100, base.displacement),
    width: widthOf(row.width, base.width),
    conversionColor: colorOf(row.conversionColor, base.conversionColor),
    baseColor: colorOf(row.baseColor, base.baseColor),
    spanAColor: colorOf(row.spanAColor, base.spanAColor),
    spanBColor: colorOf(row.spanBColor, base.spanBColor),
    laggingColor: colorOf(row.laggingColor, base.laggingColor),
    conversionVisible: flag(row.conversionVisible, base.conversionVisible),
    baseVisible: flag(row.baseVisible, base.baseVisible),
    spanAVisible: flag(row.spanAVisible, base.spanAVisible),
    spanBVisible: flag(row.spanBVisible, base.spanBVisible),
    laggingVisible: flag(row.laggingVisible, base.laggingVisible),
    cloudVisible: flag(row.cloudVisible, base.cloudVisible),
    conversionWidth: widthOf(row.conversionWidth, widthOf(row.width, base.conversionWidth)),
    baseWidth: widthOf(row.baseWidth, widthOf(row.width, base.baseWidth)),
    spanAWidth: widthOf(row.spanAWidth, widthOf(row.width, base.spanAWidth)),
    spanBWidth: widthOf(row.spanBWidth, widthOf(row.width, base.spanBWidth)),
    laggingWidth: widthOf(row.laggingWidth, widthOf(row.width, base.laggingWidth)),
  };
}

/** Parse a pushed Ichimoku block. Missing or non-object values stay omitted. */
export function parsePhoneIchimoku(raw: unknown): PhoneIchimoku | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return resolvePhoneIchimoku(raw);
}
