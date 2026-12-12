import "server-only";
import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import { GUESS_SHOWN } from "@/config";
import { db, schema } from "@/db";
import type { Night, Tier } from "@/db/enums";
import type { Sentiment } from "@/db/enums";
import { type PlannerTaste, isLegacy } from "./night";
import { localDate } from "./nights";
import { MIN_UPCOMING_CHANCE, UPCOMING_PER_GROUP, type UpcomingKind, upcomingStatus } from "./upcoming";
import { type RankingLists, type ShelfGame, getMembers, getNightPeople, getShelf, getSuggestions, getTieredRankingLists, inCrowd } from "./queries";
import { crowdNeighbors } from "./crowd-store";
import { askValue, pickToAsk } from "./quick-rate";
import { NIGHT_TIER, gameTier } from "./tier";
import { type GameFacts, HYPER, type Said, type TasteModel, because, certainFace, faceOdds, fitTaste, newcomerScale, normalCdf, personalScales, predictFor, saidZ } from "./taste-model";
import { type Leaning, agreement, alikeness, followsCrowd, groupLeanings, personLeanings, weightCurve } from "./taste-insights";
import { type FaceOdds, type GuessShown, type SaidWords, type TasteReason, saysHow, shownChance } from "./taste-words";

/**
 * People need this many games with something said about them before their guesses are shown or
 * count toward the group's. With fewer, a guess is mostly the group's taste, not theirs.
 */
export const MIN_EVIDENCE = 6;

/** A person this unlikely to enjoy a game (and the model fairly sure of it) pulls the group's pick down: an average without misery */
export const MISERY_CHANCE = 0.25;
/** How hard: the group's score loses this much per point of chance someone falls below MISERY_CHANCE, shared over the group */
const MISERY_WEIGHT = 2;

/** Why a game is in the running */
export type Source =
  | { kind: "member"; userId: string | null; name: string | null }
  | { kind: "wishlist"; userIds: string[]; /** BGG's wishlist priority, the keenest: 1 must have … 4 thinking about it */ priority: number | null }
  | { kind: "hot" | "top" | "upcoming" };

export type Candidate = {
  game: {
    id: number;
    name: string;
    year: number | null;
    thumbnail: string | null;
    image: string | null;
    minPlayers: number | null;
    maxPlayers: number | null;
    minPlaytime: number | null;
    maxPlaytime: number | null;
    weight: number | null;
    /** Set by hand when a game's weight puts it in the wrong list */
    tier: Tier | null;
    bggRating: number | null;
    bggRank: number | null;
    designers: string[] | null;
  };
  fits: Record<string, MemberFit>;
  /** What group lists are sorted by */
  group: GroupChance;
  sources: Source[];
  ownerIds: string[];
  suggestion: { id: number; reason: string | null; score: number; myVote: number } | null;
  /** Members who marked it "not for me" */
  vetoedBy: string[];
  unplayed: boolean;
  /** On Coming up: which group, and where it stands as far as BGG says */
  upcoming: { kind: UpcomingKind; line: string } | null;
  /** Coming up, with no mechanics or categories on BGG to score it on, so its numbers mean nothing */
  unscored: boolean;
};

/** One person and one game: what they've said about it, or the model's guess (taste-model.ts). */
export type MemberFit = {
  /** 0–1: the chance they'd put it above their average game */
  chance: number;
  /** Expected score on their own scale: 0 their average game, +1 a step above */
  z: number;
  /** What they've said about it, when they have: then the chance isn't a guess */
  said: SaidWords | null;
  /** 0–1: how much the evidence narrows the guess (1 for something they said) */
  known: number;
  /** Why the model guesses what it does (only for games they haven't said anything about) */
  reasons: TasteReason[];
  /** The odds of each face: the face they gave, or what the guess says they'd likely give */
  odds?: FaceOdds;
};

/** The group's take on a game: how likely each is to enjoy it, averaged, and who probably won't */
export type GroupChance = {
  /** The average of everyone's chances: the share of the group you'd expect to enjoy it */
  chance: number;
  /** The average of the number each person shows (shownChance): what the group's number says */
  shown: number;
  of: number;
  /** What lists are sorted by: the shown average, less a penalty for anyone unlikely to enjoy it */
  score: number;
  /** Who's unlikely to enjoy it (under MISERY_CHANCE), least likely first */
  unlikely: string[];
};

export function groupChance(fits: [string, Pick<MemberFit, "chance" | "known" | "odds">][], shown: GuessShown = GUESS_SHOWN): GroupChance {
  if (!fits.length) return { chance: 0.5, shown: 0.5, of: 0, score: 0.5, unlikely: [] };
  const chance = fits.reduce((a, [, f]) => a + f.chance, 0) / fits.length;
  const average = fits.reduce((a, [, f]) => a + shownChance(f, shown), 0) / fits.length;
  // Only a guess the evidence backs counts as misery: a rough guess near the bottom is mostly doubt
  const miserable = fits.filter(([, f]) => f.chance < MISERY_CHANCE && f.known >= 0.15).sort((a, b) => a[1].chance - b[1].chance);
  const penalty = (MISERY_WEIGHT * miserable.reduce((a, [, f]) => a + (MISERY_CHANCE - f.chance), 0)) / fits.length;
  return { chance, shown: average, of: fits.length, score: average - penalty, unlikely: miserable.map(([id]) => id) };
}

/** Without enough casual night plays to learn from, it's taken to play games up to this weight */
const CASUAL_MAX_WEIGHT = 2.5;
/** Casual night plays it takes before its own games set the weight ceiling */
const CASUAL_WEIGHT_PLAYS = 8;

/** How many played at each of a night's last 30 plays */
const recentTableSizes = (night: Night) =>
  db
    .select({ n: db.$count(schema.playPlayer, eq(schema.playPlayer.playId, schema.play.id)) })
    .from(schema.play)
    .where(eq(schema.play.night, night))
    .orderBy(desc(schema.play.playedOn))
    .limit(30);

type NightGame = { minPlayers: number | null; maxPlayers: number | null; weight: number | null; tier?: Tier | null };


// ---------------------------------------------------------------------------
// Loading what people have said, and fitting the model to it
// ---------------------------------------------------------------------------

const gameColumns = {
  id: schema.game.id,
  name: schema.game.name,
  year: schema.game.year,
  thumbnail: schema.game.thumbnail,
  image: schema.game.image,
  minPlayers: schema.game.minPlayers,
  maxPlayers: schema.game.maxPlayers,
  minPlaytime: schema.game.minPlaytime,
  maxPlaytime: schema.game.maxPlaytime,
  weight: schema.game.weight,
  tier: schema.game.tier,
  bggRating: schema.game.bggRating,
  bggBayes: schema.game.bggBayes,
  bggRank: schema.game.bggRank,
  mechanics: schema.game.mechanics,
  categories: schema.game.categories,
  designers: schema.game.designers,
  families: schema.game.families,
  crowdVector: schema.game.crowdVector,
  crowdRaters: schema.game.crowdRaters,
};
const loadGames = () => db.select(gameColumns).from(schema.game);
type GameRow = Awaited<ReturnType<typeof loadGames>>[number];

/** In a ranking list's top or bottom 40%, for putting a ranking into words */
const rankWord = (position: number, of: number): SaidWords["rank"] => (of < 4 ? null : position < of * 0.4 ? "high" : position >= of * 0.6 ? "low" : null);

/** Everything each person has said about each game: where they rank it (among its own tier's games), their face, their own BGG rating. */
function collectSaid(
  lists: Record<Tier, RankingLists>,
  opinions: { userId: string; gameId: number; sentiment: Sentiment | null }[],
  collection: { userId: string; gameId: number; bggUserRating: number | null }[],
  people: Set<string>,
): Said[] {
  const said = new Map<string, Said>();
  const at = (userId: string, gameId: number) => {
    const key = `${userId}:${gameId}`;
    if (!said.has(key)) said.set(key, { userId, gameId });
    return said.get(key)!;
  };
  for (const tierLists of Object.values(lists)) {
    for (const [userId, ids] of Object.entries(tierLists)) if (people.has(userId)) ids.forEach((id, i) => (at(userId, id).rank = { position: i, of: ids.length }));
  }
  for (const o of opinions) if (o.sentiment && people.has(o.userId)) at(o.userId, o.gameId).sentiment = o.sentiment;
  for (const c of collection) if (c.bggUserRating && people.has(c.userId)) at(c.userId, c.gameId).bggRating = c.bggUserRating;
  return [...said.values()];
}

const wordsOf = (s: Said): SaidWords => ({ sentiment: s.sentiment ?? null, bgg: s.bggRating ?? null, rank: s.rank ? rankWord(s.rank.position, s.rank.of) : null });

/**
 * The taste model for these people, fitted to everything they've said, with what's needed to
 * read it: each said thing on its person's scale, and how many games each person has given it.
 */
async function loadTaste(people: { id: string }[], night: Night) {
  const ids = new Set(people.map((p) => p.id));
  const [lists, opinions, collection, allGames] = await Promise.all([
    getTieredRankingLists(night),
    db.select({ userId: schema.opinion.userId, gameId: schema.opinion.gameId, sentiment: schema.opinion.sentiment }).from(schema.opinion).where(inCrowd(schema.opinion.userId, night)),
    db.select().from(schema.collectionItem).where(inCrowd(schema.collectionItem.userId, night)),
    loadGames(),
  ]);
  const games = new Map(allGames.map((g) => [g.id, g]));
  const said = collectSaid(lists, opinions, collection, ids).filter((s) => games.has(s.gameId));
  // A big crowd keeps the model quick: each person's most telling games, up to about 1200 in all
  const model = fitTaste(said, games, HYPER, Math.max(40, Math.min(220, Math.floor(1200 / Math.max(1, ids.size)))));
  const scales = personalScales(said);
  const newcomer = newcomerScale(said);
  const saidBy = new Map(said.map((s) => [`${s.userId}:${s.gameId}`, s]));
  const evidence = new Map<string, number>();
  for (const s of said) evidence.set(s.userId, (evidence.get(s.userId) ?? 0) + 1);
  return { games, said, saidBy, scales, newcomer, model, evidence, opinions, collection };
}
type Taste = Awaited<ReturnType<typeof loadTaste>>;

/** Each person's scores by game, on their own scale */
function scoresOf(t: Taste, userId: string) {
  return new Map(t.said.filter((s) => s.userId === userId).map((s) => [s.gameId, saidZ(s, t.scales.get(userId)!)!]));
}

/** Their designers, with how they rate each one's games: for "You rate Uwe Rosenberg's games highly" */
function designerTaste(t: Taste, userId: string) {
  const out = new Map<string, number[]>();
  for (const [gameId, z] of scoresOf(t, userId)) for (const d of t.games.get(gameId)?.designers ?? []) out.set(d, [...(out.get(d) ?? []), z]);
  return out;
}

/** A pull this big (in score) from one game counts as a reason */
const REASON_PULL = 0.05;
/**
 * A game is named as "like" this one only when they have this much in common (taste-model's
 * likeness, 0–1). Below it, a loved game can still move the guess a lot by being as heavy or as
 * well rated on BGG, and naming it would say the games are alike when they aren't.
 */
const LIKENESS = 0.4;
/** Everything someone has said, pulling this much through weight alone, makes "games about this heavy" a reason */
const WEIGHT_PULL = 0.1;
/** Designers whose games someone rates this far from their usual, over 2 or more games, are a reason */
const DESIGNER_LEAN = 0.6;

/**
 * Fits for each person: what they said, or the model's guess with its reasons. The reasons are
 * the model's own: the games they've said something about that moved this guess the most, others'
 * takes on this very game, and designers they rate well above or below their usual.
 */
function fitsFor(t: Taste, people: string[], g: GameRow, opts: { withoutBgg?: boolean; reasons?: boolean } = {}): Record<string, MemberFit> {
  const facts: GameFacts = opts.withoutBgg ? { ...g, bggRating: null, bggBayes: null } : g;
  const guesses = predictFor(
    t.model,
    people.filter((id) => !t.saidBy.has(`${id}:${g.id}`)),
    facts,
  );
  const noiseSd = Math.sqrt(t.model.hyper.noise);
  return Object.fromEntries(
    people.map((id) => {
      const s = t.saidBy.get(`${id}:${g.id}`);
      const scale = t.scales.get(id) ?? t.newcomer;
      if (s) {
        const z = saidZ(s, scale)!;
        const odds = s.sentiment ? certainFace(s.sentiment) : faceOdds({ z, sd: noiseSd }, scale);
        return [id, { chance: normalCdf(z / noiseSd), z, said: wordsOf(s), known: 1, reasons: [], odds }];
      }
      const p = guesses.get(id)!;
      return [id, { chance: p.chance, z: p.z, said: null, known: p.known, reasons: opts.reasons === false ? [] : reasonsFor(t, t.model, id, facts), odds: faceOdds(p, scale) }];
    }),
  );
}

function reasonsFor(t: Taste, model: TasteModel, userId: string, g: GameFacts): TasteReason[] {
  const pulls = because(model, userId, g);
  const own = pulls.filter((p) => p.userId === userId && p.gameId !== g.id);
  const reason = (p: (typeof pulls)[number], tone: "good" | "bad"): TasteReason | null => {
    const said = t.saidBy.get(`${p.userId}:${p.gameId}`);
    const game = t.games.get(p.gameId);
    // Only what says how they feel about it: "which you have played" explains nothing
    return said && game && saysHow(wordsOf(said)) ? { kind: "similar", gameId: p.gameId, name: game.name, said: wordsOf(said), tone } : null;
  };
  // A liked game pulls up and a disliked one down; a game they're lukewarm on that happens to pull up isn't a reason.
  // Only a game that's like this one is named, the most by what they have in common.
  const alike = own.filter((p) => p.likeness >= LIKENESS);
  const good = alike.filter((p) => p.pull >= REASON_PULL && p.z > 0.3).sort((a, b) => b.alike - a.alike).slice(0, 2).map((p) => reason(p, "good"));
  const bad = alike.filter((p) => p.pull <= -REASON_PULL && p.z < -0.3).sort((a, b) => a.alike - b.alike).slice(0, 1).map((p) => reason(p, "bad"));
  const byWeight = own.reduce((sum, p) => sum + p.weight, 0);
  const weight: TasteReason[] = Math.abs(byWeight) >= WEIGHT_PULL ? [{ kind: "weight", tone: byWeight > 0 ? "good" : "bad" }] : [];
  const theirs = pulls
    .filter((p) => p.gameId === g.id && p.userId !== userId && Math.abs(p.pull) >= REASON_PULL / 2)
    .sort((a, b) => Math.abs(b.pull) - Math.abs(a.pull))
    .slice(0, 2)
    .map((p): TasteReason => ({ kind: "theirs", userId: p.userId, said: wordsOf(t.saidBy.get(`${p.userId}:${p.gameId}`)!), tone: p.z > 0 ? "good" : "bad" }))
    .filter((r) => r.kind === "theirs" && saysHow(r.said));
  const designers = designerTaste(t, userId);
  const byDesigner = (g.designers ?? []).flatMap((d): TasteReason[] => {
    const zs = designers.get(d) ?? [];
    if (zs.length < 2) return [];
    const mean = zs.reduce((a, b) => a + b, 0) / zs.length;
    return Math.abs(mean) >= DESIGNER_LEAN ? [{ kind: "designer", designer: d, games: zs.length, tone: mean > 0 ? "good" : "bad" }] : [];
  });
  const of = (rs: TasteReason[], tone: "good" | "bad") => rs.filter((r) => r.tone === tone);
  return [
    ...of(byDesigner, "good"),
    ...good,
    ...of(weight, "good"),
    ...of(theirs, "good"),
    ...of(byDesigner, "bad"),
    ...bad,
    ...of(weight, "bad"),
    ...of(theirs, "bad"),
  ].filter(
    (r): r is TasteReason => r !== null,
  );
}

// ---------------------------------------------------------------------------
// Discover
// ---------------------------------------------------------------------------

/**
 * Everything Discover shows: every candidate scored for each person and the group. Games for 2
 * players at most are left out unless `twoPlayer` is set. Board Game Arena's games are only scored
 * when `online` is set: that's hundreds of games only the Online page shows. The group's lists come
 * once per night, from the same scores, each fitting that night: its usual table size and its kind
 * of game (heavy games for the core group, lighter ones, no heavier than it usually plays, for the
 * casual night). `crowd` says whose taste: the core group's by default, or the casual night's
 * people (getNightPeople), with everyone's games as the shelf, for someone who only sees the casual night.
 */
export async function getRecommendations(meId: string, myPlayerId: number | null, opts: { twoPlayer?: boolean; online?: boolean; crowd?: Night } = {}) {
  const crowd = opts.crowd ?? "core";
  const members = await getNightPeople(crowd);
  const [taste, shelf, suggestions, catalog, groupPlays, myPlayed, coreTables, casualTables, onBga, casualWeights, upcomingRows] = await Promise.all([
    loadTaste(members, crowd),
    crowd === "casual" ? getShelf({ everyone: true }) : getShelf(),
    // The buy list and its ideas are the core group's
    crowd === "casual" ? [] : getSuggestions(meId),
    db.select().from(schema.catalogGame),
    db
      .select({ id: schema.play.gameId, times: count() })
      .from(schema.play)
      .where(and(isNotNull(schema.play.gameId), crowd === "casual" ? eq(schema.play.night, "casual") : undefined))
      .groupBy(schema.play.gameId),
    myPlayerId
      ? db
          .selectDistinct({ id: schema.play.gameId })
          .from(schema.playPlayer)
          .innerJoin(schema.play, eq(schema.play.id, schema.playPlayer.playId))
          .where(and(eq(schema.playPlayer.playerId, myPlayerId), isNotNull(schema.play.gameId)))
      : [],
    recentTableSizes("core"),
    recentTableSizes("casual"),
    opts.online ? db.selectDistinct({ id: schema.bgaGame.bggId }).from(schema.bgaGame).where(isNotNull(schema.bgaGame.bggId)) : [],
    db
      .select({ weight: schema.game.weight })
      .from(schema.play)
      .innerJoin(schema.game, eq(schema.game.id, schema.play.gameId))
      .where(and(eq(schema.play.night, "casual"), isNotNull(schema.game.weight))),
    db.select().from(schema.upcomingGame),
  ]);

  const { games, collection } = taste;
  const everyone = members.map((m) => m.id);
  const scored = everyone.filter((id) => (taste.evidence.get(id) ?? 0) >= MIN_EVIDENCE);
  const vetoes = new Map<number, string[]>();
  for (const o of taste.opinions) if (o.sentiment === "nope") vetoes.set(o.gameId, [...(vetoes.get(o.gameId) ?? []), o.userId]);

  const playedTimes = new Map(groupPlays.map((r) => [r.id!, r.times]));
  const playedByMe = new Set(myPlayed.map((r) => r.id!));
  const owners = new Map(shelf.map((g) => [g.id, g.ownerIds]));

  // Coming up: which games nobody owns are on it, and where each stands
  const today = localDate(new Date());
  const hotIds = new Set(catalog.filter((c) => c.source === "hot").map((c) => c.gameId));
  // A wishlist entry marked "don't buy this" (5) isn't wanting it
  const wishes = collection.filter((c) => c.wishlist && (c.wishlistPriority ?? 3) < 5);
  const wishlisted = new Set(wishes.map((c) => c.gameId));
  const upcomingSources = new Map(upcomingRows.map((u) => [u.gameId, u]));
  const upcoming = new Map<number, NonNullable<Candidate["upcoming"]>>();
  for (const id of new Set([...hotIds, ...wishlisted, ...upcomingSources.keys()])) {
    const g = games.get(id);
    if (!g || owners.has(id)) continue;
    const status = upcomingStatus({ year: g.year, source: upcomingSources.get(id) ?? null, trending: hotIds.has(id), wishlisted: wishlisted.has(id) }, today);
    if (status) upcoming.set(id, status);
  }

  const candidate = (gameId: number): Candidate | null => {
    const g = games.get(gameId);
    if (!g) return null;
    const soon = upcoming.get(gameId) ?? null;
    // This early, a game's BGG rating comes mostly from backers and fans, so it says little
    const fits = fitsFor(taste, everyone, g, { withoutBgg: Boolean(soon), reasons: false });
    return {
      game: { ...g, designers: g.designers ?? null },
      fits,
      group: groupChance(scored.map((id) => [id, fits[id]])),
      sources: [],
      ownerIds: owners.get(gameId) ?? [],
      suggestion: null,
      vetoedBy: vetoes.get(gameId) ?? [],
      unplayed: !playedTimes.has(gameId),
      upcoming: soon,
      unscored: Boolean(soon) && !g.mechanics?.length && !g.categories?.length && !g.designers?.length && !g.weight,
    };
  };
  /** Reasons are worked out only for the games shown: each looks through everything everyone has said */
  const explained = (list: Candidate[]) =>
    list.map((c) => {
      const g = games.get(c.game.id)!;
      const facts = c.upcoming ? { ...g, bggRating: null, bggBayes: null } : g;
      for (const [id, f] of Object.entries(c.fits)) if (!f.said) f.reasons = reasonsFor(taste, taste.model, id, facts);
      return c;
    });

  // Everything nobody owns, with where each idea came from
  const pool = new Map<number, Candidate>();
  const add = (gameId: number, source: Source) => {
    if (owners.has(gameId)) return;
    const c = pool.get(gameId) ?? candidate(gameId);
    if (!c) return;
    c.sources.push(source);
    pool.set(gameId, c);
  };
  for (const s of suggestions) {
    if (!s.bggId) continue;
    add(s.bggId, { kind: "member", userId: null, name: s.addedBy });
    const c = pool.get(s.bggId);
    if (c) c.suggestion = { id: s.id, reason: s.reason, score: s.score, myVote: s.myVote };
  }
  // Buying ideas come from wishlists and BGG's lists, besides members. Games people
  // used to own, rated on BGG or played elsewhere aren't ideas in themselves: nobody can bring them.
  const wishers = new Map<number, typeof wishes>();
  for (const c of wishes) wishers.set(c.gameId, [...(wishers.get(c.gameId) ?? []), c]);
  for (const [id, rows] of wishers) {
    const priorities = rows.map((r) => r.wishlistPriority).filter((p): p is number => p !== null);
    add(id, { kind: "wishlist", userIds: rows.map((r) => r.userId), priority: priorities.length ? Math.min(...priorities) : null });
  }
  for (const c of catalog) add(c.gameId, { kind: c.source });
  for (const id of upcoming.keys()) add(id, { kind: "upcoming" });

  // The usual table: median players across recent plays. Before any, everyone, plus two guests
  // on the casual night (as the planner starts it)
  const usualTable = (rows: { n: number }[], night: Night) => {
    const sizes = rows.map((t) => t.n).filter(Boolean).sort((a, b) => a - b);
    return sizes.length ? sizes[Math.floor(sizes.length / 2)] : night === "casual" ? members.length + 2 : Math.max(2, members.length);
  };
  // The casual night's ceiling: heavier than 4 in 5 of the games it has played is out
  const weights = casualWeights.map((w) => w.weight!).sort((a, b) => a - b);
  const casualCeiling = weights.length >= CASUAL_WEIGHT_PLAYS ? Math.round(weights[Math.floor(weights.length * 0.8)] * 10) / 10 : CASUAL_MAX_WEIGHT;
  const nightFit = (night: Night, tableSize: number, maxWeight: number | null) => {
    const seats = (g: NightGame) => (g.minPlayers ?? 1) <= tableSize && (g.maxPlayers ?? 99) >= tableSize;
    /** Seats the night's usual table and is its kind of game */
    const fits = (g: NightGame) =>
      seats(g) && gameTier({ weight: g.weight, tier: g.tier ?? null }) === NIGHT_TIER[night] && (maxWeight === null || (g.weight ?? 0) <= maxWeight);
    return {
      tableSize,
      maxWeight,
      fits,
      /** A game coming up may have no weight, which says nothing about it, so it's shown for every night it seats */
      fitsUpcoming: (g: NightGame) => (g.weight === null && !g.tier ? seats(g) : fits(g)),
    };
  };
  const byNight = { core: nightFit("core", usualTable(coreTables, "core"), null), casual: nightFit("casual", usualTable(casualTables, "casual"), casualCeiling) };

  const byMatch = (a: Candidate, b: Candidate) => b.group.score - a.group.score;
  const mine = (c: Candidate) => c.fits[meId]?.z ?? 0;
  const byMine = (a: Candidate, b: Candidate) => mine(b) - mine(a);
  // Games that top out at 2 players (or 1) are left out unless asked for: the group plays with more
  const forTheTable = (c: Candidate) => opts.twoPlayer || (c.game.maxPlayers ?? 99) > 2;
  const unowned = [...pool.values()].filter(forTheTable);
  const owned = shelf
    .map((g) => candidate(g.id))
    .filter((c): c is Candidate => c !== null)
    .filter(forTheTable);
  const notVetoedByMe = (c: Candidate) => !c.vetoedBy.includes(meId);
  // Turned down by enough of the group that it shouldn't be put forward
  const notWidelyVetoed = (c: Candidate) => c.vetoedBy.length < Math.max(2, scored.length / 2);
  // Hundreds of games come only from Coming up's sources; they stay on its tab
  const onlyComingUp = (c: Candidate) => c.sources.every((s) => s.kind === "upcoming");

  // On BGA, nobody owns it and the group hasn't played it: worth a try online. Any player count
  // fits, since two people can play online. Only games with BGG details can be scored.
  const bgaIds = new Set(onBga.map((r) => r.id!));
  const online = [...bgaIds]
    .filter((id) => !owners.has(id) && !playedTimes.has(id) && games.get(id)?.mechanics?.length)
    .map(candidate)
    .filter((c): c is Candidate => c !== null && notWidelyVetoed(c));

  const onBuyList = (c: Candidate) => c.suggestion !== null;
  /** How many want it: people with it on their BGG wishlist, plus Want it votes for the buy list */
  const wantCount = (c: Candidate) =>
    new Set(c.sources.flatMap((s) => (s.kind === "wishlist" ? s.userIds : []))).size + Math.max(0, c.suggestion?.score ?? 0);
  /** The keenest wishlist priority: a "must have" (1) before a "thinking about it" (4) */
  const keenest = (c: Candidate) => Math.min(9, ...c.sources.flatMap((s) => (s.kind === "wishlist" && s.priority ? [s.priority] : [])));
  const forNight = (night: Night) => {
    const { fits, ...table } = byNight[night];
    /** Worth keeping an eye on for this night: best match first, then any there's nothing to score on */
    const upcomingGames = unowned
      .filter((c) => c.upcoming && table.fitsUpcoming(c.game) && notWidelyVetoed(c) && (c.unscored || c.group.of === 0 || c.group.chance >= MIN_UPCOMING_CHANCE))
      .sort((a, b) => Number(a.unscored) - Number(b.unscored) || byMatch(a, b));
    const ofKind = (kind: UpcomingKind) => explained(upcomingGames.filter((c) => c.upcoming?.kind === kind).slice(0, UPCOMING_PER_GROUP));
    return {
      ...table,
      fits,
      upcoming: { opening: ofKind("opening"), crowdfunded: ofKind("crowdfunded"), new: ofKind("new") },
      /** Everything nobody owns that fits the night, best match first */
      more: explained(unowned.filter((c) => !onlyComingUp(c) && fits(c.game) && notWidelyVetoed(c)).sort(byMatch).slice(0, 18)),
      /** Games someone owns now that fit the night, best match first */
      shelf: explained(owned.filter((c) => fits(c.game) && notWidelyVetoed(c)).sort(byMatch).slice(0, 12)),
    };
  };

  return {
    members,
    scoredMemberIds: scored,
    evidence: Object.fromEntries(taste.evidence),
    nights: { core: forNight("core"), casual: forNight("casual") },
    group: {
      /** Games someone asked for, most wanted first */
      buyList: explained(unowned.filter(onBuyList).sort((a, b) => b.suggestion!.score - a.suggestion!.score || byMatch(a, b))),
      /** Everything people want that nobody owns, whatever night it suits: wishlists and the buy list, most wanted first */
      wanted: explained(unowned.filter((c) => onBuyList(c) || wantCount(c) > 0).sort((a, b) => wantCount(b) - wantCount(a) || keenest(a) - keenest(b) || byMatch(a, b))),
      /** Games on BGA nobody owns or has played with the group, best match first */
      online: explained(online.sort(byMatch).slice(0, 12)),
    },
    me: {
      more: explained(unowned.filter((c) => !onlyComingUp(c) && notVetoedByMe(c)).sort(byMine).slice(0, 18)),
      shelf: explained(owned.filter((c) => !playedByMe.has(c.game.id) && !c.fits[meId]?.said).sort(byMine).slice(0, 12)),
      enoughData: (taste.evidence.get(meId) ?? 0) >= MIN_EVIDENCE,
    },
  };
}

/**
 * The shelf of shame (Home's top ten, and a view on Shelf): games someone owns that the group has never played, on either night,
 * best bets first by the group's chance of liking them, as Discover scores them. Legacy games,
 * games for 2 players at most, games enough of the group turned down and anything less likely
 * than a coin flip are left out: these are the ones worth getting to the table.
 */
export async function getShelfOfShame(limit = 10, loaded?: ShelfGame[]) {
  const [shelf, members] = await Promise.all([loaded ?? getShelf(), getMembers()]);
  const taste = await loadTaste(members, "core");
  const vetoes = new Map<number, number>();
  for (const o of taste.opinions) if (o.sentiment === "nope") vetoes.set(o.gameId, (vetoes.get(o.gameId) ?? 0) + 1);
  const turnedDown = (id: number) => (vetoes.get(id) ?? 0) >= Math.max(2, members.length / 2);
  const scored = members.map((m) => m.id).filter((id) => (taste.evidence.get(id) ?? 0) >= MIN_EVIDENCE);
  const waiting = shelf.filter((g) => g.plays === 0 && (g.maxPlayers ?? 99) > 2 && !isLegacy(g) && !turnedDown(g.id));
  return waiting
    .map((g) => {
      const row = taste.games.get(g.id);
      const fits = row ? fitsFor(taste, scored, row, { reasons: false }) : {};
      return { ...g, tier: gameTier(g), group: groupChance(Object.entries(fits)) };
    })
    .filter((g) => g.group.of === 0 || g.group.chance >= 0.5)
    .sort((a, b) => b.group.score - a.group.score || (b.bggRating ?? 0) - (a.bggRating ?? 0))
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// The planner
// ---------------------------------------------------------------------------


/**
 * For the planner: how each of a night's people would take each of `gameIds`. What they've said
 * in the app or on BGG counts as itself; otherwise the model guesses, for people who've said
 * enough (MIN_EVIDENCE) for a guess to be theirs.
 */
export async function getPlannerTaste(gameIds: number[], night: Night = "core"): Promise<Record<number, Record<string, PlannerTaste>>> {
  // A casual night's planner counts the casual players coming too (inCrowd)
  const members = await getMembers(night);
  const taste = await loadTaste(members, night);
  const everyone = members.map((m) => m.id);
  const guessed = new Set(everyone.filter((id) => (taste.evidence.get(id) ?? 0) >= MIN_EVIDENCE));
  const out: Record<number, Record<string, PlannerTaste>> = {};
  for (const id of gameIds) {
    const g = taste.games.get(id);
    if (!g) continue;
    const who = everyone.filter((u) => guessed.has(u) || taste.saidBy.has(`${u}:${id}`));
    const fits = fitsFor(taste, who, g, { reasons: false });
    for (const [u, f] of Object.entries(fits)) {
      const s = taste.saidBy.get(`${u}:${id}`);
      (out[id] ??= {})[u] = { z: f.z, chance: f.chance, from: !s ? "guess" : s.sentiment || s.rank ? "app" : "bgg", said: f.said, known: f.known, odds: f.odds };
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Group taste
// ---------------------------------------------------------------------------

/** Group taste for a kind of night's people (getNightPeople): the core group's by default */
export async function getTasteInsights(night: Night = "core") {
  const members = await getNightPeople(night);
  const taste = await loadTaste(members, night);
  const counted = members.map((m) => m.id).filter((id) => (taste.evidence.get(id) ?? 0) >= MIN_EVIDENCE);
  const people = counted.map((userId) => ({ userId, z: scoresOf(taste, userId) }));
  const games = taste.games;
  const pairs = people.flatMap((a, i) => people.slice(i + 1).flatMap((b) => alikeness(a, b) ?? []));
  const agreed = agreement(people, Math.max(2, people.length - 1));
  const game = (id: number) => {
    const g = games.get(id)!;
    return { id, name: g.name, thumbnail: g.thumbnail };
  };
  return {
    members,
    insights: {
      evidence: Object.fromEntries(members.map((m) => [m.id, taste.evidence.get(m.id) ?? 0])),
      people: Object.fromEntries(
        people.map((p) => [
          p.userId,
          { leanings: personLeanings(p, games) as Leaning[], crowd: followsCrowd(p, games), weight: weightCurve(p, games) },
        ]),
      ),
      group: groupLeanings(people, games),
      pairs: pairs.sort((x, y) => y.r - x.r),
      agreedGames: agreed.agreed.slice(0, 6).map((r) => ({ game: game(r.gameId), scores: r.scores })),
      splitGames: agreed.split.slice(0, 6).map((r) => ({ game: game(r.gameId), scores: r.scores })),
    },
  };
}

export type Recommendations = Awaited<ReturnType<typeof getRecommendations>>;
export type TasteInsights = Awaited<ReturnType<typeof getTasteInsights>>["insights"];

// ---------------------------------------------------------------------------
// Quick rate: the games worth asking someone about
// ---------------------------------------------------------------------------

/**
 * The games most worth asking `userId` to rate (quick-rate.ts): ones they've likely played,
 * elsewhere or with the group, where the model is least sure of them. Leaves out what they've
 * already said, on the site or on BGG, and games they've said they haven't played.
 */
export async function getQuickRateQueue(userId: string, night: Night, n = 20) {
  const people = await getNightPeople(night);
  const [taste, skipped, raters, mine, shelf] = await Promise.all([
    loadTaste(people.some((p) => p.id === userId) ? people : [...people, { id: userId }], night),
    db.select({ gameId: schema.notPlayed.gameId }).from(schema.notPlayed).where(eq(schema.notPlayed.userId, userId)),
    db.select({ n: count() }).from(schema.crowdRater).where(isNotNull(schema.crowdRater.fetchedAt)),
    db.select().from(schema.collectionItem).where(eq(schema.collectionItem.userId, userId)),
    getShelf(night === "casual" ? { everyone: true } : {}),
  ]);
  const sampled = Math.max(1, raters[0].n);
  const skip = new Set(skipped.map((s) => s.gameId));
  const inCollection = new Set(mine.filter((c) => (c.own || c.prevOwned || c.wishlist) && !c.bggUserRating).map((c) => c.gameId));
  const onShelf = new Set(shelf.map((g) => g.id));
  const candidates = [...taste.games.values()].filter(
    (g) =>
      !taste.saidBy.has(`${userId}:${g.id}`) &&
      !skip.has(g.id) &&
      !isLegacy(g) &&
      ((g.crowdRaters ?? 0) >= 8 || (g.bggRank ?? Infinity) <= 500 || onShelf.has(g.id) || inCollection.has(g.id)),
  );
  // The model's doubt is only worked out for the likeliest-played games: it's the expensive part
  const rough = candidates
    .map((g) => ({ g, c: { gameId: g.id, crowdShare: (g.crowdRaters ?? 0) / sampled, bggRank: g.bggRank, inTheirCollection: inCollection.has(g.id), onTheShelf: onShelf.has(g.id), known: 0 } }))
    .sort((a, b) => askValue(b.c) - askValue(a.c))
    .slice(0, n * 5);
  const asked = pickToAsk(
    rough.map(({ g, c }) => ({ ...c, known: predictFor(taste.model, [userId], g).get(userId)!.known })),
    n,
  );
  return asked.map((a) => {
    const g = taste.games.get(a.gameId)!;
    return { id: g.id, name: g.name, year: g.year, thumbnail: g.thumbnail, image: g.image, weight: g.weight, bggRating: g.bggRating, onShelf: a.onTheShelf, inCollection: a.inTheirCollection };
  });
}

/**
 * One game, for its page: each of the night's people's take (what they said, or the model's guess
 * with its reasons) and the group's, plus the games BGG's crowd rates most like it.
 */
export async function getGameTaste(gameId: number, night: Night) {
  const people = await getNightPeople(night);
  const [taste, neighbors] = await Promise.all([loadTaste(people, night), crowdNeighbors(gameId)]);
  const g = taste.games.get(gameId);
  if (!g) return null;
  const counted = people.map((p) => p.id).filter((id) => (taste.evidence.get(id) ?? 0) >= MIN_EVIDENCE || taste.saidBy.has(`${id}:${gameId}`));
  const fits = fitsFor(taste, counted, g);
  return { people: people.filter((p) => counted.includes(p.id)), fits, group: groupChance(Object.entries(fits)), neighbors };
}
