import { withDeadline } from "@/lib/async/deadline";

/**
 * Coalesce concurrent callers onto one in-flight promise.
 * The assignment is synchronous, so a second caller cannot start a duplicate run.
 * `timeoutMs` rejects the shared promise and the `finally` drops the lock, so a
 * refresh that never settles cannot pin every later Schwab call. The original
 * function is left running; its later settle is ignored.
 */
export function createSingleFlight<T>() {
  let inflight: Promise<T> | null = null;
  let started = 0;

  return {
    get started() {
      return started;
    },
    get pending() {
      return inflight != null;
    },
    run(fn: () => Promise<T>, timeoutMs?: number): Promise<T> {
      if (inflight) return inflight;
      started += 1;
      const p = timeoutMs != null && timeoutMs > 0 ? withDeadline(timeoutMs, fn) : Promise.resolve().then(fn);
      const wrapped = p.finally(() => {
        if (inflight === wrapped) inflight = null;
      });
      inflight = wrapped;
      return wrapped;
    },
  };
}
