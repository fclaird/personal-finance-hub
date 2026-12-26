import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { scrubGestureWins, tickerSwipeStep } from "./phoneGestures";
import { SCRUB_HOLD_MS, scrubIndex, scrubMoved } from "./scrubWheel";

export type ScrubOption = { id: string; label: string; detail?: string };

export function ScrubPill({
  label,
  options,
  value,
  testId,
  onCommit,
  onTap,
  onHorizontalStep,
  wheelPlacement = "down",
}: {
  label: string;
  options: readonly ScrubOption[];
  value: string;
  testId: string;
  onCommit: (id: string) => void;
  onTap: () => void;
  onHorizontalStep?: (step: -1 | 1) => void;
  wheelPlacement?: "down" | "up";
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [wheelBox, setWheelBox] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const activeRef = useRef(0);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipTap = useRef(false);
  const start = useRef<{
    x: number;
    y: number;
    index: number;
    scrubbing: boolean;
    swiped: boolean;
    dx: number;
    dy: number;
  } | null>(null);

  function clearHold() {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  }

  function indexOfValue() {
    const index = options.findIndex((item) => item.id === value);
    return index >= 0 ? index : 0;
  }

  function beginScrub() {
    const current = start.current;
    if (!current || current.scrubbing || current.swiped) return;
    current.scrubbing = true;
    activeRef.current = current.index;
    setActive(current.index);
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      setWheelBox(
        wheelPlacement === "up"
          ? { left: rect.left, bottom: window.innerHeight - rect.top + 6 }
          : { left: rect.left, top: rect.bottom + 6 },
      );
    }
    setOpen(true);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || options.length === 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const index = indexOfValue();
    skipTap.current = false;
    start.current = { x: event.clientX, y: event.clientY, index, scrubbing: false, swiped: false, dx: 0, dy: 0 };
    clearHold();
    hold.current = setTimeout(() => beginScrub(), SCRUB_HOLD_MS);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = start.current;
    if (!current) return;
    const deltaY = event.clientY - current.y;
    const deltaX = event.clientX - current.x;
    current.dx = deltaX;
    current.dy = deltaY;
    if (!current.scrubbing && onHorizontalStep && Math.abs(deltaX) > 8 && Math.abs(deltaX) > Math.abs(deltaY)) {
      clearHold();
      if (tickerSwipeStep(deltaX, deltaY) !== 0) current.swiped = true;
      return;
    }
    if (!current.scrubbing && scrubMoved(deltaY) && scrubGestureWins(deltaX, deltaY)) {
      clearHold();
      beginScrub();
    }
    if (!current.scrubbing) return;
    const next = scrubIndex({ startIndex: current.index, deltaY, count: options.length });
    if (activeRef.current !== next) {
      try {
        navigator.vibrate?.(6);
      } catch {
        // Some browsers reject vibrate outside a gesture.
      }
    }
    activeRef.current = next;
    setActive(next);
  }

  function finish(commit: boolean) {
    const current = start.current;
    clearHold();
    start.current = null;
    if (!current) return;
    if (current.scrubbing) {
      const choice = options[activeRef.current] ?? options[current.index];
      setOpen(false);
      skipTap.current = true;
      if (commit && choice) onCommit(choice.id);
      return;
    }
    if (commit && onHorizontalStep) {
      const step = tickerSwipeStep(current.dx, current.dy);
      if (step !== 0) {
        skipTap.current = true;
        try {
          navigator.vibrate?.(6);
        } catch {
          // Some browsers reject vibrate outside a gesture.
        }
        onHorizontalStep(step);
        return;
      }
    }
  }

  return (
    <span className="scrub-anchor">
      <button
        ref={buttonRef}
        type="button"
        className="bubble"
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={open}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => finish(true)}
        onPointerCancel={() => finish(false)}
        onClick={(event) => {
          event.preventDefault();
          if (skipTap.current) {
            skipTap.current = false;
            return;
          }
          onTap();
        }}
      >
        {label}
      </button>
      {open ? (
        <div
          className={wheelPlacement === "up" ? "scrub-wheel up" : "scrub-wheel"}
          role="listbox"
          data-testid={`${testId}-wheel`}
          aria-label={label}
          style={
            wheelBox
              ? {
                  position: "fixed",
                  left: wheelBox.left,
                  top: wheelBox.top,
                  bottom: wheelBox.bottom,
                }
              : undefined
          }
        >
          {options.map((item, index) => (
            <div key={item.id} className={index === active ? "scrub-option on" : "scrub-option"} role="option" aria-selected={index === active}>
              <span>{item.label}</span>
              {item.detail ? <span className="meta">{item.detail}</span> : null}
            </div>
          ))}
        </div>
      ) : null}
    </span>
  );
}
