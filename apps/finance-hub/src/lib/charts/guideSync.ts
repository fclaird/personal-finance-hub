export type FrameScheduler = {
  request: (callback: () => void) => number;
  cancel: (id: number) => void;
};

const browserFrames: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

/**
 * Lightweight Charts finishes price autoscaling on the next animation frame.
 * `priceToCoordinate` returns null until then, so a guide synced immediately
 * after `setVisibleLogicalRange` can vanish until the user pans or zooms.
 * Sync once after the range is applied, then again on that layout frame.
 */
export function syncGuidesAfterVisibleRange(
  applyRange: () => void,
  syncGuides: () => void,
  frames: FrameScheduler = browserFrames,
): () => void {
  applyRange();
  syncGuides();
  const id = frames.request(() => {
    syncGuides();
  });
  return () => frames.cancel(id);
}

/** Re-sync guides after the chart has already applied its visible range. */
export function scheduleGuideSync(syncGuides: () => void, frames: FrameScheduler = browserFrames): () => void {
  return syncGuidesAfterVisibleRange(() => {}, syncGuides, frames);
}
