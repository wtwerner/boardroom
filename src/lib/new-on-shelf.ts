/**
 * When games joined the shelf. A sync replaces someone's whole collection, so when each game they
 * own was first found is carried from one sync to the next (collection_item.owned_since). Pure.
 */

/** A game counts as new on the shelf for this many days after it joined */
export const NEW_ON_SHELF_DAYS = 60;

/** When a game joined the shelf, and whose copy it was */
export type Added = { at: number; by: string };

/**
 * When someone has owned each game since, for the collection that's replacing `before` (what the
 * last sync left): what they owned already keeps its date, what's new to them is `now`. Their
 * first collection is what they owned before joining, not new to the group, so it has none; nor
 * does anything owned before dates were kept.
 */
export function ownedSinceFor(before: { gameId: number; own: boolean; ownedSince: Date | null }[], now: Date) {
  if (before.length === 0) return () => null;
  const owned = new Map(before.filter((b) => b.own).map((b) => [b.gameId, b.ownedSince]));
  return (gameId: number): Date | null => (owned.has(gameId) ? owned.get(gameId)! : now);
}

/**
 * When a game joined the shelf: the first of its copies, by the people the shelf is for. If any
 * copy has no date, someone had it before dates were kept (or before they joined), so it isn't new.
 */
export function firstAdded(copies: (Added | null | undefined)[]): Added | null {
  if (copies.length === 0 || copies.some((c) => !c)) return null;
  return (copies as Added[]).reduce((a, b) => (b.at < a.at ? b : a));
}

/** The copies' dates as `firstAdded` takes them */
export function copiesAdded(copies: { userId: string; ownedSince: Date | null }[]): Added | null {
  return firstAdded(copies.map((c) => (c.ownedSince ? { at: c.ownedSince.getTime(), by: c.userId } : null)));
}

/** Whether a game is still new on the shelf at `now` */
export function isNewOnShelf(added: Added | null | undefined, now: number) {
  return !!added && now - added.at < NEW_ON_SHELF_DAYS * 86_400_000;
}

/** The games new on the shelf, newest first */
export function newOnShelf<T extends { added?: Added | null }>(games: T[], limit = Infinity, now = Date.now()): (T & { added: Added })[] {
  return games
    .filter((g): g is T & { added: Added } => isNewOnShelf(g.added, now))
    .sort((a, b) => b.added.at - a.added.at)
    .slice(0, limit);
}
