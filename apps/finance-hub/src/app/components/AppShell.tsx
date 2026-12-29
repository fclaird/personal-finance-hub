"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { LiveStatusBanner } from "@/app/components/LiveStatusBanner";
import { SidebarNav } from "@/app/components/SidebarNav";
import { readSidebarCollapsed, writeSidebarCollapsed } from "@/app/lib/sidebarNav";

export function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setCollapsed(readSidebarCollapsed());
  }, []);

  const toggleCollapse = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      writeSidebarCollapsed(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setMobileOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  return (
    <div className="relative flex h-dvh overflow-hidden print:block print:h-auto print:overflow-visible">
      {!collapsed ? (
        <div className="print:hidden">
          <SidebarNav collapsed={false} onToggleCollapse={toggleCollapse} />
        </div>
      ) : null}
      {collapsed ? (
        <button
          type="button"
          onClick={toggleCollapse}
          aria-expanded={false}
          aria-label="Expand sidebar"
          className="print:hidden fixed left-0 top-1/2 z-40 hidden -translate-y-1/2 rounded-r-lg border border-l-0 border-zinc-400 bg-zinc-950/90 px-1.5 py-4 text-sm font-semibold text-zinc-200 shadow-sm backdrop-blur hover:bg-zinc-900 md:block"
          title="Expand sidebar"
        >
          »
        </button>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="print:hidden flex items-center justify-between gap-3 border-b border-zinc-400 bg-zinc-950 px-3 py-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            className="rounded-md border border-zinc-400 bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-zinc-50"
          >
            Menu
          </button>
          <div className="text-sm font-semibold tracking-tight text-zinc-50">Financial Bridge</div>
          <span className="w-14" aria-hidden />
        </header>

        {mobileOpen ? (
          <div className="print:hidden fixed inset-0 z-50 md:hidden" id="mobile-nav-drawer">
            <button
              type="button"
              className="absolute inset-0 bg-black/70"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
            />
            <div className="relative z-10 h-full">
              <SidebarNav variant="drawer" onNavigate={() => setMobileOpen(false)} />
            </div>
          </div>
        ) : null}

        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto print:h-auto print:overflow-visible">
          <LiveStatusBanner />
          {children}
        </main>
      </div>
    </div>
  );
}
