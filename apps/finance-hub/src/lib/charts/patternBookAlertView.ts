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

export function bookAlertCardVisibleForView(
  alert: { patternId: string; symbol: string; interval: string } | null | undefined,
  hidden: BookAlertViewHide | null | undefined,
  view: { symbol: string; interval: string },
): boolean {
  if (!alert) return false;
  if (!hidden) return true;
  const sameView =
    hidden.symbol === view.symbol.trim().toUpperCase() && hidden.interval === view.interval;
  if (!sameView) return true;
  return hidden.patternId !== alert.patternId;
}
