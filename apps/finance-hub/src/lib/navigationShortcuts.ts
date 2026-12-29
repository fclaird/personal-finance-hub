/** Unmodified arrows must scroll the page. Sidebar jumps require Alt. */
export function navigationShortcutUsesAlt(event: { altKey: boolean; metaKey: boolean; ctrlKey: boolean }): boolean {
  return event.altKey && !event.metaKey && !event.ctrlKey;
}
