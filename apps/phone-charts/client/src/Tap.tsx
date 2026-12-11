import { useEffect, useRef, type ReactNode } from "react";

/** iOS Safari has no Vibration API. A real tap on a switch is the haptic that still works. */
export function wantsIosSwitch(ua: string, hasVibrate: boolean, platform = "", maxTouchPoints = 0): boolean {
  if (hasVibrate) return false;
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return platform === "MacIntel" && maxTouchPoints > 1;
}

function buzz() {
  try {
    navigator.vibrate?.(10);
  } catch {
    // Android may reject a vibrate call outside a gesture.
  }
}

export function Tap({
  pressed,
  testId,
  onClick,
  children,
}: {
  pressed?: boolean;
  testId?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const ios =
    typeof navigator !== "undefined" &&
    wantsIosSwitch(navigator.userAgent, typeof navigator.vibrate === "function", navigator.platform, navigator.maxTouchPoints);

  useEffect(() => {
    inputRef.current?.setAttribute("switch", "");
  }, [ios]);

  return (
    <button
      type="button"
      className="tap"
      aria-pressed={pressed}
      data-testid={testId}
      onClick={
        ios
          ? undefined
          : () => {
              buzz();
              onClick();
            }
      }
    >
      {children}
      {ios ? (
        <label className="tap-hit" aria-hidden="true" onClick={(event) => event.stopPropagation()}>
          <input
            ref={inputRef}
            type="checkbox"
            tabIndex={-1}
            onChange={() => onClick()}
          />
        </label>
      ) : null}
    </button>
  );
}
