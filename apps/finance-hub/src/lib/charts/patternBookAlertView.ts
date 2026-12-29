export type BookAlertViewHide = {
  patternId: string;
  symbol: string;
  interval: string;
};

export function hideBookAlertCardForView(alert: {
  patternId: string;
  symbol: string;
  interval: string;
}): BookAlertViewHide {
  return {
    patternId: alert.patternId,
    symbol: alert.symbol.trim().toUpperCase(),
    interval: alert.interval,
  };
}

/** After View Chart, suppress every floating alert for the active ticker until the user switches symbols. */
export function bookAlertCardVisibleForView(
  alert: { patternId: string; symbol: string; interval: string } | null | undefined,
  hidden: BookAlertViewHide | null | undefined,
  view: { symbol: string; interval: string },
): boolean {
  if (!alert) return false;
  if (!hidden) return true;
  return hidden.symbol !== view.symbol.trim().toUpperCase();
}
