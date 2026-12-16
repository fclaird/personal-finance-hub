/**
 * Wall-clock limit around a promise.
 * AbortSignal and undici's idle timers do not always reject: a Schwab body
 * that never ends, or a socket left open after abort, used to leave the
 * caller pending. This timer rejects on our side. `onTimeout` runs first so
 * the caller can abort the underlying request. A late settle is ignored.
 */
export function withDeadline<T>(ms: number, fn: () => Promise<T> | T, onTimeout?: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        onTimeout?.();
      } catch {
        // Aborting the request must not hide the timeout error.
      }
      reject(new Error(`timeout after ${ms}ms`));
    }, ms);
    Promise.resolve()
      .then(fn)
      .then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        },
      );
  });
}
