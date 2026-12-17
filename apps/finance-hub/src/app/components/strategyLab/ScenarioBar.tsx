"use client";

import { useEffect, useState } from "react";

import type { OptionChain } from "@/lib/optionChain/chain";
import { entryTableCsv, evaluationCubeCsv } from "@/lib/strategyLab/exportCsv";
import type { LabEvaluation, LabScenario } from "@/lib/strategyLab/lab";
import { labControl, labLabel } from "@/lib/strategyLab/palette";
import { compactQuotes, provenanceFromChain } from "@/lib/strategyLab/snapshots";
import {
  parseScenario,
  readLibrary,
  upsertScenario,
  writeLibrary,
  type NamedScenario,
} from "@/lib/strategyLab/scenarioStore";

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ScenarioBar({
  lab,
  symbol,
  chain,
  evaluation,
  onRestore,
}: {
  lab: LabScenario | null;
  symbol: string;
  chain: OptionChain | null;
  evaluation: LabEvaluation | null;
  onRestore: (scenario: LabScenario) => void | boolean | Promise<void | boolean>;
}) {
  const [library, setLibrary] = useState<NamedScenario[]>([]);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<{ id: string; summary: string }[]>([]);
  const [snapshotId, setSnapshotId] = useState("");
  const listedSnapshots = symbol.trim() ? snapshots : [];

  useEffect(() => {
    const sym = symbol.trim();
    if (!sym) return;
    let cancelled = false;
    void fetch(`/api/strategy-lab/snapshots?symbol=${encodeURIComponent(sym)}`, { cache: "no-store" })
      .then((resp) => resp.json())
      .then((body: { ok?: boolean; snapshots?: { id: string; summary: string }[] }) => {
        if (!cancelled && body.ok) setSnapshots(body.snapshots ?? []);
      })
      .catch(() => {
        if (!cancelled) setSnapshots([]);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, note]);

  useEffect(() => {
    setLibrary(readLibrary(window.localStorage));
  }, [symbol]);

  function persist(next: readonly NamedScenario[]) {
    writeLibrary(window.localStorage, next);
    setLibrary(readLibrary(window.localStorage));
  }

  return (
    <section className="box-border flex min-w-0 max-w-full flex-wrap items-end gap-2 rounded-xl border border-zinc-600 bg-zinc-950 p-3 text-zinc-100">
      <label className={labLabel}>
        Scenario name
        <input
          aria-label="Scenario name"
          value={name}
          maxLength={40}
          onChange={(event) => setName(event.target.value)}
          className={`mt-1 block w-40 px-2 py-1.5 text-sm ${labControl}`}
        />
      </label>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        onClick={() => {
          if (!lab) {
            setNote("Open an underlying before saving a scenario.");
            return;
          }
          const parsed = parseScenario(JSON.parse(JSON.stringify(lab)) as unknown);
          if (!parsed) {
            setNote("This scenario could not be saved.");
            return;
          }
          const next = upsertScenario(library, name, parsed, new Date().toISOString());
          if (!next) {
            setNote("Name it in 1 to 40 characters.");
            return;
          }
          persist(next);
          setSelected(name.trim());
          setNote(`Saved ${name.trim()}.`);
        }}
      >
        Save scenario
      </button>
      <label className={labLabel}>
        Saved
        <select
          aria-label="Saved scenarios"
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          className={`mt-1 block max-w-48 px-2 py-1.5 text-sm ${labControl}`}
        >
          <option value="">Choose</option>
          {library.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        onClick={() => {
          const item = library.find((row) => row.name === selected);
          if (!item) {
            setNote("Choose a saved scenario.");
            return;
          }
          const parsed = parseScenario(JSON.parse(JSON.stringify(item.scenario)) as unknown);
          if (!parsed) {
            setNote("That save could not be read.");
            return;
          }
          setNote(`Loading ${parsed.symbol}…`);
          void Promise.resolve(onRestore(parsed)).then((ok) => {
            setNote(ok === false ? `Could not load ${parsed.symbol}.` : `Restored ${item.name}.`);
          });
        }}
      >
        Restore
      </button>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        onClick={() => {
          if (!selected) return;
          persist(library.filter((item) => item.name !== selected));
          setSelected("");
          setNote(`Deleted ${selected}.`);
        }}
      >
        Delete
      </button>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        disabled={!evaluation}
        onClick={() => {
          if (!evaluation) return;
          downloadCsv(`${symbol.toLowerCase()}-strategy-lab-cube.csv`, evaluationCubeCsv(evaluation));
        }}
      >
        Export P&L cube
      </button>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        disabled={!evaluation}
        onClick={() => {
          if (!evaluation) return;
          downloadCsv(`${symbol.toLowerCase()}-strategy-lab-entry.csv`, entryTableCsv(evaluation));
        }}
      >
        Export entry table
      </button>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        disabled={!lab || !chain}
        onClick={() => {
          if (!lab || !chain) return;
          void fetch("/api/strategy-lab/snapshots", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              scenario: lab,
              quotes: compactQuotes(chain, lab),
              provenance: provenanceFromChain(chain),
            }),
          })
            .then((resp) => resp.json())
            .then((body: { ok?: boolean; error?: string; snapshot?: { id: string } }) => {
              if (!body.ok || !body.snapshot) {
                setNote(body.error ?? "Snapshot was not saved.");
                return;
              }
              setSnapshotId(body.snapshot.id);
              setNote(`Saved snapshot ${body.snapshot.id}.`);
            })
            .catch(() => setNote("Snapshot was not saved."));
        }}
      >
        Save snapshot
      </button>
      <label className={labLabel}>
        Snapshots
        <select
          aria-label="Saved snapshots"
          value={snapshotId}
          onChange={(event) => setSnapshotId(event.target.value)}
          className={`mt-1 block max-w-56 px-2 py-1.5 text-sm ${labControl}`}
        >
          <option value="">Choose</option>
          {listedSnapshots.map((item) => (
            <option key={item.id} value={item.id}>
              {item.summary}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={`px-3 py-1.5 text-xs font-semibold ${labControl}`}
        onClick={() => {
          if (!snapshotId) {
            setNote("Choose a snapshot.");
            return;
          }
          void fetch(`/api/strategy-lab/snapshots?id=${encodeURIComponent(snapshotId)}`, { cache: "no-store" })
            .then((resp) => resp.json())
            .then((body: { ok?: boolean; error?: string; snapshot?: { scenario: unknown; symbol: string } }) => {
              if (!body.ok || !body.snapshot) {
                setNote(body.error ?? "That snapshot could not be read.");
                return;
              }
              const parsed = parseScenario(body.snapshot.scenario);
              if (!parsed) {
                setNote("That snapshot could not be read.");
                return;
              }
              setNote(`Loading ${parsed.symbol}…`);
              void Promise.resolve(onRestore(parsed)).then((ok) => {
                setNote(ok === false ? `Could not load ${parsed.symbol}.` : `Loaded snapshot ${snapshotId}.`);
              });
            })
            .catch(() => setNote("That snapshot could not be read."));
        }}
      >
        Load snapshot
      </button>
      <p className="pb-1 text-[11px] text-zinc-300">
        Named scenarios stay in this browser. A bad save is ignored and is not applied.
        {note ? ` ${note}` : ""}
      </p>
    </section>
  );
}
