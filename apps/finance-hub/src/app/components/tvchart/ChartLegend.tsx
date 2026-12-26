"use client";

import type { ReactNode } from "react";

import { ChartHelpButton, ChartHelpPopup, useChartHelp } from "@/app/components/tvchart/ChartHelpPopup";
import type { ChartHelpId } from "@/lib/charts/chartHelp";
import { formatPx } from "@/lib/charts/format";
import { enableFullHomilySuite, patchHomilySettings, toggleHomilyMaster } from "@/lib/charts/homily/homilyToggles";
import {
  clampProfileOpacity,
  maLineLabel,
  MAX_MA_LINES,
  PROFILE_OPACITY_MAX,
  PROFILE_OPACITY_MIN,
  resetIndicator,
  type IndicatorSettings,
  type LineWidthSetting,
  type MaBasis,
  type MaSetting,
  type MaType,
} from "@/lib/charts/indicatorSettings";
import type { LegendValues } from "@/lib/charts/model";

export type ChartGearId = "ma" | "ichimoku" | "bb" | "bmsb" | "vwap" | "volume" | "profile" | "homily" | null;

const RIBBON_COLORS = ["#FFFFFF", "#2962FF", "#F23645", "#E53935", "#22D3EE", "#E879F9", "#FBBF24", "#34D399"];

export function ChartLegend({
  settings,
  values,
  vwapNote,
  profileBins,
  openGear,
  onGear,
  onChange,
  showHomily = true,
  collapsed = false,
  onCollapsed,
}: {
  settings: IndicatorSettings;
  values: LegendValues;
  vwapNote: string | null;
  profileBins: number | null;
  openGear: ChartGearId;
  onGear: (id: ChartGearId) => void;
  onChange: (next: IndicatorSettings) => void;
  showHomily?: boolean;
  collapsed?: boolean;
  onCollapsed?: (collapsed: boolean) => void;
}) {
  const help = useChartHelp();
  if (collapsed) {
    return (
      <button
        type="button"
        aria-expanded={false}
        aria-label="Expand indicators"
        title="Show indicators"
        onClick={() => onCollapsed?.(false)}
        className="pointer-events-auto absolute left-2 top-2 z-20 h-7 rounded-full border border-zinc-400 bg-[#131722] px-2.5 text-xs font-medium text-zinc-100"
      >
        Indicators ▸
      </button>
    );
  }
  return (
    <div className="pointer-events-auto absolute left-2 top-2 z-20 max-h-[58%] w-[340px] overflow-y-auto rounded-md border border-zinc-700 bg-[#131722]/95 p-2 text-xs text-zinc-100">
      <button
        type="button"
        aria-expanded={true}
        aria-label="Collapse indicators"
        title="Hide indicators"
        onClick={() => {
          onGear(null);
          onCollapsed?.(true);
        }}
        className="mb-1.5 flex h-7 w-full items-center justify-between rounded border border-zinc-400 bg-zinc-900 px-2 text-xs font-medium text-zinc-100"
      >
        <span>Indicators</span>
        <span aria-hidden="true">▾</span>
      </button>
      <Row
        label="MA ribbon"
        color={settings.ma.find((line) => line.visible)?.color ?? "#FFFFFF"}
        value={settings.ma.filter((line) => line.visible).map((line) => maLineLabel(line)).join(" ") || "None"}
        visible={settings.maVisible}
        gearOpen={openGear === "ma"}
        onEye={() => onChange({ ...settings, maVisible: !settings.maVisible })}
        onGear={() => onGear(openGear === "ma" ? null : "ma")}
        helpId="ma"
        onHelp={help.toggleFrom}
      >
        <div data-ma-settings className="col-span-2 flex flex-col gap-1.5">
          {settings.ma.map((line, index) => (
            <MaLineEditor
              key={index}
              line={line}
              value={line.basis !== "bar" && values.mas[index] == null ? "unavailable" : formatPx(values.mas[index] ?? null)}
              onChange={(patch) => updateMa(settings, onChange, index, patch)}
              onRemove={() => onChange({ ...settings, ma: settings.ma.filter((_, i) => i !== index) })}
            />
          ))}
          <button
            type="button"
            disabled={settings.ma.length >= MAX_MA_LINES}
            onClick={() => addMaLine(settings, onChange)}
            className="h-8 rounded border border-zinc-400 bg-zinc-900 text-xs text-zinc-100 disabled:cursor-not-allowed disabled:border-zinc-500 disabled:text-zinc-300"
          >
            Add line
          </button>
          <ResetButton label="MA ribbon" onClick={() => onChange(resetIndicator(settings, "ma"))} />
        </div>
      </Row>
      <Row
        label="Ichimoku"
        color={settings.ichimoku.conversionColor}
        value={`${formatPx(values.conversion)}  ${formatPx(values.base)}  ${formatPx(values.spanA)}  ${formatPx(values.spanB)}`}
        visible={settings.ichimoku.visible}
        gearOpen={openGear === "ichimoku"}
        onEye={() => onChange({ ...settings, ichimoku: { ...settings.ichimoku, visible: !settings.ichimoku.visible } })}
        onGear={() => onGear(openGear === "ichimoku" ? null : "ichimoku")}
        helpId="ichimoku"
        onHelp={help.toggleFrom}
      >
        <NumberField label="Conversion" value={settings.ichimoku.conversion} min={1} max={200} onChange={(conversion) => patchIchimoku(settings, onChange, { conversion })} />
        <NumberField label="Base" value={settings.ichimoku.base} min={1} max={200} onChange={(base) => patchIchimoku(settings, onChange, { base })} />
        <NumberField label="Span B" value={settings.ichimoku.span} min={1} max={400} onChange={(span) => patchIchimoku(settings, onChange, { span })} />
        <NumberField label="Displacement" value={settings.ichimoku.displacement} min={1} max={100} onChange={(displacement) => patchIchimoku(settings, onChange, { displacement })} />
        <PartField
          label="Conversion"
          visible={settings.ichimoku.conversionVisible}
          onVisible={(conversionVisible) => patchIchimoku(settings, onChange, { conversionVisible })}
          color={settings.ichimoku.conversionColor}
          onColor={(conversionColor) => patchIchimoku(settings, onChange, { conversionColor })}
          width={settings.ichimoku.conversionWidth}
          onWidth={(conversionWidth) => patchIchimoku(settings, onChange, { conversionWidth })}
        />
        <PartField
          label="Base"
          visible={settings.ichimoku.baseVisible}
          onVisible={(baseVisible) => patchIchimoku(settings, onChange, { baseVisible })}
          color={settings.ichimoku.baseColor}
          onColor={(baseColor) => patchIchimoku(settings, onChange, { baseColor })}
          width={settings.ichimoku.baseWidth}
          onWidth={(baseWidth) => patchIchimoku(settings, onChange, { baseWidth })}
        />
        <PartField
          label="Leading span A"
          visible={settings.ichimoku.spanAVisible}
          onVisible={(spanAVisible) => patchIchimoku(settings, onChange, { spanAVisible })}
          color={settings.ichimoku.spanAColor}
          onColor={(spanAColor) => patchIchimoku(settings, onChange, { spanAColor })}
          width={settings.ichimoku.spanAWidth}
          onWidth={(spanAWidth) => patchIchimoku(settings, onChange, { spanAWidth })}
        />
        <PartField
          label="Leading span B"
          visible={settings.ichimoku.spanBVisible}
          onVisible={(spanBVisible) => patchIchimoku(settings, onChange, { spanBVisible })}
          color={settings.ichimoku.spanBColor}
          onColor={(spanBColor) => patchIchimoku(settings, onChange, { spanBColor })}
          width={settings.ichimoku.spanBWidth}
          onWidth={(spanBWidth) => patchIchimoku(settings, onChange, { spanBWidth })}
        />
        <PartField
          label="Lagging span"
          visible={settings.ichimoku.laggingVisible}
          onVisible={(laggingVisible) => patchIchimoku(settings, onChange, { laggingVisible })}
          color={settings.ichimoku.laggingColor}
          onColor={(laggingColor) => patchIchimoku(settings, onChange, { laggingColor })}
          width={settings.ichimoku.laggingWidth}
          onWidth={(laggingWidth) => patchIchimoku(settings, onChange, { laggingWidth })}
        />
        <PartField label="Cloud" visible={settings.ichimoku.cloudVisible} onVisible={(cloudVisible) => patchIchimoku(settings, onChange, { cloudVisible })} />
        <ResetButton label="Ichimoku" onClick={() => onChange(resetIndicator(settings, "ichimoku"))} />
      </Row>
      <Row
        label={`BB ${settings.bb.period} ${settings.bb.mult}`}
        color={settings.bb.color}
        value={formatPx(values.bbMid)}
        visible={settings.bb.visible}
        gearOpen={openGear === "bb"}
        onEye={() => onChange({ ...settings, bb: { ...settings.bb, visible: !settings.bb.visible } })}
        onGear={() => onGear(openGear === "bb" ? null : "bb")}
        helpId="bb"
        onHelp={help.toggleFrom}
      >
        <NumberField label="Period" value={settings.bb.period} min={2} max={400} onChange={(period) => onChange({ ...settings, bb: { ...settings.bb, period } })} />
        <NumberField label="Stdev" value={settings.bb.mult} min={0.5} max={5} step={0.1} onChange={(mult) => onChange({ ...settings, bb: { ...settings.bb, mult } })} />
        <PartField
          label="Basis"
          visible={settings.bb.midVisible}
          onVisible={(midVisible) => onChange({ ...settings, bb: { ...settings.bb, midVisible } })}
          color={settings.bb.color}
          onColor={(color) => onChange({ ...settings, bb: { ...settings.bb, color } })}
          width={settings.bb.midWidth}
          onWidth={(midWidth) => onChange({ ...settings, bb: { ...settings.bb, midWidth, width: midWidth } })}
        />
        <PartField
          label="Upper"
          visible={settings.bb.upVisible}
          onVisible={(upVisible) => onChange({ ...settings, bb: { ...settings.bb, upVisible } })}
          color={settings.bb.upColor}
          onColor={(upColor) => onChange({ ...settings, bb: { ...settings.bb, upColor } })}
          width={settings.bb.upWidth}
          onWidth={(upWidth) => onChange({ ...settings, bb: { ...settings.bb, upWidth } })}
        />
        <PartField
          label="Lower"
          visible={settings.bb.loVisible}
          onVisible={(loVisible) => onChange({ ...settings, bb: { ...settings.bb, loVisible } })}
          color={settings.bb.loColor}
          onColor={(loColor) => onChange({ ...settings, bb: { ...settings.bb, loColor } })}
          width={settings.bb.loWidth}
          onWidth={(loWidth) => onChange({ ...settings, bb: { ...settings.bb, loWidth } })}
        />
        <PartField label="Fill" visible={settings.bb.fillVisible} onVisible={(fillVisible) => onChange({ ...settings, bb: { ...settings.bb, fillVisible } })} />
        <ResetButton label="Bollinger" onClick={() => onChange(resetIndicator(settings, "bb"))} />
      </Row>
      <Row
        label="Bull market support"
        color={settings.bmsb.emaColor}
        value={`${formatPx(values.bmsbSma)}  ${formatPx(values.bmsbEma)}`}
        visible={settings.bmsb.visible}
        gearOpen={openGear === "bmsb"}
        onEye={() => onChange({ ...settings, bmsb: { ...settings.bmsb, visible: !settings.bmsb.visible } })}
        onGear={() => onGear(openGear === "bmsb" ? null : "bmsb")}
        helpId="bmsb"
        onHelp={help.toggleFrom}
      >
        <NumberField label="Weekly SMA" value={settings.bmsb.smaPeriod} min={2} max={100} onChange={(smaPeriod) => onChange({ ...settings, bmsb: { ...settings.bmsb, smaPeriod } })} />
        <NumberField label="Weekly EMA" value={settings.bmsb.emaPeriod} min={2} max={100} onChange={(emaPeriod) => onChange({ ...settings, bmsb: { ...settings.bmsb, emaPeriod } })} />
        <PartField
          label="SMA"
          visible={settings.bmsb.smaVisible}
          onVisible={(smaVisible) => onChange({ ...settings, bmsb: { ...settings.bmsb, smaVisible } })}
          color={settings.bmsb.smaColor}
          onColor={(smaColor) => onChange({ ...settings, bmsb: { ...settings.bmsb, smaColor } })}
          width={settings.bmsb.smaWidth}
          onWidth={(smaWidth) => onChange({ ...settings, bmsb: { ...settings.bmsb, smaWidth, width: smaWidth } })}
        />
        <PartField
          label="EMA"
          visible={settings.bmsb.emaVisible}
          onVisible={(emaVisible) => onChange({ ...settings, bmsb: { ...settings.bmsb, emaVisible } })}
          color={settings.bmsb.emaColor}
          onColor={(emaColor) => onChange({ ...settings, bmsb: { ...settings.bmsb, emaColor } })}
          width={settings.bmsb.emaWidth}
          onWidth={(emaWidth) => onChange({ ...settings, bmsb: { ...settings.bmsb, emaWidth } })}
        />
        <PartField label="Fill" visible={settings.bmsb.fillVisible} onVisible={(fillVisible) => onChange({ ...settings, bmsb: { ...settings.bmsb, fillVisible } })} />
        <ResetButton label="Bull market support" onClick={() => onChange(resetIndicator(settings, "bmsb"))} />
      </Row>
      <Row
        label="VWAP session"
        color={settings.vwap.color}
        value={vwapNote ?? formatPx(values.vwap)}
        visible={settings.vwap.visible}
        gearOpen={openGear === "vwap"}
        onEye={() => onChange({ ...settings, vwap: { ...settings.vwap, visible: !settings.vwap.visible } })}
        onGear={() => onGear(openGear === "vwap" ? null : "vwap")}
        helpId="vwap"
        onHelp={help.toggleFrom}
      >
        <ColorField label="Color" value={settings.vwap.color} onChange={(color) => onChange({ ...settings, vwap: { ...settings.vwap, color } })} />
        <WidthField value={settings.vwap.width} onChange={(width) => onChange({ ...settings, vwap: { ...settings.vwap, width } })} />
        <ResetButton label="VWAP" onClick={() => onChange(resetIndicator(settings, "vwap"))} />
      </Row>
      <Row
        label="Up/down volume"
        color={settings.volume.up}
        value={settings.volume.visible ? "On" : "Hidden"}
        visible={settings.volume.visible}
        gearOpen={openGear === "volume"}
        onEye={() => onChange({ ...settings, volume: { ...settings.volume, visible: !settings.volume.visible } })}
        onGear={() => onGear(openGear === "volume" ? null : "volume")}
        helpId="volume"
        onHelp={help.toggleFrom}
      >
        <PartField
          label="Up"
          visible={settings.volume.upVisible}
          onVisible={(upVisible) => onChange({ ...settings, volume: { ...settings.volume, upVisible } })}
          color={settings.volume.up}
          onColor={(up) => onChange({ ...settings, volume: { ...settings.volume, up } })}
        />
        <PartField
          label="Down"
          visible={settings.volume.downVisible}
          onVisible={(downVisible) => onChange({ ...settings, volume: { ...settings.volume, downVisible } })}
          color={settings.volume.down}
          onColor={(down) => onChange({ ...settings, volume: { ...settings.volume, down } })}
        />
        <ResetButton label="Up/down volume" onClick={() => onChange(resetIndicator(settings, "volume"))} />
      </Row>
      <Row
        label="Volume profile"
        color={settings.profile.up}
        value={settings.profile.visible ? (profileBins ? `${profileBins} bins` : "On") : "Hidden"}
        visible={settings.profile.visible}
        gearOpen={openGear === "profile"}
        onEye={() => onChange({ ...settings, profile: { ...settings.profile, visible: !settings.profile.visible } })}
        onGear={() => onGear(openGear === "profile" ? null : "profile")}
        helpId="profile"
        onHelp={help.toggleFrom}
      >
        <PartField
          label="Up"
          visible={settings.profile.upVisible}
          onVisible={(upVisible) => onChange({ ...settings, profile: { ...settings.profile, upVisible } })}
          color={settings.profile.up}
          onColor={(up) => onChange({ ...settings, profile: { ...settings.profile, up } })}
        />
        <PartField
          label="Down"
          visible={settings.profile.downVisible}
          onVisible={(downVisible) => onChange({ ...settings, profile: { ...settings.profile, downVisible } })}
          color={settings.profile.down}
          onColor={(down) => onChange({ ...settings, profile: { ...settings.profile, down } })}
        />
        <label className="col-span-2 flex flex-col gap-1 text-[10px] text-zinc-300">
          <span className="flex items-center justify-between">
            Opacity
            <span className="tabular-nums text-zinc-100">{settings.profile.opacity}%</span>
          </span>
          <input
            type="range"
            min={PROFILE_OPACITY_MIN}
            max={PROFILE_OPACITY_MAX}
            step={1}
            value={settings.profile.opacity}
            aria-label="Volume profile opacity"
            onChange={(event) =>
              onChange({
                ...settings,
                profile: { ...settings.profile, opacity: clampProfileOpacity(Number(event.target.value)) },
              })
            }
            className="h-8 w-full cursor-pointer rounded border border-zinc-400 bg-zinc-900 px-2 accent-zinc-200"
            style={{ colorScheme: "dark" }}
          />
        </label>
        <ResetButton label="Volume profile" onClick={() => onChange(resetIndicator(settings, "profile"))} />
      </Row>
      <Row
        label="Option strikes"
        color="#26C6DA"
        value={settings.book.visible ? "Book" : "Hidden"}
        visible={settings.book.visible}
        gearOpen={false}
        onEye={() => onChange({ ...settings, book: { visible: !settings.book.visible } })}
        onGear={() => onGear(null)}
        helpId="book"
        onHelp={help.toggleFrom}
      />
      <Row
        label="Cost basis line"
        color="#089981"
        value={settings.costBasis.visible ? "Avg" : "Hidden"}
        visible={settings.costBasis.visible}
        gearOpen={false}
        onEye={() => onChange({ ...settings, costBasis: { visible: !settings.costBasis.visible } })}
        onGear={() => onGear(null)}
        helpId="costBasis"
        onHelp={help.toggleFrom}
      />
      <Row
        label="Extended-hours line"
        color="#E4E4E7"
        value={settings.extendedLine.visible ? "Ext" : "Hidden"}
        visible={settings.extendedLine.visible}
        gearOpen={false}
        onEye={() => onChange({ ...settings, extendedLine: { visible: !settings.extendedLine.visible } })}
        onGear={() => onGear(null)}
        helpId="extendedLine"
        onHelp={help.toggleFrom}
      />
      <Row
        label="Patterns"
        color="#C4B5FD"
        value={settings.patterns.visible ? "On" : "Off"}
        visible={settings.patterns.visible}
        gearOpen={false}
        onEye={() => onChange({ ...settings, patterns: { visible: !settings.patterns.visible } })}
        onGear={() => onGear(null)}
        helpId="patterns"
        onHelp={help.toggleFrom}
        onHoverHelp={help.hoverFrom}
        onHoverHelpEnd={help.leaveHover}
      />
      {showHomily ? (
        <Row
          label="Homily suite"
          color="#E53935"
          value={settings.homily.visible ? homilyLegend(settings) : "Off"}
          visible={settings.homily.visible}
          gearOpen={openGear === "homily"}
          onEye={() => onChange({ ...settings, homily: toggleHomilyMaster(settings.homily) })}
          onGear={() => onGear(openGear === "homily" ? null : "homily")}
          helpId="suite"
          onHelp={help.toggleFrom}
        >
          <HomilyToggle helpId="macd" onHelp={help.toggleFrom} label="MACD 12 26 9" on={settings.homily.macd} onToggle={(macd) => patchHomily(settings, onChange, { macd })} />
          <HomilyToggle helpId="rsi" onHelp={help.toggleFrom} label="RSI 9 14 24" on={settings.homily.rsi} onToggle={(rsi) => patchHomily(settings, onChange, { rsi })} />
          <HomilyToggle helpId="mcdx" onHelp={help.toggleFrom} label="MCDX" on={settings.homily.mcdx} onToggle={(mcdx) => patchHomily(settings, onChange, { mcdx })} />
          <label className="col-span-2 flex items-center gap-1.5 text-[10px] text-zinc-200">
            MCDX mode
            <select
              aria-label="MCDX mode"
              value={settings.homily.mcdxMode}
              onChange={(event) => patchHomily(settings, onChange, { mcdxMode: event.target.value === "cyq" ? "cyq" : "rsi" })}
              className="h-7 rounded border border-zinc-400 bg-zinc-900 px-1 text-xs text-zinc-100"
              style={{ colorScheme: "dark" }}
            >
              <option value="rsi">RSI</option>
              <option value="cyq">CYQ</option>
            </select>
            <ChartHelpButton id="mcdxMode" label="MCDX mode" onToggle={help.toggleFrom} />
          </label>
          <HomilyToggle helpId="te" onHelp={help.toggleFrom} label="TE Trend Expert" on={settings.homily.te} onToggle={(te) => patchHomily(settings, onChange, { te })} />
          <HomilyToggle helpId="bbe" onHelp={help.toggleFrom} label="BBE ribbon" on={settings.homily.bbe} onToggle={(bbe) => patchHomily(settings, onChange, { bbe })} />
          <HomilyToggle helpId="gcand" onHelp={help.toggleFrom} label="GCAND candles" on={settings.homily.gcand} onToggle={(gcand) => patchHomily(settings, onChange, { gcand })} />
          <HomilyToggle helpId="cyq" onHelp={help.toggleFrom} label="Chip distribution" on={settings.homily.cyq} onToggle={(cyq) => patchHomily(settings, onChange, { cyq })} />
          <HomilyToggle helpId="hvn" onHelp={help.toggleFrom} label="HVN rays" on={settings.homily.hvn} onToggle={(hvn) => patchHomily(settings, onChange, { hvn })} />
          <HomilyToggle
            helpId="squeeze"
            onHelp={help.toggleFrom}
            label="Squeeze / Exhaustion Zone"
            subtitle="Custom Squeeze Proxy (Not Homily Volatility Hole)"
            on={settings.homily.squeeze}
            onToggle={(squeeze) => patchHomily(settings, onChange, { squeeze })}
          />
          <div className="col-span-2 flex items-center gap-1">
            <button
              type="button"
              className="h-8 min-w-0 flex-1 rounded border border-zinc-400 bg-zinc-900 text-xs text-zinc-100"
              onClick={() => onChange({ ...settings, homily: enableFullHomilySuite(settings.homily) })}
            >
              Turn on full suite
            </button>
            <ChartHelpButton id="fullSuite" label="full Homily suite" onToggle={help.toggleFrom} />
          </div>
          <ResetButton label="Homily suite" onClick={() => onChange(resetIndicator(settings, "homily"))} />
        </Row>
      ) : null}
      <ChartHelpPopup
        anchor={help.anchor}
        onClose={help.closeNow}
        onHoverKeep={help.keepHover}
        onHoverLeave={help.leaveHover}
      />
    </div>
  );
}

function homilyLegend(settings: IndicatorSettings): string {
  const h = settings.homily;
  const parts = [
    h.macd ? "MACD" : null,
    h.rsi ? "RSI" : null,
    h.mcdx ? "MCDX" : null,
    h.te ? "TE" : null,
    h.bbe ? "BBE" : null,
    h.gcand ? "GCAND" : null,
    h.cyq ? "CYQ" : null,
    h.hvn ? "HVN" : null,
    h.squeeze ? "Squeeze" : null,
  ].filter(Boolean);
  return parts.join(" ") || "On";
}

function patchHomily(
  settings: IndicatorSettings,
  onChange: (next: IndicatorSettings) => void,
  patch: Partial<IndicatorSettings["homily"]>,
) {
  onChange({ ...settings, homily: patchHomilySettings(settings.homily, patch) });
}

function HomilyToggle({
  label,
  subtitle,
  on,
  onToggle,
  helpId,
  onHelp,
}: {
  label: string;
  subtitle?: string;
  on: boolean;
  onToggle: (next: boolean) => void;
  helpId: ChartHelpId;
  onHelp: (id: ChartHelpId, target: HTMLElement) => void;
}) {
  return (
    <div className="col-span-2 flex items-center gap-1">
      <button
        type="button"
        aria-pressed={on}
        aria-label={`${on ? "Hide" : "Show"} ${label}`}
        onClick={() => onToggle(!on)}
        className={
          "flex min-w-0 flex-1 items-center justify-between rounded border border-zinc-400 bg-zinc-900 px-2 text-[10px] text-zinc-100 " +
          (subtitle ? "min-h-10 py-1" : "h-7")
        }
      >
        <span className="flex min-w-0 flex-col items-start text-left">
          <span>{label}</span>
          {subtitle ? <span className="text-[9px] leading-3 text-zinc-300">{subtitle}</span> : null}
        </span>
        <span className="shrink-0 pl-2">{on ? "On" : "Off"}</span>
      </button>
      <ChartHelpButton id={helpId} label={label} onToggle={onHelp} />
    </div>
  );
}

function addMaLine(settings: IndicatorSettings, onChange: (next: IndicatorSettings) => void) {
  if (settings.ma.length >= MAX_MA_LINES) return;
  const last = settings.ma[settings.ma.length - 1];
  const period = last ? Math.min(400, last.period + 10) : 20;
  const color = RIBBON_COLORS[settings.ma.length] ?? "#FFFFFF";
  onChange({
    ...settings,
    ma: [...settings.ma, { period, type: "sma", basis: "bar", color, width: 2, visible: true }],
  });
}

function MaLineEditor({
  line,
  value,
  onChange,
  onRemove,
}: {
  line: MaSetting;
  value: string;
  onChange: (patch: Partial<MaSetting>) => void;
  onRemove: () => void;
}) {
  const name = maLineLabel(line);
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-pressed={line.visible}
        aria-label={`${line.visible ? "Hide" : "Show"} ${name}`}
        onClick={() => onChange({ visible: !line.visible })}
        className="h-8 w-10 shrink-0 rounded border border-zinc-400 bg-zinc-900 text-[10px] text-zinc-100"
      >
        {line.visible ? "On" : "Off"}
      </button>
      <select
        aria-label={`${name} type`}
        value={line.type}
        onChange={(event) => onChange({ type: event.target.value as MaType })}
        className="h-8 w-14 shrink-0 rounded border border-zinc-400 bg-zinc-900 px-1 text-xs text-zinc-100"
        style={{ colorScheme: "dark" }}
      >
        <option value="sma">SMA</option>
        <option value="ema">EMA</option>
      </select>
      <select
        aria-label={`${name} basis`}
        value={line.basis}
        onChange={(event) => onChange({ basis: event.target.value as MaBasis })}
        className="h-8 w-16 shrink-0 rounded border border-zinc-400 bg-zinc-900 px-1 text-xs text-zinc-100"
        style={{ colorScheme: "dark" }}
      >
        <option value="day">Days</option>
        <option value="week">Weeks</option>
        <option value="bar">Bars</option>
      </select>
      <input
        type="number"
        aria-label={`${name} length`}
        min={1}
        max={400}
        value={line.period}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange({ period: next });
        }}
        className="h-8 w-14 shrink-0 rounded border border-zinc-400 bg-zinc-900 px-1 text-sm text-zinc-100"
        style={{ colorScheme: "dark" }}
      />
      <input
        type="color"
        aria-label={`${name} color`}
        value={line.color}
        onChange={(event) => onChange({ color: event.target.value })}
        className="h-8 w-9 shrink-0 rounded border border-zinc-400 bg-zinc-900"
        style={{ colorScheme: "dark" }}
      />
      <select
        aria-label={`${name} width`}
        value={line.width}
        onChange={(event) => onChange({ width: Number(event.target.value) as LineWidthSetting })}
        className="h-8 w-12 shrink-0 rounded border border-zinc-400 bg-zinc-900 px-1 text-xs text-zinc-100"
        style={{ colorScheme: "dark" }}
      >
        <option value={1}>1</option>
        <option value={2}>2</option>
        <option value={3}>3</option>
        <option value={4}>4</option>
      </select>
      <span className="min-w-0 flex-1 truncate text-right font-medium tabular-nums text-zinc-100">{value}</span>
      <button type="button" aria-label={`Remove ${name}`} onClick={onRemove} className="h-8 w-7 shrink-0 rounded border border-zinc-400 bg-zinc-900 text-sm text-zinc-100">
        ×
      </button>
    </div>
  );
}

function updateMa(
  settings: IndicatorSettings,
  onChange: (next: IndicatorSettings) => void,
  index: number,
  patch: Partial<IndicatorSettings["ma"][number]>,
) {
  const ma = settings.ma.map((row, i) => (i === index ? { ...row, ...patch } : row));
  onChange({ ...settings, ma });
}

function Row({
  label,
  color,
  value,
  visible,
  gearOpen,
  onEye,
  onGear,
  helpId,
  onHelp,
  onHoverHelp,
  onHoverHelpEnd,
  children,
}: {
  label: string;
  color: string;
  value: string;
  visible: boolean;
  gearOpen: boolean;
  onEye: () => void;
  onGear: () => void;
  helpId?: ChartHelpId;
  onHelp?: (id: ChartHelpId, target: HTMLElement) => void;
  onHoverHelp?: (id: ChartHelpId, target: HTMLElement) => void;
  onHoverHelpEnd?: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      className={visible ? "mb-1" : "mb-1 opacity-60"}
      data-chart-help-hover={helpId && onHoverHelp ? helpId : undefined}
      onMouseEnter={
        helpId && onHoverHelp
          ? (event) => onHoverHelp(helpId, event.currentTarget)
          : undefined
      }
      onMouseLeave={helpId && onHoverHelpEnd ? () => onHoverHelpEnd() : undefined}
    >
      <div className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
        <span className="w-28 shrink-0 text-zinc-300">{label}</span>
        <span className="min-w-0 flex-1 font-medium tabular-nums leading-4" style={{ color }}>
          {value}
        </span>
        {helpId && onHelp ? <ChartHelpButton id={helpId} label={label} onToggle={onHelp} /> : null}
        <button type="button" aria-pressed={visible} aria-label={`${visible ? "Hide" : "Show"} ${label}`} onClick={onEye} className="h-6 w-6 rounded border border-zinc-400 bg-zinc-900 text-[10px] text-zinc-100">
          {visible ? "On" : "Off"}
        </button>
        {children ? (
          <button type="button" aria-expanded={gearOpen} aria-label={`${label} settings`} onClick={onGear} className="h-6 w-6 rounded border border-zinc-400 bg-zinc-900 text-[12px] leading-none text-zinc-100">
            ⚙
          </button>
        ) : null}
      </div>
      {gearOpen && children ? <div className="mt-1 grid grid-cols-2 gap-1 rounded border border-zinc-600 bg-zinc-950 p-2">{children}</div> : null}
    </div>
  );
}

function patchIchimoku(
  settings: IndicatorSettings,
  onChange: (next: IndicatorSettings) => void,
  patch: Partial<IndicatorSettings["ichimoku"]>,
) {
  onChange({ ...settings, ichimoku: { ...settings.ichimoku, ...patch } });
}

function PartField({
  label,
  visible,
  onVisible,
  color,
  onColor,
  width,
  onWidth,
}: {
  label: string;
  visible: boolean;
  onVisible: (visible: boolean) => void;
  color?: string;
  onColor?: (color: string) => void;
  width?: LineWidthSetting;
  onWidth?: (width: LineWidthSetting) => void;
}) {
  return (
    <div className="col-span-2 flex items-center gap-1.5">
      <button
        type="button"
        aria-pressed={visible}
        aria-label={`${visible ? "Hide" : "Show"} ${label}`}
        onClick={() => onVisible(!visible)}
        className="h-7 w-10 shrink-0 rounded border border-zinc-400 bg-zinc-900 text-[10px] text-zinc-100"
      >
        {visible ? "On" : "Off"}
      </button>
      <span className="min-w-0 flex-1 text-[10px] text-zinc-200">{label}</span>
      {color && onColor ? (
        <input
          type="color"
          aria-label={`${label} color`}
          value={color}
          onChange={(event) => onColor(event.target.value)}
          className="h-7 w-9 shrink-0 rounded border border-zinc-400 bg-zinc-900"
          style={{ colorScheme: "dark" }}
        />
      ) : null}
      {width && onWidth ? (
        <select
          aria-label={`${label} width`}
          value={width}
          onChange={(event) => onWidth(Number(event.target.value) as LineWidthSetting)}
          className="h-7 w-12 shrink-0 rounded border border-zinc-400 bg-zinc-900 px-1 text-xs text-zinc-100"
          style={{ colorScheme: "dark" }}
        >
          <option value={1}>1</option>
          <option value={2}>2</option>
          <option value={3}>3</option>
          <option value={4}>4</option>
        </select>
      ) : null}
    </div>
  );
}

function ResetButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Reset ${label} to defaults`}
      onClick={onClick}
      className="col-span-2 h-8 rounded border border-zinc-400 bg-zinc-900 text-xs text-zinc-100"
    >
      Reset to defaults
    </button>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-0.5 text-[10px] text-zinc-300">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
        className="h-8 rounded border border-zinc-400 bg-zinc-900 px-2 text-sm text-zinc-100"
        style={{ colorScheme: "dark" }}
      />
    </label>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-0.5 text-[10px] text-zinc-300">
      {label}
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className="h-8 w-full rounded border border-zinc-400 bg-zinc-900" style={{ colorScheme: "dark" }} />
    </label>
  );
}

function WidthField({ value, onChange }: { value: LineWidthSetting; onChange: (value: LineWidthSetting) => void }) {
  return (
    <label className="flex flex-col gap-0.5 text-[10px] text-zinc-300">
      Width
      <select
        value={value}
        onChange={(event) => onChange(Number(event.target.value) as LineWidthSetting)}
        className="h-8 rounded border border-zinc-400 bg-zinc-900 px-2 text-sm text-zinc-100"
        style={{ colorScheme: "dark" }}
      >
        <option value={1}>1</option>
        <option value={2}>2</option>
        <option value={3}>3</option>
        <option value={4}>4</option>
      </select>
    </label>
  );
}
