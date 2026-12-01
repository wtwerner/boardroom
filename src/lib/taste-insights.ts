/**
 * Group taste: what people lean toward, alone and together, said only where the data
 * supports it. Pure and tested.
 *
 * Every claim here is a test. A leaning ("you rate Uwe Rosenberg's games above your usual")
 * needs at least three games and has to survive a false-discovery check across every feature
 * looked at, so a hundred mechanics tested at once don't turn up a few likes by luck. Two people
 * are called alike only when the interval around their correlation says so.
 */
import { correlation, discoveries, groupsDiffer, meanTest } from "./stats";
import { type GameFacts, qualityZ } from "./taste-model";

/** One person's scores on their own scale (taste-model's saidZ), by game */
export type PersonScores = { userId: string; z: Map<number, number> };

export type FeatureKind = "mechanic" | "category" | "designer" | "theme" | "series" | "component";

export type Leaning = {
  key: string;
  kind: FeatureKind;
  /** "Worker Placement", "Uwe Rosenberg", "Trains" */
  label: string;
  /** Games it rests on */
  n: number;
  /** Their average score on those games: 0 is their usual game, +1 a step above */
  mean: number;
  /** Survives the false-discovery check. Otherwise it's an early sign: unlikely by chance alone, but with this many features tested, a few will be */
  clear: boolean;
};

export type SharedLeaning = Omit<Leaning, "clear"> & { people: Record<string, { n: number; mean: number }> };

/** At least this many games before anything is said about a feature */
export const MIN_GAMES = 3;
/** The share of claims allowed to be luck */
const FALSE_DISCOVERY_RATE = 0.1;
/** An early sign: a p-value under this, shown as maybe */
const EARLY_SIGN = 0.05;

/** The features a game is described by, for taste: BGG's mechanics, categories, designers and some families */
export function tasteFeatures(g: GameFacts): { key: string; kind: FeatureKind; label: string }[] {
  const out: { key: string; kind: FeatureKind; label: string }[] = [];
  for (const m of g.mechanics ?? []) out.push({ key: `mechanic:${m}`, kind: "mechanic", label: m });
  for (const c of g.categories ?? []) out.push({ key: `category:${c}`, kind: "category", label: c });
  for (const d of g.designers ?? []) out.push({ key: `designer:${d}`, kind: "designer", label: d });
  for (const f of g.families ?? []) {
    const [prefix, ...rest] = f.split(": ");
    const label = rest.join(": ");
    if (!label) continue;
    if (prefix === "Theme") out.push({ key: `family:${f}`, kind: "theme", label });
    else if (prefix === "Game" || prefix === "Series") out.push({ key: `family:${f}`, kind: "series", label });
    else if (prefix === "Components") out.push({ key: `family:${f}`, kind: "component", label });
  }
  // BGG uses some names as both a mechanic and a category ("Deduction"): keep the mechanic
  const seen = new Set<string>();
  return out.filter((f) => {
    const id = f.label.toLowerCase();
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** "worker placement games", "Uwe Rosenberg's games", "train games", "Catan games", "games with miniatures" */
export function leaningPhrase(l: Pick<Leaning, "kind" | "label">) {
  switch (l.kind) {
    case "designer":
      return `${l.label}'s games`;
    case "component":
      return `games with ${l.label.toLowerCase()}`;
    case "series":
      return `${l.label} games`;
    default:
      return `${l.label} games`;
  }
}

function byFeature(scores: Map<number, number>, games: Map<number, GameFacts>) {
  const out = new Map<string, { kind: FeatureKind; label: string; zs: number[] }>();
  for (const [gameId, z] of scores) {
    const g = games.get(gameId);
    if (!g) continue;
    for (const f of tasteFeatures(g)) {
      const e = out.get(f.key) ?? { kind: f.kind, label: f.label, zs: [] };
      e.zs.push(z);
      out.set(f.key, e);
    }
  }
  return out;
}

/** What one person rates above or below their usual, where the data says so (or hints at it: `clear` is false), strongest first */
export function personLeanings(person: PersonScores, games: Map<number, GameFacts>): Leaning[] {
  const tested = [...byFeature(person.z, games)]
    .filter(([, f]) => f.zs.length >= MIN_GAMES)
    .map(([key, f]) => ({ key, kind: f.kind, label: f.label, ...meanTest(f.zs) }));
  const real = discoveries(
    tested.map((t) => t.p),
    FALSE_DISCOVERY_RATE,
  );
  return tested
    .map((t, i) => ({ ...t, clear: real[i] }))
    .filter((t) => t.clear || (t.p < EARLY_SIGN && t.n > MIN_GAMES))
    .map(({ key, kind, label, n, mean, clear }) => ({ key, kind, label, n, mean, clear }))
    .sort((a, b) => Math.abs(b.mean) * Math.sqrt(b.n) - Math.abs(a.mean) * Math.sqrt(a.n));
}

/**
 * What the group shares and what splits it. Shared: across everyone's games together the
 * feature sits clearly above (or below) people's usual, and nobody who's played two leans the
 * other way. Splits: people's averages differ more than chance explains, some above and some below.
 */
export function groupLeanings(people: PersonScores[], games: Map<number, GameFacts>) {
  const per = people.map((p) => ({ userId: p.userId, features: byFeature(p.z, games) }));
  const keys = new Set(per.flatMap((p) => [...p.features.keys()]));
  const rows = [...keys].flatMap((key) => {
    const groups = per.map((p) => ({ userId: p.userId, f: p.features.get(key) })).filter((g) => g.f);
    const all = groups.flatMap((g) => g.f!.zs);
    const withTwo = groups.filter((g) => g.f!.zs.length >= 2);
    if (all.length < 2 * MIN_GAMES || withTwo.length < 2) return [];
    const f = groups[0].f!;
    const pooled = meanTest(all);
    const peopleMeans = Object.fromEntries(withTwo.map((g) => [g.userId, { n: g.f!.zs.length, mean: g.f!.zs.reduce((a, b) => a + b, 0) / g.f!.zs.length }]));
    return [{ key, kind: f.kind, label: f.label, n: all.length, mean: pooled.mean, people: peopleMeans, pShared: pooled.p, pSplit: groupsDiffer(withTwo.map((g) => g.f!.zs)) }];
  });
  const shared = discoveries(
    rows.map((r) => r.pShared),
    FALSE_DISCOVERY_RATE,
  );
  const split = discoveries(
    rows.map((r) => r.pSplit),
    FALSE_DISCOVERY_RATE,
  );
  const means = (r: { people: Record<string, { mean: number }> }) => Object.values(r.people).map((p) => p.mean);
  const gap = (r: SharedLeaning) => Math.max(...means(r)) - Math.min(...means(r));
  const strip = (r: (typeof rows)[number]): SharedLeaning => ({ key: r.key, kind: r.kind, label: r.label, n: r.n, mean: r.mean, people: r.people });
  const strength = (r: SharedLeaning) => Math.abs(r.mean) * Math.sqrt(r.n);
  return {
    likes: rows.filter((r, i) => shared[i] && r.mean > 0 && Math.min(...means(r)) > 0).map(strip).sort((a, b) => strength(b) - strength(a)),
    dislikes: rows.filter((r, i) => shared[i] && r.mean < 0 && Math.max(...means(r)) < 0).map(strip).sort((a, b) => strength(b) - strength(a)),
    splits: rows
      .filter((r, i) => split[i] && Math.min(...means(r)) < -0.2 && Math.max(...means(r)) > 0.2)
      .map(strip)
      .sort((a, b) => gap(b) - gap(a)),
  };
}

/** Games two people must both have rated before they're called alike or not */
export const MIN_SHARED = 8;

export type Alike = { a: string; b: string; r: number; n: number; low: number; high: number; verdict: "very alike" | "alike" | "different" | "opposite" | "too soon to say" };

/** How alike two people's tastes are, from the games both have said something about */
export function alikeness(a: PersonScores, b: PersonScores): Alike | null {
  const shared = [...a.z.keys()].filter((id) => b.z.has(id));
  const c = correlation(
    shared.map((id) => a.z.get(id)!),
    shared.map((id) => b.z.get(id)!),
  );
  if (!c) return null;
  // The 90% interval decides: only call it when the whole interval agrees, and never on a handful of games
  const verdict = c.n < MIN_SHARED ? "too soon to say" : c.low > 0.4 ? "very alike" : c.low > 0 ? "alike" : c.high < -0.2 ? "opposite" : c.high < 0.2 ? "different" : "too soon to say";
  return { a: a.userId, b: b.userId, ...c, verdict };
}

/** How closely someone's taste follows BGG's crowd: the correlation of their scores with BGG's rating */
export function followsCrowd(person: PersonScores, games: Map<number, GameFacts>) {
  const pairs = [...person.z].flatMap(([id, z]) => {
    const g = games.get(id);
    const q = g ? qualityZ(g) : null;
    return q === null ? [] : [[z, q] as const];
  });
  return correlation(
    pairs.map((p) => p[0]),
    pairs.map((p) => p[1]),
  );
}

/** Weights from 1 to 5 the curve is drawn at */
export const WEIGHT_STEPS = Array.from({ length: 17 }, (_, i) => 1 + i * 0.25);
const BANDWIDTH = 0.4;

/**
 * How someone rates games by weight: at each weight, a smoothed average of their scores on games
 * near it, pulled toward their usual where there are few. Left out where under 2 games are near.
 */
export function weightCurve(person: PersonScores, games: Map<number, GameFacts>) {
  const pts = [...person.z].flatMap(([id, z]) => {
    const w = games.get(id)?.weight;
    return w ? [{ w, z }] : [];
  });
  const curve = WEIGHT_STEPS.map((at) => {
    let sw = 0;
    let sz = 0;
    for (const p of pts) {
      const k = Math.exp(-((p.w - at) ** 2) / (2 * BANDWIDTH ** 2));
      sw += k;
      sz += k * p.z;
    }
    return { weight: at, mean: sz / (sw + 1), games: sw };
  }).filter((p) => p.games >= 2);
  const best = curve.reduce<(typeof curve)[number] | null>((b, p) => (!b || p.mean > b.mean ? p : b), null);
  return { curve, sweetSpot: best && best.mean > 0.15 ? best.weight : null, games: pts.length };
}

/** Games several people have said something about, where they agree most and least */
export function agreement(people: PersonScores[], minPeople: number) {
  const byGame = new Map<number, Record<string, number>>();
  for (const p of people) for (const [id, z] of p.z) byGame.set(id, { ...byGame.get(id), [p.userId]: z });
  const rows = [...byGame]
    .filter(([, v]) => Object.keys(v).length >= 2)
    .map(([gameId, v]) => {
      const zs = Object.values(v);
      return { gameId, scores: v, spread: Math.max(...zs) - Math.min(...zs), mean: zs.reduce((a, b) => a + b, 0) / zs.length };
    });
  return {
    /** Everyone (or all but one) has said, and they're close: best loved first */
    agreed: rows.filter((r) => Object.keys(r.scores).length >= minPeople && r.spread < 1).sort((a, b) => b.mean - a.mean),
    /** Someone loves it and someone doesn't */
    split: rows.filter((r) => r.spread > 1.5).sort((a, b) => b.spread - a.spread),
  };
}
