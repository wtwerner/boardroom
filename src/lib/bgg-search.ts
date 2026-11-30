import "server-only";
import { fetchGameDetails, searchGameNames } from "./bgg";
import { rankCards, searchKey, shortlist } from "./bgg-rank";

/** What a BGG search result shows, so the right edition can be told apart before it's picked */
export type BggCard = {
  id: number;
  name: string;
  year: number | null;
  thumbnail: string | null;
  minPlayers: number | null;
  maxPlayers: number | null;
  usersRated: number | null;
};

// Each search is two BGG requests, two seconds apart (bggFetch), so the same words typed again,
// or backspaced to, come from here instead. A warm server keeps it; a cold one starts empty.
const KEEP_MS = 6 * 60 * 60 * 1000;
const MAX_KEPT = 300;
const kept = new Map<string, { at: number; cards: BggCard[] }>();

/** BGG's games for what was typed, best first (bgg-rank.ts), with enough to tell editions apart */
export async function searchBggCards(query: string): Promise<BggCard[]> {
  const key = searchKey(query);
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.cards;

  const names = shortlist(await searchGameNames(query), query);
  const details = names.length ? await fetchGameDetails(names.map((n) => n.id)) : [];
  const cards = rankCards(names, details, query).map((d) => ({
    id: d.id,
    name: d.name,
    year: d.year,
    thumbnail: d.thumbnail,
    minPlayers: d.minPlayers,
    maxPlayers: d.maxPlayers,
    usersRated: d.usersRated ?? null,
  }));

  kept.delete(key);
  kept.set(key, { at: Date.now(), cards });
  // Oldest out first: a Map keeps the order things were set in
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!);
  return cards;
}
