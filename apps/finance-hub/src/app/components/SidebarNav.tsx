"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePrivacy } from "@/app/components/PrivacyProvider";
import {
  canonicalizeSidebarHref,
  defaultSidebarNavOrder,
  orderSidebarNavItems,
  sidebarNavOrderLegacyKeys,
  sidebarNavOrderStorageKeyForFlavor,
} from "@/app/lib/sidebarNav";
import type { FlavorId } from "@/lib/flavor";
import { readFlavorCookieClient } from "@/lib/flavorClient";
import { getFlavorConfig } from "@/lib/flavors/registry";
import { usePersistedOrder } from "@/lib/usePersistedOrder";
import {
  COMPANY_NAV_HREF,
  readLastCompanySymbol,
  resolveCompanyNavHref,
  topBookHoldingFromExposure,
} from "@/lib/companyOverview/symbolRail";

type DataMode = "auto" | "schwab";

const NAV_DRAG_HANDLE =
  "flex shrink-0 cursor-grab items-center px-1.5 text-zinc-400 active:cursor-grabbing dark:text-zinc-500";

export function SidebarNav({
  collapsed = false,
  onToggleCollapse,
}: {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mode, setMode] = useState<DataMode>("auto");
  const [avail, setAvail] = useState<{ hasSchwab: boolean }>({ hasSchwab: false });
  const [flavor, setFlavor] = useState<FlavorId>(() => readFlavorCookieClient() ?? "main");
  const [flavorLabel, setFlavorLabel] = useState(() => getFlavorConfig(readFlavorCookieClient() ?? "main").label);
  const [flavorBadgeClass, setFlavorBadgeClass] = useState(
    () => getFlavorConfig(readFlavorCookieClient() ?? "main").accent.badgeClass,
  );
  const [schwabLive, setSchwabLive] = useState<boolean | null>(null);
  const [companyHref, setCompanyHref] = useState(() =>
    resolveCompanyNavHref({
      lastViewed: typeof window === "undefined" ? null : readLastCompanySymbol(window.localStorage),
    }),
  );
  const privacy = usePrivacy();
  const defaultOrder = useMemo(() => defaultSidebarNavOrder(flavor), [flavor]);
  const storageKey = useMemo(() => sidebarNavOrderStorageKeyForFlavor(flavor), [flavor]);
  const legacyKeys = useMemo(() => sidebarNavOrderLegacyKeys(flavor), [flavor]);
  const { order, reorderById } = usePersistedOrder(storageKey, defaultOrder, legacyKeys, canonicalizeSidebarHref);
  const orderedItems = useMemo(() => orderSidebarNavItems(order, flavor), [order, flavor]);

  const onDragStart = useCallback((e: React.DragEvent, href: string) => {
    e.dataTransfer.setData("text/plain", href);
    e.dataTransfer.effectAllowed = "move";
  }, []);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent, targetHref: string) => {
      e.preventDefault();
      const sourceHref = e.dataTransfer.getData("text/plain");
      if (!sourceHref || sourceHref === targetHref) return;
      reorderById(sourceHref, targetHref);
    },
    [reorderById],
  );

  const modeLabel = useMemo(() => {
    if (mode === "schwab") return "REAL";
    return "AUTO";
  }, [mode]);

  useEffect(() => {
    void (async () => {
      try {
        const [modeResp, flavorResp, schwabResp] = await Promise.all([
          fetch("/api/data-mode", { cache: "no-store" }),
          fetch("/api/flavor", { cache: "no-store" }),
          fetch("/api/schwab/status", { cache: "no-store" }),
        ]);
        const modeJson = (await modeResp.json()) as {
          ok: boolean;
          mode?: DataMode;
          availability?: { hasSchwab: boolean };
        };
        if (modeJson.ok) {
          if (modeJson.mode) setMode(modeJson.mode);
          if (modeJson.availability) setAvail(modeJson.availability);
        }
        const flavorJson = (await flavorResp.json()) as {
          ok: boolean;
          flavor?: FlavorId | null;
          flavors?: Array<{ id: FlavorId; label: string; badgeClass?: string }>;
        };
        if (flavorJson.ok && flavorJson.flavor) {
          setFlavor(flavorJson.flavor);
          const match = flavorJson.flavors?.find((f) => f.id === flavorJson.flavor);
          const config = getFlavorConfig(flavorJson.flavor);
          setFlavorLabel(match?.label ?? config.label);
          setFlavorBadgeClass(match?.badgeClass ?? config.accent.badgeClass);
        }
        const schwabJson = (await schwabResp.json()) as { ok?: boolean; connected?: boolean };
        setSchwabLive(schwabJson.ok === true && schwabJson.connected === true);
      } catch {
        // ignore
      }
    })();
  }, []);

  useEffect(() => {
    const lastViewed = readLastCompanySymbol(window.localStorage);
    if (lastViewed) {
      setCompanyHref(resolveCompanyNavHref({ lastViewed }));
      return;
    }
    let cancel = false;
    void fetch("/api/exposure", { cache: "no-store" })
      .then((response) => response.json() as Promise<{ ok?: boolean; exposure?: Array<{ underlyingSymbol: string; spotMarketValue: number; syntheticMarketValue: number }> }>)
      .then((body) => {
        if (cancel) return;
        const top = body.ok ? topBookHoldingFromExposure(body.exposure ?? []) : null;
        setCompanyHref(resolveCompanyNavHref({ lastViewed: null, topBookHolding: top }));
      })
      .catch(() => {
        if (!cancel) setCompanyHref(resolveCompanyNavHref({}));
      });
    return () => {
      cancel = true;
    };
  }, [pathname]);

  async function setDataMode(next: DataMode) {
    setMode(next);
    try {
      await fetch("/api/data-mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: next }),
      });
    } finally {
      window.location.reload();
    }
  }

  if (collapsed) return null;

  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto border-r border-zinc-300 bg-white/70 p-5 backdrop-blur dark:border-white/20 dark:bg-black/40 md:block">
      <div className="px-1 py-1">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[15px] font-semibold tracking-tight">Financial Bridge</div>
          <div className="flex shrink-0 items-center gap-1.5">
            {schwabLive != null ? (
              <span
                className={
                  "inline-block h-2 w-2 shrink-0 rounded-full " +
                  (schwabLive ? "bg-emerald-500" : "bg-red-500")
                }
                title={schwabLive ? "Schwab connected" : "Schwab not connected"}
                aria-label={schwabLive ? "Schwab connected" : "Schwab not connected"}
              />
            ) : null}
            <div
              className={"rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide " + flavorBadgeClass}
              title="Active flavor"
            >
              {flavorLabel}
            </div>
            <div
              className={
                "rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide " +
                (modeLabel === "REAL"
                  ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200"
                  : "bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-300")
              }
              title="Data mode for the dashboard"
            >
              {modeLabel}
            </div>
            {onToggleCollapse ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-expanded={true}
                aria-label="Collapse sidebar"
                className="rounded-md px-1.5 py-0.5 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-white/10"
                title="Collapse sidebar"
              >
                «
              </button>
            ) : null}
          </div>
        </div>
        <div className="mt-1 text-[13px] leading-snug text-zinc-600 dark:text-zinc-400">Local-first</div>
      </div>

      <div className="mt-5 rounded-xl border border-zinc-300 bg-white/70 p-3 dark:border-white/20 dark:bg-black/30">
        <div className="px-0.5 text-xs font-semibold tracking-wide text-zinc-700 dark:text-zinc-300">Data source</div>
        <div className="mt-3 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void setDataMode("schwab")}
            disabled={!avail.hasSchwab}
            className={
              "w-full rounded-lg px-2.5 py-2 text-[13px] font-semibold transition " +
              (mode === "schwab"
                ? "bg-zinc-950 text-white dark:bg-white dark:text-black"
                : "border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50 disabled:opacity-40 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5")
            }
            title={!avail.hasSchwab ? "Run Schwab sync in Connections first" : "Schwab-synced accounts plus external/manual accounts"}
          >
            Schwab
          </button>
          <button
            type="button"
            onClick={() => void setDataMode("auto")}
            className={
              "w-full rounded-lg px-2.5 py-2 text-[13px] font-semibold transition " +
              (mode === "auto"
                ? "bg-zinc-950 text-white dark:bg-white dark:text-black"
                : "border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5")
            }
            title="All synced accounts (Schwab, external/manual, and any other connections)"
          >
            Auto (latest)
          </button>
        </div>
      </div>
      <nav className="mt-5 flex flex-col gap-1.5" aria-label="Main navigation">
        {orderedItems.map((item) => {
          const active = item.prefix ? pathname.startsWith(item.prefix) : pathname === item.href;
          const href = item.href === COMPANY_NAV_HREF ? companyHref : item.href;
          return (
            <div
              key={item.href}
              className="flex items-stretch rounded-lg"
              onDragOver={onDragOver}
              onDrop={(e) => onDrop(e, item.href)}
            >
              <div
                draggable
                onDragStart={(e) => onDragStart(e, item.href)}
                className={NAV_DRAG_HANDLE}
                title="Drag to reorder"
                aria-label={`Drag to reorder ${item.label}`}
              >
                ⠿
              </div>
              <Link
                href={href}
                title={item.label}
                className={
                  "min-w-0 flex-1 truncate whitespace-nowrap rounded-lg px-2 py-2.5 text-[15px] font-medium transition-colors " +
                  (active
                    ? "bg-zinc-950 text-white dark:bg-white dark:text-black"
                    : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-white/10")
                }
              >
                {item.label}
              </Link>
            </div>
          );
        })}
      </nav>

      <div className="mt-6 rounded-xl border border-zinc-300 bg-white/70 p-3 dark:border-white/20 dark:bg-black/30">
        <div className="px-0.5 text-xs font-semibold tracking-wide text-zinc-700 dark:text-zinc-300">Flavor</div>
        <button
          type="button"
          onClick={() => router.push("/connections")}
          className="mt-3 w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[13px] font-semibold text-zinc-900 hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5"
          title="Switch flavor on Connections"
        >
          Switch flavor…
        </button>
      </div>

      <div className="mt-6 rounded-xl border border-zinc-300 bg-white/70 p-3 dark:border-white/20 dark:bg-black/30">
        <div className="px-0.5 text-xs font-semibold tracking-wide text-zinc-700 dark:text-zinc-300">Privacy</div>
        <button
          type="button"
          onClick={() => privacy.toggle()}
          className={
            "mt-3 w-full rounded-lg px-2.5 py-2 text-[13px] font-semibold transition " +
            (privacy.masked
              ? "bg-zinc-950 text-white dark:bg-white dark:text-black"
              : "border border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-50 dark:border-white/20 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:bg-white/5")
          }
          title="Mask dollar values on screen"
        >
          {privacy.masked ? "Privacy on (mask $)" : "Privacy off"}
        </button>
      </div>
    </aside>
  );
}
