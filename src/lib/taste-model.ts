/**
 * The taste model: how much each person would like each game, with how sure it is and why.
 * Pure, so it's tested and evaluated offline (scripts/eval-taste.ts) on the group's own data.
 *
 * 1. What someone has said about a game becomes one score on a common scale (z: 0 is their
 *    usual game, ±1 a typical step above or below it). Each source is read against that
 *    person's own use of it, since one person's 7 is another's 9: a ranking by where the game
 *    sits in their list (normal scores), a BGG rating against their own BGG average and spread,
 *    and a face by where that person's other games with that face sit.
 * 2. Those scores are modeled as a Gaussian process (a Bayesian hybrid recommender):
 *      score(person, game) = shared taste(game's features) + their own taste(game's features)
 *                          + the game itself (what everyone who's played it thinks) + noise
 *    The features are BGG's mechanics, categories, designers, families and sub-domains, its
 *    weight and its BGG rating. The shared part is what the group has in common, so someone
 *    with few ratings borrows it; their own part grows as their ratings disagree with the
 *    group's. The game's own part is collaborative: once others have played a game, their
 *    opinions of it count for everyone, beyond what its features say.
 * 3. A prediction comes with its uncertainty, so a guess from little evidence stays near
 *    "your usual game" and is called a rough guess. And it's a weighted sum of what people
 *    have said, so "because you love Brass" is the model's real reason, not a story told after.
 */
import type { Sentiment } from "@/db/enums";

export type GameFacts = {
  id: number;
  weight: number | null;
  mechanics: string[] | null;
  categories: string[] | null;
  designers?: string[] | null;
  families?: string[] | null;
  /** BGG's sub-domains it's ranked in ("strategygames", "familygames") */
  subdomains?: string[] | null;
  /** BGG's rating, best its Bayesian average (which pulls games few have rated toward 5.5) */
  bggRating?: number | null;
  bggBayes?: number | null;
  /** Its place in BGG's crowd taste (crowd.ts), and how many sampled raters that rests on */
  crowdVector?: number[] | null;
  crowdRaters?: number | null;
};

/** Everything one person has said about one game */
export type Said = {
  userId: string;
  gameId: number;
  /** Place in their ranking list (0 = top) and the list's length */
  rank?: { position: number; of: number };
  sentiment?: Sentiment | null;
  /** Their own BGG rating, 1–10 */
  bggRating?: number | null;
};

// ---------------------------------------------------------------------------
// 1. One scale for everything people say
// ---------------------------------------------------------------------------

/** Where each face sits, in z, before a person's own faces say otherwise (from the group's data) */
export const FACE_Z: Record<Sentiment, number> = { love: 0.9, like: 0.05, meh: -0.75, nope: -1.3 };
/** Pseudo-ratings pulling a person's BGG average and spread toward a typical rater's */
const BGG_PRIOR_N = 8;
const BGG_TYPICAL = { mean: 7.2, sd: 1.25 };
/** Pseudo-games pulling where someone's faces sit toward FACE_Z */
const FACE_PRIOR_N = 6;

/** Inverse of the standard normal CDF (Acklam's approximation, good to about 1e-9) */
export function probit(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -probit(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Standard normal CDF */
export function normalCdf(x: number): number {
  // Abramowitz and Stegun 7.1.26 on erf, error under 1.5e-7
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** A place in a ranked list as a normal score: the top of a long list is about +2, the middle 0 */
export const rankZ = (position: number, of: number) => (of > 1 ? probit((of - position - 0.5) / of) : 0);

export type Scale = {
  bgg: { mean: number; sd: number } | null;
  faces: Record<Sentiment, number>;
  /** Where each face starts on their scale, for the odds of each face (faceOdds) */
  cuts: FaceCuts;
};

/** A score above `love` would be a love, above `like` a like or better, above `meh` a meh or better */
export type FaceCuts = { love: number; like: number; meh: number };

/** Pseudo-faces pulling how often someone gives each face toward how often the group does */
const SHARE_PRIOR_N = 10;

/**
 * Where each face starts: placed so the shares of each face match how often this person gives it
 * (shrunk toward the group's), reading their scores as roughly normal, as rankings are. Measured
 * with `pnpm eval:taste`, this came true where cuts halfway between where their faces sit didn't:
 * most of what people rate they like, so a like starts well below their average game.
 */
function faceCuts(counts: Record<Sentiment, number>, group: Record<Sentiment, number>): FaceCuts {
  const n = counts.love + counts.like + counts.meh + counts.nope;
  const g = group.love + group.like + group.meh + group.nope || 1;
  const share = (f: Sentiment) => (counts[f] + (SHARE_PRIOR_N * group[f]) / g) / (n + SHARE_PRIOR_N);
  const clamp = (p: number) => Math.min(0.99, Math.max(0.01, p));
  return {
    meh: probit(clamp(share("nope"))),
    like: probit(clamp(share("nope") + share("meh"))),
    love: probit(clamp(share("nope") + share("meh") + share("like"))),
  };
}

/**
 * The odds of each face from a guess on someone's scale: what they'd likely say if they played
 * it. `sd` should include how much one rating wobbles, as taste-model's predictions do.
 */
export function faceOdds(p: { z: number; sd: number }, scale: Scale): Record<Sentiment, number> {
  const above = (cut: number) => 1 - normalCdf((cut - p.z) / p.sd);
  const love = above(scale.cuts.love);
  const likeUp = above(scale.cuts.like);
  const mehUp = above(scale.cuts.meh);
  return { love, like: likeUp - love, meh: mehUp - likeUp, nope: 1 - mehUp };
}

/** How each person uses each way of saying: their BGG average and spread, and where their faces sit */
export function personalScales(said: Said[]): Map<string, Scale> {
  const byUser = new Map<string, Said[]>();
  for (const s of said) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);
  const out = new Map<string, Scale>();
  const count = (ss: Said[]) => {
    const c: Record<Sentiment, number> = { love: 0, like: 0, meh: 0, nope: 0 };
    for (const s of ss) if (s.sentiment) c[s.sentiment]++;
    return c;
  };
  const group = count(said);
  for (const [userId, own] of byUser) {
    const ratings = own.map((s) => s.bggRating).filter((r): r is number => !!r);
    const n = ratings.length;
    const mean = (ratings.reduce((a, b) => a + b, 0) + BGG_PRIOR_N * BGG_TYPICAL.mean) / (n + BGG_PRIOR_N);
    const ss = ratings.reduce((a, r) => a + (r - mean) ** 2, 0);
    const sd = Math.sqrt((ss + BGG_PRIOR_N * BGG_TYPICAL.sd ** 2) / (n + BGG_PRIOR_N));
    const bgg = n ? { mean, sd } : null;
    // Where this person's faces sit among their own rankings and BGG ratings
    const faces = { ...FACE_Z };
    for (const face of Object.keys(FACE_Z) as Sentiment[]) {
      const zs = own.filter((s) => s.sentiment === face).flatMap((s) => {
        const z = otherZ(s, bgg);
        return z === null ? [] : [z];
      });
      faces[face] = (zs.reduce((a, b) => a + b, 0) + FACE_PRIOR_N * FACE_Z[face]) / (zs.length + FACE_PRIOR_N);
    }
    // Faces are ordered: a love never sits below a like
    faces.like = Math.min(faces.like, faces.love);
    faces.meh = Math.min(faces.meh, faces.like);
    faces.nope = Math.min(faces.nope, faces.meh);
    out.set(userId, { bgg, faces, cuts: faceCuts(count(own), group) });
  }
  return out;
}

/** The scale for someone who hasn't said anything yet: the group's habits, as personalScales shrinks toward them */
export function newcomerScale(said: Said[]): Scale {
  const nobody = "\u0000newcomer";
  return personalScales([...said, { userId: nobody, gameId: -1 }]).get(nobody)!;
}

/** The odds of each face once they've given one: that face, for certain */
export const certainFace = (face: Sentiment): Record<Sentiment, number> => ({ love: 0, like: 0, meh: 0, nope: 0, [face]: 1 });

/** The score from rankings and BGG ratings alone, for placing faces */
function otherZ(s: Said, bgg: Scale["bgg"]): number | null {
  const zs: number[] = [];
  if (s.rank) zs.push(rankZ(s.rank.position, s.rank.of));
  if (s.bggRating && bgg) zs.push((s.bggRating - bgg.mean) / bgg.sd);
  return zs.length ? zs.reduce((a, b) => a + b, 0) / zs.length : null;
}

/** One score for what someone said about a game: the average of each way they said it, on their own scale */
export function saidZ(s: Said, scale: Scale): number | null {
  const zs: number[] = [];
  if (s.rank) zs.push(rankZ(s.rank.position, s.rank.of));
  if (s.bggRating && scale.bgg) zs.push(Math.max(-2.5, Math.min(2.5, (s.bggRating - scale.bgg.mean) / scale.bgg.sd)));
  if (s.sentiment) zs.push(scale.faces[s.sentiment]);
  return zs.length ? zs.reduce((a, b) => a + b, 0) / zs.length : null;
}

// ---------------------------------------------------------------------------
// 2. The model
// ---------------------------------------------------------------------------

export type Hyper = {
  /** Variance of the group's shared taste in features */
  shared: number;
  /** Variance of each person's own taste on top of it */
  own: number;
  /** Variance of a game's own pull, beyond its features (what everyone who's played it thinks) */
  item: number;
  /** Noise: how much one rating wobbles */
  noise: number;
  /** How much each kind of feature counts toward two games being alike (they sum to the content similarity) */
  kinds: { mechanic: number; category: number; designer: number; family: number; subdomain: number; weight: number; quality: number; crowd: number };
  /** How far apart two weights can be and still count as alike */
  weightScale: number;
};

/** Tuned on the group's own data by scripts/eval-taste.ts */
export const HYPER: Hyper = {
  shared: 0.1,
  own: 0.35,
  item: 0.3,
  noise: 0.45,
  // BGG's crowd (crowd.ts) is off: on the group's data, with 160 sampled raters, it didn't improve the
  // guesses (pnpm eval:taste, BLENDS=…), though it powers a game's "Fans also rate highly". Measure again as the sample grows.
  kinds: { mechanic: 0.125, category: 0.06, designer: 0.15, family: 0.06, subdomain: 0, weight: 0.24, quality: 0.1, crowd: 0 },
  weightScale: 0.3,
};

/** BGG families that don't say what a game is like: admin, digital versions, crowdfunding, where it's from, who made it */
const NOT_TASTE_FAMILY = /^(Admin|Digital Implementations|Crowdfunding|Country|Versions & Editions|Misc|Containers|Continents|Region|Cities|Islands|Rivers|Holidays|Authors)\b/;

type Vec = Map<string, number>;
type Encoded = {
  sets: Record<"mechanic" | "category" | "designer" | "family" | "subdomain", Vec>;
  weight: number | null;
  quality: number | null;
  /** The crowd vector at unit length, shrunk by how few raters it rests on */
  crowd: number[] | null;
};

/** Raters at which a crowd vector counts half: a game few sampled raters have rated says less about who'd like it */
const CROWD_HALF = 20;

const unitSet = (keys: string[], vocab: Set<string> | null): Vec => {
  const ks = [...new Set(keys)].filter((k) => !vocab || vocab.has(k));
  const v = 1 / Math.sqrt(ks.length || 1);
  return new Map(ks.map((k) => [k, v]));
};
const dotVec = (a: Vec, b: Vec) => {
  if (a.size > b.size) [a, b] = [b, a];
  let s = 0;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (w) s += v * w;
  }
  return s;
};

/** BGG's rating, standardised: most loved games sit between 6.5 and 8.5 */
export const qualityZ = (g: GameFacts) => {
  const r = g.bggBayes ?? (g.bggRating ? 5.5 + (g.bggRating - 5.5) * 0.85 : null);
  return r ? Math.max(-3, Math.min(3, (r - 7) / 0.6)) : null;
};

export type Vocab = Set<string>;

/** Features that appear in at least two games: one game's alone is the game itself, which the item term covers */
export function buildVocab(games: GameFacts[]): Vocab {
  const n = new Map<string, number>();
  for (const g of games) for (const k of rawKeys(g)) n.set(k, (n.get(k) ?? 0) + 1);
  return new Set([...n].filter(([, c]) => c >= 2).map(([k]) => k));
}

function rawKeys(g: GameFacts) {
  return [
    ...(g.mechanics ?? []).map((m) => `mechanic:${m}`),
    ...(g.categories ?? []).map((c) => `category:${c}`),
    ...(g.designers ?? []).filter((d) => d !== "(Uncredited)").map((d) => `designer:${d}`),
    ...(g.families ?? []).filter((f) => !NOT_TASTE_FAMILY.test(f)).map((f) => `family:${f}`),
    ...(g.subdomains ?? []).map((s) => `subdomain:${s}`),
  ];
}

function encode(g: GameFacts, vocab: Vocab): Encoded {
  const keys = rawKeys(g);
  const of = (kind: string) => unitSet(keys.filter((k) => k.startsWith(`${kind}:`)), vocab);
  return {
    sets: { mechanic: of("mechanic"), category: of("category"), designer: of("designer"), family: of("family"), subdomain: of("subdomain") },
    weight: g.weight || null,
    quality: qualityZ(g),
    crowd: crowdUnit(g),
  };
}

function crowdUnit(g: GameFacts): number[] | null {
  const v = g.crowdVector;
  if (!v?.length || !g.crowdRaters) return null;
  const norm = Math.sqrt(v.reduce((a, x) => a + x * x, 0));
  if (!norm) return null;
  const sure = Math.sqrt(g.crowdRaters / (g.crowdRaters + CROWD_HALF));
  return v.map((x) => (x / norm) * sure);
}

/** How alike two games are, from 0 to about 1 (a game with itself) */
function contentSim(a: Encoded, b: Encoded, h: Hyper): number {
  const p = simParts(a, b, h);
  return p.alike + p.weight + p.quality;
}

/**
 * contentSim in its three parts: what the games have in common (mechanics, themes, designers,
 * and which BGG raters like them), how close their weights are, and BGG's rating of both. Only
 * the first says one game is like the other; the others hold for any game as heavy or as well rated.
 */
function simParts(a: Encoded, b: Encoded, h: Hyper) {
  const k = h.kinds;
  let alike =
    k.mechanic * dotVec(a.sets.mechanic, b.sets.mechanic) +
    k.category * dotVec(a.sets.category, b.sets.category) +
    k.designer * dotVec(a.sets.designer, b.sets.designer) +
    k.family * dotVec(a.sets.family, b.sets.family) +
    k.subdomain * dotVec(a.sets.subdomain, b.sets.subdomain);
  // Games the same BGG raters rate highly together: a dot product of vectors, so it stays a valid kernel
  if (a.crowd && b.crowd && k.crowd) alike += k.crowd * a.crowd.reduce((t, x, i) => t + x * b.crowd![i], 0);
  const weight = a.weight && b.weight ? k.weight * Math.exp(-((a.weight - b.weight) ** 2) / (2 * h.weightScale ** 2)) : 0;
  // Quality is a slope, not a likeness: better-rated games are liked more, by an amount the data sets
  const quality = a.quality !== null && b.quality !== null ? k.quality * a.quality * b.quality : 0;
  return { alike, weight, quality };
}

export type Observation = { userId: string; gameId: number; z: number };

export type TasteModel = {
  hyper: Hyper;
  obs: Observation[];
  /** (K + noise)⁻¹ y */
  alpha: Float64Array;
  /** Cholesky factor of K + noise, row-major lower triangle */
  chol: Float64Array;
  vocab: Vocab;
  encoded: Map<number, Encoded>;
  scales: Map<string, Scale>;
};

/**
 * Fits the model to everything people have said. `games` must include every game in `said`
 * (others are skipped). Each person's games past `maxPerUser` keep their rankings and faces
 * first, then the BGG ratings furthest from their average, which say the most.
 */
export function fitTaste(said: Said[], games: Map<number, GameFacts>, hyper: Hyper = HYPER, maxPerUser = 220): TasteModel {
  const scales = personalScales(said);
  let obs: Observation[] = [];
  const perUser = new Map<string, (Observation & { inApp: boolean })[]>();
  for (const s of said) {
    if (!games.has(s.gameId)) continue;
    const z = saidZ(s, scales.get(s.userId)!);
    if (z === null) continue;
    perUser.set(s.userId, [...(perUser.get(s.userId) ?? []), { userId: s.userId, gameId: s.gameId, z, inApp: !!(s.rank || s.sentiment) }]);
  }
  for (const list of perUser.values()) {
    list.sort((a, b) => Number(b.inApp) - Number(a.inApp) || Math.abs(b.z) - Math.abs(a.z));
    obs = obs.concat(list.slice(0, maxPerUser).map((o) => ({ userId: o.userId, gameId: o.gameId, z: o.z })));
  }

  const vocab = buildVocab([...new Set(obs.map((o) => o.gameId))].map((id) => games.get(id)!));
  const encoded = new Map<number, Encoded>();
  for (const o of obs) if (!encoded.has(o.gameId)) encoded.set(o.gameId, encode(games.get(o.gameId)!, vocab));

  const n = obs.length;
  const K = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      const v = kernel(obs[i], obs[j], encoded.get(obs[i].gameId)!, encoded.get(obs[j].gameId)!, hyper) + (i === j ? hyper.noise : 0);
      K[i * n + j] = v;
      K[j * n + i] = v;
    }
  }
  const chol = cholesky(K, n);
  const alpha = cholSolve(chol, n, Float64Array.from(obs.map((o) => o.z)));
  return { hyper, obs, alpha, chol, vocab, encoded, scales };
}

function kernel(a: { userId: string; gameId: number }, b: { userId: string; gameId: number }, ea: Encoded, eb: Encoded, h: Hyper) {
  const sim = contentSim(ea, eb, h);
  return sim * (h.shared + (a.userId === b.userId ? h.own : 0)) + (a.gameId === b.gameId ? h.item : 0);
}

export type Prediction = {
  /** Expected score: 0 is their average game, +1 a step above */
  z: number;
  /** Standard deviation of what they'd actually say, including how much one rating wobbles */
  sd: number;
  /** The chance they'd put it above their average game */
  chance: number;
  /** 0–1: how much of the doubt about this game the evidence has cleared (0 = nothing to go on) */
  known: number;
};

/** What the model expects `userId` to think of `g`. Leave out `withSpread` to skip the uncertainty (cheaper). */
export function predict(model: TasteModel, userId: string, g: GameFacts, withSpread = true): Prediction {
  const e = model.encoded.get(g.id) ?? encode(g, model.vocab);
  const k = kVector(model, userId, g.id, e);
  let z = 0;
  for (let i = 0; i < k.length; i++) z += k[i] * model.alpha[i];
  const prior = kernel({ userId, gameId: g.id }, { userId, gameId: g.id }, e, e, model.hyper);
  let variance = prior;
  if (withSpread) {
    const v = forwardSolve(model.chol, k.length, k);
    variance = Math.max(0, prior - v.reduce((s, x) => s + x * x, 0));
  }
  const sd = Math.sqrt(variance + model.hyper.noise);
  return { z, sd, chance: normalCdf(z / sd), known: 1 - variance / prior };
}

/**
 * predict for several people at once: the game is compared with the games people have said
 * something about once, not once per person.
 */
export function predictFor(model: TasteModel, userIds: string[], g: GameFacts, withSpread = true): Map<string, Prediction> {
  const e = model.encoded.get(g.id) ?? encode(g, model.vocab);
  const sims = similarities(model, e);
  const out = new Map<string, Prediction>();
  const h = model.hyper;
  const self = contentSim(e, e, h);
  for (const userId of userIds) {
    const k = new Float64Array(model.obs.length);
    let z = 0;
    model.obs.forEach((o, i) => {
      k[i] = sims.get(o.gameId)! * (h.shared + (o.userId === userId ? h.own : 0)) + (o.gameId === g.id ? h.item : 0);
      z += k[i] * model.alpha[i];
    });
    const prior = self * (h.shared + h.own) + h.item;
    let variance = prior;
    if (withSpread) {
      const v = forwardSolve(model.chol, k.length, k);
      variance = Math.max(0, prior - v.reduce((s, x) => s + x * x, 0));
    }
    const sd = Math.sqrt(variance + h.noise);
    out.set(userId, { z, sd, chance: normalCdf(z / sd), known: 1 - variance / prior });
  }
  return out;
}

function similarities(model: TasteModel, e: Encoded) {
  const sims = new Map<number, number>();
  for (const [id, other] of model.encoded) sims.set(id, contentSim(other, e, model.hyper));
  return sims;
}

function kVector(model: TasteModel, userId: string, gameId: number, e: Encoded) {
  const sims = new Map<number, number>();
  const k = new Float64Array(model.obs.length);
  model.obs.forEach((o, i) => {
    let s = sims.get(o.gameId);
    if (s === undefined) {
      s = contentSim(model.encoded.get(o.gameId)!, e, model.hyper);
      sims.set(o.gameId, s);
    }
    k[i] = s * (model.hyper.shared + (o.userId === userId ? model.hyper.own : 0)) + (o.gameId === gameId ? model.hyper.item : 0);
  });
  return k;
}

/** Each game's likeness to itself, the scale `likeness` is read on */
const selfAlike = new WeakMap<Encoded, number>();
function alikeWithSelf(e: Encoded, h: Hyper) {
  let v = selfAlike.get(e);
  if (v === undefined) {
    v = simParts(e, e, h).alike;
    selfAlike.set(e, v);
  }
  return v;
}

export type Pull = {
  userId: string;
  gameId: number;
  z: number;
  /** How much it moved the prediction */
  pull: number;
  /** The part of `pull` from what the two games have in common: the part that makes it "like" this game */
  alike: number;
  /** The part from how close their weights are */
  weight: number;
  /** How much the two games have in common, from 0 (nothing) to 1 (the same mechanics, themes and designers) */
  likeness: number;
};

/**
 * Why the model expects what it does: each thing someone said, and how much it moved this
 * prediction. The prediction is exactly the sum of these, so the biggest are the real reasons.
 * Each pull is split by where it comes from, since a game can move a guess a lot only because
 * it's as heavy, or as well rated on BGG, without being anything like it.
 */
export function because(model: TasteModel, userId: string, g: GameFacts): Pull[] {
  const e = model.encoded.get(g.id) ?? encode(g, model.vocab);
  const h = model.hyper;
  const own = alikeWithSelf(e, h);
  const parts = new Map<number, ReturnType<typeof simParts> & { likeness: number }>();
  return model.obs
    .map((o, i) => {
      let p = parts.get(o.gameId);
      if (!p) {
        const other = model.encoded.get(o.gameId)!;
        const sp = simParts(other, e, h);
        const norm = Math.sqrt(own * alikeWithSelf(other, h));
        p = { ...sp, likeness: norm ? sp.alike / norm : 0 };
        parts.set(o.gameId, p);
      }
      const scale = (h.shared + (o.userId === userId ? h.own : 0)) * model.alpha[i];
      const k = (p.alike + p.weight + p.quality) * (h.shared + (o.userId === userId ? h.own : 0)) + (o.gameId === g.id ? h.item : 0);
      return { ...o, pull: k * model.alpha[i], alike: p.alike * scale, weight: p.weight * scale, likeness: p.likeness };
    })
    .filter((r) => r.pull !== 0);
}

// ---------------------------------------------------------------------------
// Linear algebra: small dense Cholesky
// ---------------------------------------------------------------------------

function cholesky(A: Float64Array, n: number): Float64Array {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * n + j];
      const ri = i * n;
      const rj = j * n;
      for (let k = 0; k < j; k++) s -= L[ri + k] * L[rj + k];
      if (i === j) L[ri + i] = Math.sqrt(Math.max(s, 1e-10));
      else L[ri + j] = s / L[rj + j];
    }
  }
  return L;
}

function forwardSolve(L: Float64Array, n: number, b: Float64Array) {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    const ri = i * n;
    for (let k = 0; k < i; k++) s -= L[ri + k] * y[k];
    y[i] = s / L[ri + i];
  }
  return y;
}

function cholSolve(L: Float64Array, n: number, b: Float64Array) {
  const y = forwardSolve(L, n, b);
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}

/** Log marginal likelihood of the data under the model: for tuning HYPER offline */
export function logEvidence(model: TasteModel) {
  const n = model.obs.length;
  let logDet = 0;
  for (let i = 0; i < n; i++) logDet += Math.log(model.chol[i * n + i]);
  const fit = model.obs.reduce((s, o, i) => s + o.z * model.alpha[i], 0);
  return -0.5 * fit - logDet - (n / 2) * Math.log(2 * Math.PI);
}
