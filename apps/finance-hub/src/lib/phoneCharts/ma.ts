import type { IndicatorSettings } from "@/lib/charts/indicatorSettings";

import type { PhoneMaRibbon } from "@/lib/phoneCharts/protocol";

/** The moving-average ribbon only. The rest of the indicator settings stay on the desktop. */
export function toPhoneMaRibbon(settings: IndicatorSettings): PhoneMaRibbon {
  return {
    visible: settings.maVisible,
    lines: settings.ma.map((line) => ({
      period: line.period,
      type: line.type,
      basis: line.basis,
      color: line.color,
      width: line.width,
      visible: line.visible,
    })),
  };
}
