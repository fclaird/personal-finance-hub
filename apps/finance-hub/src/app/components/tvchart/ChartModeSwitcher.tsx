"use client";

import { ChartHelpButton } from "@/app/components/tvchart/ChartHelpPopup";
import { CHART_MODE_LABEL, CHART_MODES, type ChartMode } from "@/lib/charts/chartMode";
import type { ChartHelpId } from "@/lib/charts/chartHelp";

const MODE_HELP: Record<ChartMode, ChartHelpId> = {
  standard: "modeStandard",
  homily: "modeHomily",
  marketsurge: "modeMarketsurge",
};

export function ChartModeSwitcher({
  mode,
  onMode,
  onHelp,
}: {
  mode: ChartMode;
  onMode: (mode: ChartMode) => void;
  onHelp: (id: ChartHelpId, target: HTMLElement) => void;
}) {
  return (
    <div className="flex items-center gap-1" data-chart-mode-switcher data-chart-mode={mode}>
      <div className="flex rounded border border-zinc-400 bg-zinc-900 p-0.5">
        {CHART_MODES.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={mode === item}
            onClick={() => onMode(item)}
            className={
              "h-7 rounded px-2 text-[11px] font-semibold " +
              (mode === item ? "bg-zinc-800 text-zinc-50" : "text-zinc-200 hover:bg-zinc-800")
            }
          >
            {CHART_MODE_LABEL[item]}
          </button>
        ))}
      </div>
      <ChartHelpButton id="modeSwitcher" label="chart view" onToggle={onHelp} />
      <ChartHelpButton id={MODE_HELP[mode]} label={CHART_MODE_LABEL[mode]} onToggle={onHelp} />
    </div>
  );
}
