/**
 * Ordering BGG's search results. BGG's own search has no notion of relevance or popularity: "catan"
 * comes back as hundreds of names in no useful order, every edition and fan expansion among them.
 * So names are ranked by how well they match what was typed, then by how many people have rated
 * them (the edition most people mean comes first), and expansions are left out.
 */

/** A name as it's compared: lowercase, accents and punctuation gone ("Café: Crème!" → "cafe creme") */
export function searchKey(s: string) {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** 0 the whole name, 1 its start, 2 the start of a word in it, 3 anywhere in it, 4 not at all */
export function matchTier(name: string, query: string) {
  const n = searchKey(name);
  const q = searchKey(query);
  if (!q) return 4;
  if (n === q) return 0;
  if (n.startsWith(q)) return 1;
  if (n.split(" ").some((_, i, words) => words.slice(i).join(" ").startsWith(q))) return 2;
  return n.includes(q) ? 3 : 4;
}

/**
 * Which of BGG's hits are worth looking up in detail (BGG looks up 20 at a time): the best
 * matches, shortest names first within a tier, since a longer name is usually a spin-off.
 */
export function shortlist<T extends { id: number; name: string }>(hits: T[], query: string, size = 20): T[] {
  const seen = new Set<number>();
  return hits
    .filter((h) => !seen.has(h.id) && seen.add(h.id))
    .map((h) => ({ h, tier: matchTier(h.name, query) }))
    .filter((x) => x.tier < 4)
    .sort((a, b) => a.tier - b.tier || a.h.name.length - b.h.name.length)
    .slice(0, size)
    .map((x) => x.h);
}

/**
 * The shortlist with its details, best first: no expansions, then by match (on the name BGG
 * matched, which can be another language's), then by how many people rated it.
 */
export function rankCards<T extends { id: number; expansion: boolean; usersRated?: number | null }>(
  hits: { id: number; name: string }[],
  details: T[],
  query: string,
  size = 8,
): T[] {
  const tier = new Map(hits.map((h) => [h.id, matchTier(h.name, query)]));
  return details
    .filter((d) => !d.expansion)
    .sort((a, b) => (tier.get(a.id) ?? 4) - (tier.get(b.id) ?? 4) || (b.usersRated ?? 0) - (a.usersRated ?? 0))
    .slice(0, size);
}
