import { useRef } from "react";
import { createPortal } from "react-dom";

import { patternHelpCard } from "@/lib/charts/patternHelp";
import type { ChartPattern } from "@/lib/charts/patterns";
import { patternSheetBackdropCloses } from "./patternHold";

export function PatternInfoSheet({
  pattern,
  muted = false,
  onToggleMute,
  onClose,
}: {
  pattern: ChartPattern;
  muted?: boolean;
  onToggleMute?: () => void;
  onClose: () => void;
}) {
  const card = patternHelpCard(pattern);
  const forming = card.status !== "Triggered";
  const status = pattern.invalidatedAfter ? "Broke Inv" : pattern.targetReached ? "Target Hit" : card.status;
  const openedAt = useRef(Date.now());
  const downOnBackdrop = useRef(false);
  return createPortal(
    <div
      className="pattern-info-back"
      data-testid="pattern-info-back"
      onPointerDown={(event) => {
        downOnBackdrop.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        if (
          !patternSheetBackdropCloses({
            downOnBackdrop: downOnBackdrop.current,
            openedAt: openedAt.current,
            now: Date.now(),
          })
        ) {
          return;
        }
        onClose();
      }}
    >
      <div
        className="pattern-info-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pattern-info-title"
        data-testid="pattern-info-sheet"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="pattern-info-head">
          <div>
            <h2 id="pattern-info-title">{card.title}</h2>
            <div className="pattern-info-fit">Shape Fit {card.fit}</div>
          </div>
          <div className="pattern-info-head-actions">
            <span className={forming ? "pattern-info-status forming" : "pattern-info-status triggered"}>{status}</span>
            {onToggleMute ? (
              <button type="button" className="pattern-info-mute" data-testid="pattern-info-mute" onClick={onToggleMute}>
                {muted ? "Unmute" : "Mute"}
              </button>
            ) : null}
            <button type="button" className="pattern-info-close" data-testid="pattern-info-close" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="pattern-info-body">
          {card.historical ? <p className="pattern-info-historical">{card.historical}</p> : null}
          {card.callouts.length > 0 ? (
            <section>
              <h3>Pivot callouts</h3>
              <ul>
                {card.callouts.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ) : null}
          {card.shapeFlags.length > 0 ? (
            <section>
              <h3>Shape flags</h3>
              <ul>
                {card.shapeFlags.map((flag) => (
                  <li key={flag}>{flag}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <section>
            <h3>Why it drew this</h3>
            <p>{card.why}</p>
          </section>
          <section>
            <h3>What it expects</h3>
            <p>{card.expects}</p>
          </section>
          <section>
            <h3>Reliability / Shape Fit</h3>
            <p>{card.reliability}</p>
          </section>
          <p className="pattern-info-note">{card.fitNote}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
