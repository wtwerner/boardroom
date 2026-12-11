import "server-only";
import { decodeHTMLStrict } from "entities";
import { XMLParser } from "fast-xml-parser";
import Papa from "papaparse";

// The token is ignored on www.boardgamegeek.com — must be the bare domain.
const API = "https://boardgamegeek.com/xmlapi2";
/** Geeklists are only on the older API */
const OLD_API = "https://boardgamegeek.com/xmlapi";

export type BggCollectionEntry = {
  id: number;
  name: string;
  year: number | null;
  thumbnail: string | null;
  image: string | null;
  own: boolean;
  wishlist: boolean;
  wantToPlay: boolean;
  prevOwned: boolean;
  userRating: number | null;
  /** Plays they've logged on BGG */
  plays: number | null;
  /** How much they want a wishlisted game, 1 (must have) to 5 (don't buy this) */
  wishlistPriority: number | null;
  /** When they last changed the entry on BGG ("2026-12-05 14:22:31"): added it, rated it, anything. Only from the API */
  lastModified?: string | null;
};

export type BggGameDetails = {
  id: number;
  name: string;
  year: number | null;
  thumbnail: string | null;
  image: string | null;
  minPlayers: number | null;
  maxPlayers: number | null;
  bestPlayers: number[];
  /** Player counts most voters say not to play it at; left out where BGG wasn't asked */
  notRecommendedPlayers?: number[];
  minPlaytime: number | null;
  maxPlaytime: number | null;
  weight: number | null;
  bggRating: number | null;
  bggRank: number | null;
  /** How many people have rated it on BGG: which edition of a name most people mean */
  usersRated?: number | null;
  categories: string[];
  mechanics: string[];
  description: string | null;
  expansion: boolean;
  /** BGG games this one reimplements or is reimplemented by (editions.ts); left out where BGG wasn't asked */
  implementations?: number[];
  /** BGG compilations this one is in, such as a big box or special edition (editions.ts); left out where BGG wasn't asked */
  containedIn?: number[];
  /** Who designed it; left out where BGG wasn't asked */
  designers?: string[];
  /** BGG's families: its themes, series and the like ("Theme: Trains", "Game: Catan"); left out where BGG wasn't asked */
  families?: string[];
  /** BGG's Bayesian average, which pulls a game few have rated toward 5.5; left out where BGG wasn't asked */
  bggBayes?: number | null;
};

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "",
  htmlEntities: true,
  // Elements only: attributes such as <rank name="boardgame"> and <poll name="..."> must stay strings
  isArray: (name, _path, _leaf, isAttribute) => !isAttribute && ["item", "name", "link", "results", "result", "rank", "poll"].includes(name),
});

export const hasBggToken = () => Boolean(process.env.BGG_API_TOKEN);

/**
 * BGG escapes its descriptions twice ("&amp;mdash;" in the XML), so after parsing they still
 * read "&mdash;", "&rsquo;" and so on. One more decode gives the text people wrote. Strict, so
 * only complete entities ending in ";" change: "R&D" or "&copy" without one are left alone.
 */
const bggText = (s: string) => decodeHTMLStrict(s);

/** Waits, unless what it's waiting for is called off first (then it throws, as fetch does) */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });
/** When the latest request was sent or is booked to be sent: each one books the next free slot */
let lastRequestAt = 0;

/**
 * BGG throttles aggressively; space requests out and retry "queued" (202) responses. A request
 * books its slot before waiting for it, so ones made at the same time (two searches) queue up
 * rather than all going at once. `signal` drops one nobody wants any more (a search typed past).
 */
async function bggFetch(path: string, api = API, signal?: AbortSignal): Promise<string> {
  const token = process.env.BGG_API_TOKEN;
  if (!token) throw new Error("BGG_API_TOKEN is not set — use the CSV import until BGG approves your app");

  for (let attempt = 0; attempt < 8; attempt++) {
    signal?.throwIfAborted();
    const slot = Math.max(lastRequestAt + 2000, Date.now());
    lastRequestAt = slot;
    if (slot > Date.now()) await sleep(slot - Date.now(), signal);

    const res = await fetch(`${api}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal,
    });
    // 202 = collection export queued; 429/503 = slow down
    if (res.status === 202 || res.status === 429 || res.status === 503) {
      await sleep(Math.min(3000 * 2 ** attempt, 30_000), signal);
      continue;
    }
    if (!res.ok) throw new Error(`BGG ${path} → ${res.status}`);
    return res.text();
  }
  throw new Error(`BGG ${path} → still queued after retries, try again in a minute`);
}

// fast-xml-parser gives us loosely-typed trees
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;

const num = (v: unknown): number | null => {
  const n = Number(v);
  return v === undefined || v === "" || Number.isNaN(n) || n === 0 ? null : n;
};
const attr = (node: Node) => (node && typeof node === "object" ? node.value : undefined);

/**
 * One entry per game. BGG lists a game twice when someone has two copies or two
 * collection records for it; keep every status either one has and the higher rating.
 */
export function mergeCollectionEntries(entries: BggCollectionEntry[]): BggCollectionEntry[] {
  const byId = new Map<number, BggCollectionEntry>();
  for (const e of entries) {
    const prev = byId.get(e.id);
    byId.set(
      e.id,
      prev
        ? {
            ...prev,
            thumbnail: prev.thumbnail ?? e.thumbnail,
            image: prev.image ?? e.image,
            own: prev.own || e.own,
            wishlist: prev.wishlist || e.wishlist,
            wantToPlay: prev.wantToPlay || e.wantToPlay,
            prevOwned: prev.prevOwned || e.prevOwned,
            userRating: Math.max(prev.userRating ?? 0, e.userRating ?? 0) || null,
            plays: Math.max(prev.plays ?? 0, e.plays ?? 0) || null,
            wishlistPriority: [prev.wishlistPriority, e.wishlistPriority].filter((p) => p !== null).sort()[0] ?? null,
          }
        : e,
    );
  }
  return [...byId.values()];
}

export async function fetchCollection(username: string, { signal }: { signal?: AbortSignal } = {}): Promise<BggCollectionEntry[]> {
  const body = await bggFetch(
    `/collection?username=${encodeURIComponent(username)}&subtype=boardgame&excludesubtype=boardgameexpansion&stats=1`,
    API,
    signal,
  );
  const doc = xml.parse(body);
  if (doc.errors) throw new Error(`BGG: ${JSON.stringify(doc.errors)}`);
  const items: Node[] = doc.items?.item ?? [];

  return items.map((it) => ({
    id: Number(it.objectid),
    name: String(it.name?.[0]?.["#text"] ?? it.name?.[0] ?? ""),
    year: num(it.yearpublished),
    thumbnail: it.thumbnail ?? null,
    image: it.image ?? null,
    own: it.status?.own === "1",
    wishlist: it.status?.wishlist === "1",
    wantToPlay: it.status?.wanttoplay === "1",
    prevOwned: it.status?.prevowned === "1",
    userRating: num(it.stats?.rating?.value),
    plays: num(it.numplays),
    wishlistPriority: it.status?.wishlist === "1" ? num(it.status?.wishlistpriority) : null,
    lastModified: it.status?.lastmodified ?? null,
  }));
}

export async function fetchGameDetails(ids: number[], { signal }: { signal?: AbortSignal } = {}): Promise<BggGameDetails[]> {
  const out: BggGameDetails[] = [];
  // /thing accepts at most 20 ids per request
  for (let i = 0; i < ids.length; i += 20) {
    out.push(...parseThings(await bggFetch(`/thing?id=${ids.slice(i, i + 20).join(",")}&stats=1`, API, signal)));
  }
  return out;
}

export function parseThings(body: string): BggGameDetails[] {
  const items: Node[] = xml.parse(body).items?.item ?? [];
  return items.map(toDetails);
}

function toDetails(it: Node): BggGameDetails {
  const names: Node[] = it.name ?? [];
  const links: Node[] = it.link ?? [];
  const ratings = it.statistics?.ratings;
  const rank = (ratings?.ranks?.rank as Node[] | undefined)?.find((r) => r.name === "boardgame");

  return {
    id: Number(it.id),
    name: (names.find((n) => n.type === "primary") ?? names[0])?.value ?? "Unknown",
    year: num(attr(it.yearpublished)),
    thumbnail: it.thumbnail ?? null,
    image: it.image ?? null,
    minPlayers: num(attr(it.minplayers)),
    maxPlayers: num(attr(it.maxplayers)),
    bestPlayers: bestPlayerCounts(it.poll),
    notRecommendedPlayers: notRecommendedCounts(it.poll),
    minPlaytime: num(attr(it.minplaytime)) ?? num(attr(it.playingtime)),
    maxPlaytime: num(attr(it.maxplaytime)) ?? num(attr(it.playingtime)),
    weight: num(attr(ratings?.averageweight)),
    bggRating: num(attr(ratings?.average)),
    bggRank: num(rank?.value),
    usersRated: num(attr(ratings?.usersrated)),
    categories: links.filter((l) => l.type === "boardgamecategory").map((l) => l.value),
    mechanics: links.filter((l) => l.type === "boardgamemechanic").map((l) => l.value),
    implementations: links.filter((l) => l.type === "boardgameimplementation").map((l) => Number(l.id)).filter(Boolean),
    // A compilation lists what's in it as inbound links; a game lists the compilations it's in as outbound ones
    containedIn: links.filter((l) => l.type === "boardgamecompilation" && l.inbound !== "true").map((l) => Number(l.id)).filter(Boolean),
    designers: links.filter((l) => l.type === "boardgamedesigner" && l.value !== "(Uncredited)").map((l) => String(l.value)),
    families: links.filter((l) => l.type === "boardgamefamily").map((l) => String(l.value)),
    bggBayes: num(attr(ratings?.bayesaverage)),
    description: typeof it.description === "string" ? bggText(it.description).slice(0, 2000) : null,
    expansion: it.type === "boardgameexpansion",
  };
}

/** One page (up to 100, lowest rating first) of the people who've rated a game on BGG, and how many there are in all */
export async function fetchRaterPage(gameId: number, page: number, pageSize = 100): Promise<{ total: number; raters: { username: string; rating: number }[] }> {
  return parseRaterPage(await bggFetch(`/thing?id=${gameId}&ratingcomments=1&page=${page}&pagesize=${pageSize}`));
}

export function parseRaterPage(body: string): { total: number; raters: { username: string; rating: number }[] } {
  const comments = xml.parse(body).items?.item?.[0]?.comments;
  const list: Node[] = comments?.comment ? (Array.isArray(comments.comment) ? comments.comment : [comments.comment]) : [];
  return {
    total: Number(comments?.totalitems) || 0,
    raters: list.flatMap((c) => {
      const rating = Number(c.rating);
      return c.username && rating >= 1 && rating <= 10 ? [{ username: String(c.username), rating }] : [];
    }),
  };
}

/** Every game someone has rated on BGG, with their rating: one request, however many there are */
export async function fetchUserRatings(username: string): Promise<{ gameId: number; rating: number }[]> {
  return parseUserRatings(
    await bggFetch(`/collection?username=${encodeURIComponent(username)}&rated=1&stats=1&brief=1&subtype=boardgame&excludesubtype=boardgameexpansion`),
  );
}

export function parseUserRatings(body: string): { gameId: number; rating: number }[] {
  const items: Node[] = xml.parse(body).items?.item ?? [];
  const out = new Map<number, number>();
  for (const it of items) {
    const rating = Number(it.stats?.rating?.value);
    if (rating >= 1 && rating <= 10) out.set(Number(it.objectid), rating);
  }
  return [...out].map(([gameId, rating]) => ({ gameId, rating }));
}

/** BGG's "hotness" list: the ~50 games people are looking at right now, hottest first. */
export async function fetchHotGames(): Promise<number[]> {
  const body = await bggFetch("/hot?type=boardgame");
  const items: Node[] = xml.parse(body).items?.item ?? [];
  return items.map((it) => Number(it.id)).filter(Boolean);
}

/** Every game in a BGG family, such as the games crowdfunded on one platform. */
export async function fetchFamilyGames(familyId: number): Promise<number[]> {
  return parseFamilyGames(await bggFetch(`/family?id=${familyId}`));
}

export function parseFamilyGames(body: string): number[] {
  const items: Node[] = xml.parse(body).items?.item ?? [];
  const links: Node[] = items[0]?.link ?? [];
  return links.filter((l) => l.inbound === "true").map((l) => Number(l.id)).filter(Boolean);
}

export type GeeklistEntry = { id: number; body: string; touchedAt: Date };

/** The games on a BGG geeklist, with each entry's text. BGG queues a list it hasn't built yet, which bggFetch waits out. */
export async function fetchGeeklist(listId: number): Promise<GeeklistEntry[]> {
  return parseGeeklist(await bggFetch(`/geeklist/${listId}`, OLD_API));
}

export function parseGeeklist(body: string): GeeklistEntry[] {
  const items: Node[] = xml.parse(body).geeklist?.item ?? [];
  return items
    .filter((it) => it.subtype === "boardgame")
    .map((it) => {
      const edited = new Date(it.editdate);
      return {
        id: Number(it.objectid),
        body: it.body === undefined ? "" : bggText(String(it.body)),
        touchedAt: Number.isNaN(edited.getTime()) ? new Date(it.postdate) : edited,
      };
    })
    .filter((e) => e.id);
}

/** Each player count's votes in BGG's suggested_numplayers poll ("4+" is more than the box says, and kept as 4) */
function playerCountVotes(polls: Node[] | undefined): { n: number; plus: boolean; best: number; recommended: number; not: number }[] {
  const poll = polls?.find((p) => p.name === "suggested_numplayers");
  // A game nobody has voted on yet has no results here, as with most games not out yet
  return ((poll?.results as Node[] | undefined) ?? []).flatMap((r) => {
    const votes = Object.fromEntries(((r.result as Node[] | undefined) ?? []).map((x) => [x.value, Number(x.numvotes)]));
    const n = Number(String(r.numplayers).replace("+", ""));
    if (Number.isNaN(n)) return [];
    return [{ n, plus: String(r.numplayers).endsWith("+"), best: votes.Best ?? 0, recommended: votes.Recommended ?? 0, not: votes["Not Recommended"] ?? 0 }];
  });
}

/** Player counts where "Best" got the most votes in BGG's suggested_numplayers poll. */
function bestPlayerCounts(polls: Node[] | undefined): number[] {
  return playerCountVotes(polls)
    .filter((v) => v.best > 0 && v.best >= v.recommended && v.best >= v.not)
    .map((v) => v.n);
}

/** Votes a player count needs before its "Not Recommended" counts: a couple of votes isn't a verdict */
const NOT_RECOMMENDED_MIN_VOTES = 5;

/** Player counts the box allows where most voters say "Not Recommended", more than Best and Recommended together */
function notRecommendedCounts(polls: Node[] | undefined): number[] {
  return playerCountVotes(polls)
    .filter((v) => !v.plus && v.best + v.recommended + v.not >= NOT_RECOMMENDED_MIN_VOTES && v.not > v.best + v.recommended)
    .map((v) => v.n);
}

/** BGG's games with a name that has these words in it (or is exactly them), in BGG's order, which isn't a useful one */
export async function searchGameNames(
  query: string,
  { exact = false, signal }: { exact?: boolean; signal?: AbortSignal } = {},
): Promise<{ id: number; name: string; year: number | null }[]> {
  const body = await bggFetch(`/search?query=${encodeURIComponent(query)}&type=boardgame${exact ? "&exact=1" : ""}`, API, signal);
  const items: Node[] = xml.parse(body).items?.item ?? [];
  return items.map((it) => ({
    id: Number(it.id),
    name: (it.name as Node[])[0]?.value ?? query,
    year: num(attr(it.yearpublished)),
  }));
}

/** The games named exactly this, or failing that, ones with these words in their name */
export async function searchGames(query: string): Promise<{ id: number; name: string; year: number | null }[]> {
  const exact = await searchGameNames(query, { exact: true });
  return exact.length ? exact : searchGameNames(query);
}

// ---------------------------------------------------------------------------
// CSV fallback: BGG → Collection → "Download" (works without an API token)
// ---------------------------------------------------------------------------

export type CsvImport = { entries: BggCollectionEntry[]; details: BggGameDetails[] };

export function parseCollectionCsv(csv: string): CsvImport {
  const { data } = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: true });
  const entries: BggCollectionEntry[] = [];
  const details: BggGameDetails[] = [];

  for (const row of data) {
    const id = Number(row.objectid);
    if (!id || (row.objecttype && row.objecttype !== "thing")) continue;
    if (row.itemtype && row.itemtype !== "standalone") continue; // skip expansions

    const name = row.objectname ?? row.originalname ?? "Unknown";
    const year = num(row.yearpublished);
    entries.push({
      id,
      name,
      year,
      thumbnail: null,
      image: null,
      own: row.own === "1",
      wishlist: row.wishlist === "1",
      wantToPlay: row.wanttoplay === "1",
      prevOwned: row.prevowned === "1",
      userRating: num(row.rating),
      plays: num(row.numplays),
      wishlistPriority: row.wishlist === "1" ? num(row.wishlistpriority) : null,
    });
    details.push({
      id,
      name,
      year,
      thumbnail: null,
      image: null,
      minPlayers: num(row.minplayers),
      maxPlayers: num(row.maxplayers),
      bestPlayers: parseCountList(row.bggbestplayers),
      ...csvNotRecommended(row),
      minPlaytime: num(row.minplaytime) ?? num(row.playingtime),
      maxPlaytime: num(row.maxplaytime) ?? num(row.playingtime),
      weight: num(row.avgweight),
      bggRating: num(row.average),
      bggRank: num(row.rank),
      categories: [],
      mechanics: [],
      description: null,
      expansion: false,
    });
  }
  return { entries, details };
}

/** "3,4" or "3–4" or "2+" → [3,4] */
function parseCountList(s: string | undefined): number[] {
  if (!s) return [];
  const range = /(\d+)\s*[-–]\s*(\d+)/.exec(s);
  if (range) {
    const out: number[] = [];
    for (let n = +range[1]; n <= +range[2]; n++) out.push(n);
    return out;
  }
  return s
    .split(/[,\s]+/)
    .map((x) => parseInt(x, 10))
    .filter((n) => !Number.isNaN(n));
}

/**
 * The CSV has the counts voters recommend (bggrecplayers) but not the ones they don't: those are
 * the rest of the box's range. Left out when the export doesn't say, so it's read from BGG later.
 */
function csvNotRecommended(row: Record<string, string>): { notRecommendedPlayers?: number[] } {
  const min = num(row.minplayers);
  const max = num(row.maxplayers);
  const ok = new Set([...parseCountList(row.bggrecplayers), ...parseCountList(row.bggbestplayers)]);
  if (!row.bggrecplayers?.trim() || ok.size === 0 || min === null || max === null || max - min > 20) return {};
  // "3+" is 3 and up
  const plus = /(\d+)\+/.exec(`${row.bggrecplayers} ${row.bggbestplayers ?? ""}`);
  const counts: number[] = [];
  for (let n = min; n <= max; n++) if (!ok.has(n) && !(plus && n >= +plus[1])) counts.push(n);
  return { notRecommendedPlayers: counts };
}
