"use client";

import Link from "next/link";

import { COMPANY_CARD } from "@/app/components/company/companyUi";
import { buildCompareGrid, type CompareColumnInput } from "@/lib/companyOverview/compareMetrics";
import { companyPageHref } from "@/lib/companyOverview/symbolRail";

export function CompareMetricsGrid({ columns }: { columns: CompareColumnInput[] }) {
  if (columns.length < 2) {
    return (
      <div className={COMPANY_CARD}>
        <div className="text-sm font-semibold text-zinc-50">Side-by-side metrics</div>
        <p className="mt-2 text-sm text-zinc-300">Add a second ticker to compare fundamentals, returns, and consensus.</p>
      </div>
    );
  }

  const grid = buildCompareGrid(columns);
  const groups = [...new Set(grid.map((row) => row.def.group))];

  return (
    <div className={COMPANY_CARD + " overflow-x-auto"}>
      <div className="text-sm font-semibold text-zinc-50">Side-by-side metrics</div>
      <p className="mt-1 text-sm text-zinc-300">A dash means the figure is unavailable. Best-in-group highlights skip blanks.</p>
      <table className="mt-3 w-full min-w-[36rem] text-left text-sm">
        <thead>
          <tr>
            <th className="py-2 pr-3 text-xs font-medium text-zinc-300">Metric</th>
            {columns.map((column) => (
              <th key={column.symbol} className="py-2 pr-3 font-mono text-sm">
                <Link href={companyPageHref(column.symbol)} className="text-cyan-300 hover:underline">
                  {column.symbol}
                </Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((group) => (
            <FragmentGroup key={group} group={group} grid={grid} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FragmentGroup({
  group,
  grid,
}: {
  group: string;
  grid: ReturnType<typeof buildCompareGrid>;
}) {
  return (
    <>
      <tr>
        <td colSpan={8} className="border-t border-zinc-700 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-300">
          {group}
        </td>
      </tr>
      {grid
        .filter((row) => row.def.group === group)
        .map((row) => (
          <tr key={row.def.id} className="border-t border-zinc-800">
            <td className="py-1.5 pr-3 text-zinc-300">
              {row.def.label}
              {row.def.id === "impliedFcf" ? <span className="ml-1 text-[10px] text-amber-200">modeled</span> : null}
            </td>
            {row.cells.map((cell, index) => (
              <td
                key={`${row.def.id}-${index}`}
                className={
                  "py-1.5 pr-3 tabular-nums " + (cell.best ? "rounded bg-emerald-500/15 font-semibold text-emerald-200" : "text-zinc-100")
                }
              >
                {cell.display}
                {cell.badge ? <span className="ml-1 text-[10px] text-zinc-300">{cell.badge}</span> : null}
              </td>
            ))}
          </tr>
        ))}
    </>
  );
}
