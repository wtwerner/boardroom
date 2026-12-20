/**
 * Where a page's way back to its list goes: the last time this tab was on that list, as it was left
 * (the shelf's filters, the events page's night and how far back it showed), from the tab's
 * history before the page. Null when this tab hasn't been there.
 *
 * `urls` are the tab's history entries' addresses, oldest first (the Navigation API's
 * `navigation.entries()`), and `current` the place of the page being looked at among them.
 * `previous` says the list is the page right before this one, so going back to it brings back
 * where it was scrolled to as well.
 */
export function backTo(urls: readonly (string | null)[], current: number, path: string): { href: string; previous: boolean } | null {
  for (let i = Math.min(current, urls.length) - 1; i >= 0; i--) {
    const at = urls[i];
    if (!at) continue;
    let url: URL;
    try {
      url = new URL(at);
    } catch {
      continue;
    }
    if (url.pathname === path) return { href: url.pathname + url.search + url.hash, previous: i === current - 1 };
  }
  return null;
}
