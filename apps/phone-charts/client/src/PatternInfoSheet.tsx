import { createPortal } from "react-dom";

import { patternHelpCard } from "@/lib/charts/patternHelp";
import type { ChartPattern } from "@/lib/charts/patterns";

export function PatternInfoSheet({ pattern, onClose }: { pattern: ChartPattern; onClose: () => void }) {
  const card = patternHelpCard(pattern);
  const forming = card.status !== "Triggered";
  const status = pattern.invalidatedAfter ? "Broke Inv" : pattern.targetReached ? "Target Hit" : card.status;
  return createPortal(
    <div className="pattern-info-back" data-testid="pattern-info-back" onClick={onClose}>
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
            <div className="pattern-info-fit">Pattern Fit {card.fit}</div>
          </div>
          <div className="pattern-info-head-actions">
            <span className={forming ? "pattern-info-status forming" : "pattern-info-status triggered"}>{status}</span>
            <button type="button" className="pattern-info-close" data-testid="pattern-info-close" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <div className="pattern-info-body">
          {card.historical ? <p className="pattern-info-historical">{card.historical}</p> : null}
          <section>
            <h3>Why it drew this</h3>
            <p>{card.why}</p>
          </section>
          <section>
            <h3>What it expects</h3>
            <p>{card.expects}</p>
          </section>
          <section>
            <h3>Reliability / Pattern Fit</h3>
            <p>{card.reliability}</p>
          </section>
          <p className="pattern-info-note">{card.fitNote}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
