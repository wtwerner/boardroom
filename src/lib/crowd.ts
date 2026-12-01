/**
 * What BGG's crowd says about which games go together: "people who rate Brass highly rate Ark
 * Nova highly too". Pure and tested.
 *
 * A sample of BGG raters (people who've rated the group's games, found a random page at a time)
 * have their ratings read against their own average and spread, like the group's. A matrix
 * factorization (alternating least squares) then gives each game a short vector, its place in
 * the crowd's taste: games the same people rate above their usual end up pointing the same way.
 * The taste model compares games by these vectors alongside their mechanics and designers, and a
 * game's page lists the games nearest it.
 */

export type CrowdRating = { rater: string; gameId: number; rating: number };

export type CrowdVector = { vector: number[]; raters: number };

/** Dimensions of a game's crowd vector */
export const CROWD_DIMENSIONS = 12;
/** Raters a game needs before it gets a vector */
export const MIN_CROWD_RATERS = 8;
/** Ratings a rater needs (among the games kept) before they count */
const MIN_RATER_RATINGS = 10;
/** Ridge penalty: keeps a game few have rated near the middle */
const LAMBDA = 4;
const ITERATIONS = 14;

/** A stable small pseudo-random number generator, so the same ratings always give the same vectors */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) - 0.5;
}

/** Solves (A + λI) x = b for a small symmetric positive-definite A, by Cholesky */
function solve(A: Float64Array, b: Float64Array, k: number, lambda: number): Float64Array {
  const L = new Float64Array(k * k);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * k + j] + (i === j ? lambda : 0);
      for (let m = 0; m < j; m++) s -= L[i * k + m] * L[j * k + m];
      L[i * k + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j * k + j];
    }
  }
  const y = new Float64Array(k);
  for (let i = 0; i < k; i++) {
    let s = b[i];
    for (let m = 0; m < i; m++) s -= L[i * k + m] * y[m];
    y[i] = s / L[i * k + i];
  }
  const x = new Float64Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let s = y[i];
    for (let m = i + 1; m < k; m++) s -= L[m * k + i] * x[m];
    x[i] = s / L[i * k + i];
  }
  return x;
}

/**
 * Each game's crowd vector from the sampled raters' ratings. Ratings are read against each
 * rater's own average and spread first, so a generous rater's 8 and a harsh rater's 6 can mean
 * the same. Games under MIN_CROWD_RATERS raters, and raters with too few of the kept games, are left out.
 */
export function factorize(ratings: CrowdRating[], k = CROWD_DIMENSIONS): Map<number, CrowdVector> {
  // Keep games enough people rated, then raters with enough of those games (once more, as dropping one changes the other)
  let rows = ratings;
  for (let pass = 0; pass < 2; pass++) {
    const perGame = new Map<number, number>();
    for (const r of rows) perGame.set(r.gameId, (perGame.get(r.gameId) ?? 0) + 1);
    rows = rows.filter((r) => perGame.get(r.gameId)! >= MIN_CROWD_RATERS);
    const perRater = new Map<string, number>();
    for (const r of rows) perRater.set(r.rater, (perRater.get(r.rater) ?? 0) + 1);
    rows = rows.filter((r) => perRater.get(r.rater)! >= MIN_RATER_RATINGS);
  }
  if (!rows.length) return new Map();

  // Each rater's ratings on their own scale
  const byRater = new Map<string, { gameId: number; rating: number }[]>();
  for (const r of rows) byRater.set(r.rater, [...(byRater.get(r.rater) ?? []), r]);
  const raterIds = [...byRater.keys()].sort();
  const gameIds = [...new Set(rows.map((r) => r.gameId))].sort((a, b) => a - b);
  const gameIndex = new Map(gameIds.map((g, i) => [g, i]));
  const userRows: { game: number; z: number }[][] = raterIds.map((id) => {
    const rs = byRater.get(id)!;
    const mean = rs.reduce((a, r) => a + r.rating, 0) / rs.length;
    const sd = Math.max(0.8, Math.sqrt(rs.reduce((a, r) => a + (r.rating - mean) ** 2, 0) / rs.length));
    return rs.map((r) => ({ game: gameIndex.get(r.gameId)!, z: (r.rating - mean) / sd }));
  });
  const itemRows: { user: number; z: number }[][] = gameIds.map(() => []);
  userRows.forEach((rs, u) => rs.forEach((r) => itemRows[r.game].push({ user: u, z: r.z })));

  const random = seeded(7);
  const U = raterIds.map(() => Float64Array.from({ length: k }, () => random() * 0.1));
  const V = gameIds.map(() => Float64Array.from({ length: k }, () => random() * 0.1));
  // One side's vectors from the other's, each a small ridge regression
  const update = (own: Float64Array[], other: Float64Array[], lists: { idx: number; z: number }[][]) => {
    for (let i = 0; i < own.length; i++) {
      const A = new Float64Array(k * k);
      const b = new Float64Array(k);
      for (const { idx, z } of lists[i]) {
        const v = other[idx];
        for (let p = 0; p < k; p++) {
          b[p] += z * v[p];
          for (let q = 0; q <= p; q++) A[p * k + q] += v[p] * v[q];
        }
      }
      for (let p = 0; p < k; p++) for (let q = 0; q < p; q++) A[q * k + p] = A[p * k + q];
      own[i] = solve(A, b, k, LAMBDA);
    }
  };
  const users = userRows.map((rs) => rs.map((r) => ({ idx: r.game, z: r.z })));
  const items = itemRows.map((rs) => rs.map((r) => ({ idx: r.user, z: r.z })));
  for (let it = 0; it < ITERATIONS; it++) {
    update(U, V, users);
    update(V, U, items);
  }
  return new Map(gameIds.map((g, i) => [g, { vector: [...V[i]].map((x) => Math.round(x * 1e4) / 1e4), raters: itemRows[i].length }]));
}

/** How alike two games are to BGG's crowd, from −1 to 1 */
export function crowdSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * The games nearest `gameId` to the crowd, most alike first. Similarity is shrunk by how many
 * raters each vector rests on, so two thinly rated games don't look like twins.
 */
export function nearest(gameId: number, vectors: Map<number, CrowdVector>, limit = 8): { gameId: number; similarity: number }[] {
  const me = vectors.get(gameId);
  if (!me) return [];
  const sure = (v: CrowdVector) => v.raters / (v.raters + 20);
  return [...vectors]
    .filter(([id]) => id !== gameId)
    .map(([id, v]) => ({ gameId: id, similarity: crowdSimilarity(me.vector, v.vector) * Math.sqrt(sure(me) * sure(v)) }))
    .filter((r) => r.similarity > 0.2)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, limit);
}

/** Who to fetch from a page of a game's raters: a few, spread over the page, so each game adds people across its ratings */
export function pickRaters<T>(raters: T[], n: number, seed: number): T[] {
  const random = seeded(seed);
  return [...raters].sort(() => random()).slice(0, n);
}
