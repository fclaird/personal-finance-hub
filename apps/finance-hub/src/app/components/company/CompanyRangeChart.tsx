"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { COMPANY_CARD } from "@/app/components/company/companyUi";
import { formatRangeReturn } from "@/lib/companyOverview/format";
import {
  RANGE_KEYS,
  rangeReturnPct,
  sliceBarsForRange,
  type PriceBar,
  type RangeKey,
} from "@/lib/companyOverview/rangeReturns";
import { posNegClass } from "@/lib/terminal/colors";

export function CompanyRangeChart({
  bars,
  range,
  onRangeChange,
}: {
  bars: PriceBar[];
  range: RangeKey;
  onRangeChange: (range: RangeKey) => void;
}) {
  const slice = useMemo(() => sliceBarsForRange(bars, range), [bars, range]);
  const ret = useMemo(() => rangeReturnPct(bars, range), [bars, range]);
  const up = ret == null ? true : ret >= 0;
  const stroke = up ? "#22c55e" : "#f43f5e";
  const fill = up ? "rgba(34,197,94,0.28)" : "rgba(244,63,94,0.28)";

  return (
    <div className={COMPANY_CARD}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="text-sm font-semibold text-zinc-50">Range return</div>
        <div className={"text-sm font-semibold tabular-nums " + posNegClass(ret)}>{formatRangeReturn(ret)}</div>
      </div>
      {slice.length < 2 ? (
        <p className="mt-4 text-sm text-zinc-300">Not enough price history for this range.</p>
      ) : (
        <div className="mt-3 h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={256} initialDimension={{ width: 480, height: 256 }}>
            <AreaChart data={slice}>
              <CartesianGrid stroke="rgba(212,212,216,0.18)" strokeDasharray="3 3" />
              <XAxis dataKey="date" tick={{ fill: "#e4e4e7", fontSize: 11 }} minTickGap={28} />
              <YAxis
                domain={["auto", "auto"]}
                tick={{ fill: "#e4e4e7", fontSize: 11 }}
                tickFormatter={(v) => Number(v).toFixed(0)}
                width={48}
              />
              <Tooltip
                contentStyle={{ background: "#09090b", border: "1px solid #a1a1aa", color: "#f4f4f5" }}
                labelStyle={{ color: "#e4e4e7" }}
                formatter={(value) => [Number(value).toFixed(2), "Price"]}
                labelFormatter={(label) => String(label)}
              />
              <Area type="monotone" dataKey="close" stroke={stroke} strokeWidth={2.5} fill={fill} dot={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
        {RANGE_KEYS.map((key) => {
          const value = rangeReturnPct(bars, key);
          const active = key === range;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onRangeChange(key)}
              className={
                "rounded-lg border px-2 py-2 text-left " +
                (active ? "border-zinc-200 bg-zinc-800" : "border-zinc-500 bg-zinc-900 hover:bg-zinc-800")
              }
            >
              <div className="text-[11px] font-semibold text-zinc-300">{key}</div>
              <div className={"mt-0.5 text-sm font-semibold tabular-nums " + posNegClass(value)}>
                {formatRangeReturn(value)}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
