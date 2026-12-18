/**
 * The Shelf page's search: what it narrows to and how it sorts, kept in the address so a filtered
 * shelf can be shared as a link or saved under a name. Pure, and safe for the browser: the page
 * hands in who's in which group and the other facts it needs.
 */

import type { Night, Sentiment } from "@/db/enums";
import type { Added } from "./new-on-shelf";
import { type GroupChance, type PersonChance, groupScore } from "./group-chance";

/** How a game has to suit the player count: it plays that many, BGG's voters don't advise against it, they voted it best, or it plays that many and no other number */
export const FITS = ["plays", "good", "best", "only"] as const;
export type Fit = (typeof FITS)[number];

/** Played together at all, never, at one kind of night, or never at one kind of night */
export const PLAYED = ["yes", "never", "core", "casual", "new-core", "new-casual"] as const;
export type Played = (typeof PLAYED)[number];

/** Your own say on it: you haven't rated it, you love or like it, or it's on your want-to-play */
export const MINE = ["unrated", "liked", "want"] as const;
export type Mine = (typeof MINE)[number];

export const SORTS = ["name", "must", "loved", "plays", "stale", "recent", "rating", "weight", "light", "short", "bet", "added", "best"] as const;
export type Sort = (typeof SORTS)[number];

/** The most a link keeps: longer searches and more tags than this aren't offered */
export const MAX_SEARCH = 100;
export const MAX_TAGS = 10;

/** BGG's weight scale */
export const WEIGHT_RANGE = [1, 5] as const;

/** Stands for a group of people in `owners` and `with`, so a saved filter keeps up as the group changes: `@core`, `@casual` */
export const groupToken = (night: Night) => `@${night}`;

export type ShelfFilter = {
  q: string;
  players: number | null;
  fit: Fit;
  /** BGG weight, either end open */
  weightMin: number | null;
  weightMax: number | null;
  /** The most minutes it should take, by BGG's longest listed time */
  time: number | null;
  /** Owned by any of these people (or groups, as tokens) */
  owners: string[];
  /**
   * Who's playing: unless a count is picked, they're the count; games one of them owns come first,
   * then the ones they'd enjoy most; their votes are the ones counted, and their faces the ones shown
   */
  with: string[];
  played: Played | null;
  mine: Mine | null;
  /** BGG categories and mechanics, all of them */
  tags: string[];
  /** BGG's average rating, at least */
  rating: number | null;
  /** Someone (of the people playing, when they're picked) has it on their must-play */
  mustPlay: boolean;
  /** Someone (of the people playing, when they're picked) wants to play it */
  wanted: boolean;
  /** Nobody (of the people playing) said it's not for them */
  noNopes: boolean;
  bga: boolean;
  shame: boolean;
  sort: Sort;
};

export const EMPTY_FILTER: ShelfFilter = {
  q: "",
  players: null,
  fit: "plays",
  weightMin: null,
  weightMax: null,
  time: null,
  owners: [],
  with: [],
  played: null,
  mine: null,
  tags: [],
  rating: null,
  mustPlay: false,
  wanted: false,
  noNopes: false,
  bga: false,
  shame: false,
  sort: "name",
};

/** With people picked, what suits them comes first; the shelf of shame is otherwise in best-bets order */
export const defaultSort = (f: Pick<ShelfFilter, "shame" | "with">): Sort => (f.with.length ? "best" : f.shame ? "bet" : "name");

/** Whether an order means anything for this filter: best bets need the shelf of shame, and what suits them someone playing */
export const sortFits = (sort: Sort, f: Pick<ShelfFilter, "shame" | "with">) => (sort !== "bet" || f.shame) && (sort !== "best" || f.with.length > 0);

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

const readAll = (params: Params, key: string): string[] => {
  if (params instanceof URLSearchParams) return params.getAll(key);
  const v = params[key];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
};
const read = (params: Params, key: string): string | null => readAll(params, key)[0] ?? null;

const oneOf = <T extends string>(list: readonly T[], v: string | null): T | null => (list as readonly string[]).includes(v ?? "") ? (v as T) : null;

const num = (v: string | null | undefined, min: number, max: number, int = false): number | null => {
  if (v === null || v === undefined || v.trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) return null;
  return int ? n : Math.round(n * 100) / 100;
};

const ids = (v: string | null) =>
  [...new Set((v ?? "").split(",").map((s) => s.trim()).filter((s) => s && s.length <= 64))].slice(0, 50);

/** Reads a filter from the address, leaving out anything it doesn't recognize. `owner` is the one-person link People pages used before. */
export function parseFilter(params: Params): ShelfFilter {
  const [lo, hi] = (read(params, "weight") ?? "").split("-");
  let weightMin = num(lo, WEIGHT_RANGE[0], WEIGHT_RANGE[1]);
  let weightMax = num(hi, WEIGHT_RANGE[0], WEIGHT_RANGE[1]);
  if (weightMin !== null && weightMax !== null && weightMin > weightMax) [weightMin, weightMax] = [weightMax, weightMin];
  const shame = read(params, "shame") === "1";
  const playing = ids(read(params, "with"));
  return {
    q: (read(params, "q") ?? "").slice(0, MAX_SEARCH),
    players: num(read(params, "players"), 1, 20, true),
    fit: oneOf(FITS, read(params, "fit")) ?? "plays",
    weightMin,
    weightMax,
    time: num(read(params, "time"), 1, 1000, true),
    owners: ids(read(params, "owners") ?? read(params, "owner")),
    with: playing,
    played: oneOf(PLAYED, read(params, "played")),
    mine: oneOf(MINE, read(params, "mine")),
    tags: [...new Set(readAll(params, "tag").map((t) => t.trim().slice(0, 100)).filter(Boolean))].slice(0, MAX_TAGS),
    rating: num(read(params, "rating"), 1, 10),
    mustPlay: read(params, "must") === "1",
    wanted: read(params, "wanted") === "1",
    noNopes: read(params, "nonope") === "1",
    bga: read(params, "bga") === "1",
    shame,
    sort: oneOf(SORTS, read(params, "sort")) ?? defaultSort({ shame, with: playing }),
  };
}

// Commas, @ and colons read better left as they are in a shared link
const encode = (v: string) => encodeURIComponent(v).replace(/%2C/g, ",").replace(/%40/g, "@").replace(/%3A/g, ":");

/** The filter as an address's query, without the "?": in a fixed order, and only what differs from no filter */
export function filterQuery(f: ShelfFilter): string {
  const parts: [string, string | null][] = [
    ["q", f.q.trim() || null],
    ["players", f.players?.toString() ?? null],
    ["fit", f.players !== null && f.fit !== "plays" ? f.fit : null],
    ["weight", f.weightMin !== null || f.weightMax !== null ? `${f.weightMin ?? ""}-${f.weightMax ?? ""}` : null],
    ["time", f.time?.toString() ?? null],
    ["owners", f.owners.length ? f.owners.join(",") : null],
    ["with", f.with.length ? f.with.join(",") : null],
    ["played", f.played],
    ["mine", f.mine],
    ...f.tags.map((t): [string, string] => ["tag", t]),
    ["rating", f.rating?.toString() ?? null],
    ["must", f.mustPlay ? "1" : null],
    ["wanted", f.wanted ? "1" : null],
    ["nonope", f.noNopes ? "1" : null],
    ["bga", f.bga ? "1" : null],
    ["shame", f.shame ? "1" : null],
    ["sort", f.sort !== defaultSort(f) ? f.sort : null],
  ];
  return parts.flatMap(([k, v]) => (v === null ? [] : [`${k}=${encode(v)}`])).join("&");
}

/** The same filter, whatever order or spelling its query came in */
export const normalizeQuery = (query: string) => filterQuery(parseFilter(new URLSearchParams(query)));

/** How many filters are on, not counting the search box or the order */
export const activeCount = (f: ShelfFilter) => filterChips(f, new Map(), { core: "", casual: "" }).length;

export type FilterableGame = {
  id: number;
  name: string;
  minPlayers: number | null;
  maxPlayers: number | null;
  bestPlayers: number[] | null;
  notRecommendedPlayers: number[] | null;
  minPlaytime: number | null;
  maxPlaytime: number | null;
  weight: number | null;
  bggRating: number | null;
  categories: string[] | null;
  mechanics: string[] | null;
  ownerIds: string[];
  plays: number;
  nightPlays: { core: number; casual: number };
  lastPlayed: string | null;
  sentiments: { userId: string; sentiment: Sentiment }[];
  wantToPlay: string[];
  mustPlay: string[];
  /** When it joined the shelf, if that's known */
  added?: Added | null;
};

export type FilterContext = {
  myId: string;
  /** Who each group token stands for, for the groups this person can see */
  groups: Record<string, string[]>;
  onBga: Set<number>;
  /** The shelf of shame's games, best bet first */
  shameRank: Map<number, number>;
  /** How each person would take each game, by game and then user id: what they've said, or the model's guess */
  taste?: Map<number, Record<string, PersonChance>>;
};

/** How the people playing would take a game together (group-chance.ts); null when none of them has a say or a guess for it */
export function groupFor(gameId: number, playing: Set<string>, taste: FilterContext["taste"]): GroupChance | null {
  const each = taste?.get(gameId);
  if (!each || playing.size === 0) return null;
  const g = groupScore(Object.entries(each).filter(([id]) => playing.has(id)));
  return g.of ? g : null;
}

/** People and group tokens as the people they stand for; ones this person can't see drop out */
export function expandPeople(list: string[], groups: Record<string, string[]>): Set<string> {
  return new Set(list.flatMap((id) => (id.startsWith("@") ? (groups[id] ?? []) : [id])));
}

/** How many are playing: the count picked, or else how many people are picked as playing. Null for neither. */
export function playerCount(f: Pick<ShelfFilter, "players" | "with">, groups: Record<string, string[]>): number | null {
  return f.players ?? (expandPeople(f.with, groups).size || null);
}

/** Whether one of these people owns a game, so it can come with them */
export const ownedByAny = (g: Pick<FilterableGame, "ownerIds">, people: Set<string>) => g.ownerIds.some((id) => people.has(id));

/**
 * How much BGG's voters calling a game best at the count lifts it in the order for who's playing,
 * and advising against that count drops it: on the group's 0–1 score, about as much as
 * PLAYER_COUNT_POINTS weighs against taste in an event's recommendations (src/lib/night.ts).
 */
export const BEST_COUNT_LIFT = 0.1;

/** How long a game takes, going by BGG's longest listed time */
export const gameLength = (g: Pick<FilterableGame, "minPlaytime" | "maxPlaytime">) => g.maxPlaytime ?? g.minPlaytime;

/** Whether a game suits a player count, as the filter's fit asks. Anything BGG hasn't told us leaves it out. */
export function suitsPlayers(g: Pick<FilterableGame, "minPlayers" | "maxPlayers" | "bestPlayers" | "notRecommendedPlayers">, n: number, fit: Fit) {
  if (fit === "best") return (g.bestPlayers ?? []).includes(n);
  if (g.minPlayers === null || g.maxPlayers === null || n < g.minPlayers || n > g.maxPlayers) return false;
  if (fit === "only") return g.minPlayers === g.maxPlayers;
  return fit === "plays" || !(g.notRecommendedPlayers ?? []).includes(n);
}

const SENTIMENT_SCORE: Record<Sentiment, number> = { love: 2, like: 1, meh: -1, nope: -2 };

/** Whose say counts: the people playing, or everyone when nobody's picked (or the group picked has nobody in it) */
function whoCounts(f: ShelfFilter, ctx: FilterContext) {
  const playing = expandPeople(f.with, ctx.groups);
  return (userId: string) => playing.size === 0 || playing.has(userId);
}

/** The games the filter keeps, in the order they came: for counting what a choice would leave without sorting */
export function filterGames<T extends FilterableGame>(games: T[], f: ShelfFilter, ctx: FilterContext): T[] {
  const q = f.q.trim().toLowerCase();
  const owners = expandPeople(f.owners, ctx.groups);
  const counts = whoCounts(f, ctx);
  const players = playerCount(f, ctx.groups);
  return games.filter((g) => {
    const length = gameLength(g);
    const mine = g.sentiments.find((s) => s.userId === ctx.myId)?.sentiment;
    return (
      (!q || g.name.toLowerCase().includes(q)) &&
      (players === null || suitsPlayers(g, players, f.fit)) &&
      (f.weightMin === null || (g.weight !== null && g.weight >= f.weightMin)) &&
      (f.weightMax === null || (g.weight !== null && g.weight <= f.weightMax)) &&
      (f.time === null || (length !== null && length <= f.time)) &&
      (owners.size === 0 || g.ownerIds.some((id) => owners.has(id))) &&
      (f.played === null || playedMatches(g, f.played)) &&
      (f.mine === null ||
        (f.mine === "unrated" ? !mine : f.mine === "liked" ? mine === "love" || mine === "like" : g.wantToPlay.includes(ctx.myId) || g.mustPlay.includes(ctx.myId))) &&
      f.tags.every((t) => (g.categories ?? []).includes(t) || (g.mechanics ?? []).includes(t)) &&
      (f.rating === null || (g.bggRating !== null && g.bggRating >= f.rating)) &&
      (!f.mustPlay || g.mustPlay.some(counts)) &&
      (!f.wanted || [...g.wantToPlay, ...g.mustPlay].some(counts)) &&
      (!f.noNopes || !g.sentiments.some((s) => s.sentiment === "nope" && counts(s.userId))) &&
      (!f.bga || ctx.onBga.has(g.id)) &&
      (!f.shame || ctx.shameRank.has(g.id))
    );
  });
}

/** The shelf narrowed and sorted as the filter says */
export function applyFilter<T extends FilterableGame>(games: T[], f: ShelfFilter, ctx: FilterContext): T[] {
  const out = filterGames(games, f, ctx);
  const counts = whoCounts(f, ctx);
  const loved = (g: T) => g.sentiments.reduce((n, s) => n + (counts(s.userId) ? SENTIMENT_SCORE[s.sentiment] : 0), 0);
  const votes = (ids: string[]) => ids.filter(counts).length;
  const playing = expandPeople(f.with, ctx.groups);
  const players = playerCount(f, ctx.groups);
  const lift = (g: T) =>
    players === null ? 0 : g.bestPlayers?.includes(players) ? BEST_COUNT_LIFT : g.notRecommendedPlayers?.includes(players) ? -BEST_COUNT_LIFT : 0;
  const best =
    f.sort === "best"
      ? new Map(
          out.map((g) => {
            const score = groupFor(g.id, playing, ctx.taste)?.score;
            return [g.id, score === undefined ? null : score + lift(g)];
          }),
        )
      : null;
  // Games missing the number sorted on go last, whichever way it sorts
  const by = (pick: (g: T) => number | null, dir: 1 | -1) => (a: T, b: T) => {
    const [x, y] = [pick(a), pick(b)];
    return x === null ? (y === null ? 0 : 1) : y === null ? -1 : (x - y) * dir;
  };
  const cmp: Record<Sort, (a: T, b: T) => number> = {
    name: () => 0,
    // Most must-plays first, then most want-to-plays
    must: (a, b) => votes(b.mustPlay) - votes(a.mustPlay) || votes(b.wantToPlay) - votes(a.wantToPlay),
    loved: (a, b) => loved(b) - loved(a),
    plays: (a, b) => b.plays - a.plays,
    // Never played first: the longest since of all
    stale: (a, b) => (a.lastPlayed ?? "").localeCompare(b.lastPlayed ?? ""),
    recent: (a, b) => (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? ""),
    rating: by((g) => g.bggRating, -1),
    weight: by((g) => g.weight, -1),
    light: by((g) => g.weight, 1),
    short: by(gameLength, 1),
    bet: (a, b) => (ctx.shameRank.get(a.id) ?? Infinity) - (ctx.shameRank.get(b.id) ?? Infinity),
    // Newest first; what was on the shelf before dates were kept goes after, A–Z
    added: by((g) => g.added?.at ?? null, -1),
    // Games one of them owns first, since they can bring them; then the people playing's group score, lifted for a game
    // at its best at their count, and with games none of them has a say on last
    best: (a, b) => Number(ownedByAny(b, playing)) - Number(ownedByAny(a, playing)) || by((g) => best?.get(g.id) ?? null, -1)(a, b),
  };
  return out.sort((a, b) => cmp[f.sort](a, b) || a.name.localeCompare(b.name));
}

/** What this person can pick: the people and group tokens they see, where-played choices for the nights they see, and whether they have a shelf of shame */
export type Allowed = { people: string[]; played: Played[]; shame: boolean };

/**
 * A filter from a link or a saved search, keeping only what this person can pick: someone who's
 * left, the core group or its night for a casual account, and the shelf of shame without one drop out.
 */
export function allowedFilter(f: ShelfFilter, allowed: Allowed): ShelfFilter {
  const people = new Set(allowed.people);
  const shame = f.shame && allowed.shame;
  const out: ShelfFilter = {
    ...f,
    owners: f.owners.filter((id) => people.has(id)),
    with: f.with.filter((id) => people.has(id)),
    played: f.played !== null && allowed.played.includes(f.played) ? f.played : null,
    shame,
    sort: f.sort,
  };
  return sortFits(out.sort, out) ? out : { ...out, sort: defaultSort(out) };
}

/** A name not already taken: "4 players", then "4 players (2)" */
export function freeName(name: string, taken: string[], max = 40): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = `${name.slice(0, max - suffix.length).trimEnd()}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

function playedMatches(g: FilterableGame, played: Played) {
  switch (played) {
    case "yes":
      return g.plays > 0;
    case "never":
      return g.plays === 0;
    case "core":
    case "casual":
      return g.nightPlays[played] > 0;
    case "new-core":
      return g.nightPlays.core === 0;
    case "new-casual":
      return g.nightPlays.casual === 0;
  }
}

/** BGG's categories and mechanics on these games, most common first, for picking one */
export function shelfTags(games: Pick<FilterableGame, "categories" | "mechanics">[]) {
  const tally = (pick: (g: (typeof games)[number]) => string[] | null) => {
    const counts = new Map<string, number>();
    for (const g of games) for (const t of pick(g) ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };
  return { categories: tally((g) => g.categories), mechanics: tally((g) => g.mechanics) };
}

export const formatWeight = (w: number) => w.toFixed(1);
export const formatMinutes = (m: number) => (m >= 120 && m % 60 === 0 ? `${m / 60} hours` : `${m} min`);

export const PLAYED_LABEL = (night: Record<Night, string>): Record<Played, string> => ({
  yes: "Played together",
  never: "Never played together",
  core: `Played at ${night.core}`,
  casual: `Played at ${night.casual}`,
  "new-core": `New to ${night.core}`,
  "new-casual": `New to ${night.casual}`,
});

export const MINE_LABEL: Record<Mine, string> = { unrated: "I haven't rated it", liked: "I love or like it", want: "I want to play it" };

export type FilterChip = { key: string; label: string; clear: Partial<ShelfFilter> };

/**
 * Each filter that's on, in a few words, with what turns it off: the removable chips over the
 * results, and a saved search's name. `names` gives people's and groups' names, and `nightNames`
 * the group's names for its nights, mid-sentence.
 */
export function filterChips(f: ShelfFilter, names: Map<string, string>, nightNames: Record<Night, string>): FilterChip[] {
  const who = (list: string[]) => list.map((id) => names.get(id) ?? "?").join(", ");
  const chips: (FilterChip | false)[] = [
    f.players !== null && {
      key: "players",
      label: `${f.players} ${f.players === 1 ? "player" : "players"}${f.fit === "best" ? ", best at it" : f.fit === "good" ? ", recommended" : f.fit === "only" ? " only" : ""}`,
      clear: { players: null, fit: "plays" },
    },
    f.time !== null && { key: "time", label: `Up to ${formatMinutes(f.time)}`, clear: { time: null } },
    (f.weightMin !== null || f.weightMax !== null) && {
      key: "weight",
      label:
        f.weightMin !== null && f.weightMax !== null
          ? `Weight ${formatWeight(f.weightMin)}–${formatWeight(f.weightMax)}`
          : f.weightMin !== null
            ? `Weight ${formatWeight(f.weightMin)}+`
            : `Weight up to ${formatWeight(f.weightMax!)}`,
      clear: { weightMin: null, weightMax: null },
    },
    f.owners.length > 0 && { key: "owners", label: `Owned by ${who(f.owners)}`, clear: { owners: [] } },
    f.with.length > 0 && { key: "with", label: `With ${who(f.with)}`, clear: { with: [] } },
    f.played !== null && { key: "played", label: PLAYED_LABEL(nightNames)[f.played], clear: { played: null } },
    f.mine !== null && { key: "mine", label: MINE_LABEL[f.mine], clear: { mine: null } },
    ...f.tags.map((t) => ({ key: `tag:${t}`, label: t, clear: { tags: f.tags.filter((x) => x !== t) } })),
    f.rating !== null && { key: "rating", label: `BGG ${f.rating}+`, clear: { rating: null } },
    f.mustPlay && { key: "must", label: f.with.length ? "One of them must play it" : "Someone must play it", clear: { mustPlay: false } },
    f.wanted && { key: "wanted", label: f.with.length ? "One of them wants it" : "Someone wants it", clear: { wanted: false } },
    f.noNopes && { key: "nonope", label: f.with.length ? "None of them said no" : "Nobody said no", clear: { noNopes: false } },
    f.bga && { key: "bga", label: "On BGA", clear: { bga: false } },
    f.shame && { key: "shame", label: "Shelf of shame", clear: { shame: false } },
  ];
  return chips.filter((c): c is FilterChip => c !== false);
}

/** The filter in a few words, for naming a saved one: "“root” · 4 players, best at it · Weight 1.0–2.5" */
export function describeFilter(f: ShelfFilter, names: Map<string, string>, nightNames: Record<Night, string>): string {
  return [f.q.trim() && `“${f.q.trim()}”`, ...filterChips(f, names, nightNames).map((c) => c.label)].filter(Boolean).join(" · ");
}
