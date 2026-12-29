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
import { getFlavorConfig, SIDEBAR_NAV_GROUPS } from "@/lib/flavors/registry";
import { usePersistedOrder } from "@/lib/usePersistedOrder";
import {
  COMPANY_NAV_HREF,
  readLastCompanySymbol,
  resolveCompanyNavHref,
  topBookHoldingFromExposure,
} from "@/lib/companyOverview/symbolRail";

type DataMode = "auto" | "schwab";

const NAV_DRAG_HANDLE =
  "flex shrink-0 cursor-grab items-center px-1.5 text-zinc-400 active:cursor-grabbing dark:text-zinc-300";

export function SidebarNav({
  collapsed = false,
  onToggleCollapse,
  variant = "desktop",
  onNavigate,
}: {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  variant?: "desktop" | "drawer";
  onNavigate?: () => void;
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
    if (mode === "schwab") return "Schwab";
    return "Auto";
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

  if (collapsed && variant === "desktop") return null;

  const grouped = SIDEBAR_NAV_GROUPS.map((group) => ({
    ...group,
    items: orderedItems.filter((item) => (item.group ?? "research") === group.id),
  })).filter((group) => group.items.length > 0);

  const shellClass =
    variant === "drawer"
      ? "flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-zinc-400 bg-zinc-950 p-5 text-zinc-50"
      : "sticky top-0 hidden h-dvh w-64 shrink-0 overflow-y-auto border-r border-zinc-300 bg-white/70 p-5 backdrop-blur dark:border-white/20 dark:bg-black/40 md:block";

  return (
    <aside className={shellClass}>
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
            {onToggleCollapse && variant === "desktop" ? (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-expanded={true}
                aria-label="Collapse sidebar"
                className="rounded-md px-1.5 py-0.5 text-sm text-zinc-500 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-white/10"
                title="Collapse sidebar"
              >
                «
              </button>
            ) : null}
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void setDataMode(mode === "schwab" ? "auto" : "schwab")}
            disabled={mode !== "schwab" && !avail.hasSchwab}
            className={
              "rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide " +
              (modeLabel === "Schwab"
                ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200"
                : "bg-zinc-100 text-zinc-700 dark:bg-white/10 dark:text-zinc-200")
            }
            title={
              !avail.hasSchwab
                ? "Run Schwab sync in Connections first"
                : "Toggle data source: Schwab vs Auto. Full controls live on Connections."
            }
          >
            {modeLabel}
          </button>
          <Link
            href="/connections"
            onClick={onNavigate}
            className="text-[11px] font-medium text-zinc-600 underline-offset-2 hover:underline dark:text-zinc-300"
          >
            Connections
          </Link>
        </div>
      </div>

      <nav className="mt-5 flex flex-col gap-4" aria-label="Main navigation">
        {grouped.map((group) => (
          <div key={group.id}>
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-300">
              {group.label}
            </div>
            <div className="flex flex-col gap-1">
              {group.items.map((item) => {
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
                      onClick={onNavigate}
                      className={
                        "min-w-0 flex-1 truncate whitespace-nowrap rounded-lg px-2 py-2 text-[15px] font-medium transition-colors " +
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
            </div>
          </div>
        ))}
      </nav>

      <div className="mt-6 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            router.push("/connections");
          }}
          className="w-full rounded-lg border border-zinc-400 bg-zinc-950 px-2.5 py-2 text-[13px] font-semibold text-zinc-100 hover:bg-zinc-900"
          title="Switch flavor on Connections"
        >
          Switch flavor…
        </button>
        <button
          type="button"
          onClick={() => privacy.toggle()}
          className={
            "w-full rounded-lg px-2.5 py-2 text-[13px] font-semibold transition " +
            (privacy.masked
              ? "bg-zinc-950 text-white dark:bg-white dark:text-black"
              : "border border-zinc-400 bg-zinc-950 text-zinc-100 hover:bg-zinc-900")
          }
          title="Mask dollar values on screen"
        >
          {privacy.masked ? "Privacy on (mask $)" : "Privacy off"}
        </button>
      </div>
    </aside>
  );
}
