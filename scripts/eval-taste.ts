/**
 * How well does the taste model guess what people think? Hides a fifth of each member's games at
 * a time (everything they said about them), fits on the rest, and scores the guesses against what
 * they really said, beside two simple guesses: BGG's rating, and what the other members said.
 * Reads the database and changes nothing, so it can run against production:
 *
 *   pnpm eval:taste
 *   node scripts/with-env.mjs .env.production pnpm eval:taste
 *
 * MODE=significance compares the model with the simple guesses by resampling; MODE=ablate drops
 * each kind of feature in turn; MODE=tune searches for better settings for taste-model's HYPER.
 */
import { createClient } from "@libsql/client";
import { crowdSimilarity } from "../src/lib/crowd";
import type { Sentiment } from "../src/db/enums";
import { type GameFacts, HYPER, type Hyper, type Said, faceOdds, fitTaste, personalScales, predict, qualityZ, saidZ } from "../src/lib/taste-model";

try {
  process.loadEnvFile(".env.local");
} catch {
  // Variables already set (or none needed for a local file) are enough
}

async function main() {
  const client = createClient({ url: process.env.DATABASE_URL ?? "file:local.db", authToken: process.env.DATABASE_AUTH_TOKEN });
  const rows = async <T>(sql: string) => (await client.execute(sql)).rows as unknown as T[];
  const json = (s: string | null) => (s ? (JSON.parse(s) as string[]) : null);

  const users = await rows<{ id: string }>("select id from user where access = 'member'");
  const dump = {
    rankings: await rows<{ user_id: string; game_id: number; position: number }>("select user_id, game_id, position from ranking order by user_id, position"),
    opinions: await rows<{ user_id: string; game_id: number; sentiment: Sentiment | null }>("select user_id, game_id, sentiment from opinion"),
    collection: await rows<{ user_id: string; game_id: number; bgg_user_rating: number | null }>("select user_id, game_id, bgg_user_rating from collection_item"),
  };
  const settings = await rows<{ value: string }>("select value from setting where key = 'heavyWeight'").catch(() => []);
  const HEAVY = Number(settings[0]?.value ?? process.env.HEAVY_GAME_WEIGHT ?? 2.75) || 2.75;
  const gameRows = await rows<{
    id: number;
    weight: number | null;
    bgg_rating: number | null;
    bgg_bayes: number | null;
    categories: string | null;
    mechanics: string | null;
    designers: string | null;
    families: string | null;
    crowd_vector: string | null;
    crowd_raters: number | null;
    tier: string | null;
  }>("select id, weight, bgg_rating, bgg_bayes, categories, mechanics, designers, families, crowd_vector, crowd_raters, tier from game");
  const games = new Map<number, GameFacts & { tier: string }>(
    gameRows.map((g) => [
      g.id,
      {
        id: g.id,
        weight: g.weight,
        mechanics: json(g.mechanics),
        categories: json(g.categories),
        designers: json(g.designers),
        families: json(g.families),
        bggRating: g.bgg_rating,
        bggBayes: g.bgg_bayes,
        crowdVector: g.crowd_vector ? (JSON.parse(g.crowd_vector) as number[]) : null,
        crowdRaters: g.crowd_raters,
        tier: g.tier ?? (g.weight !== null && g.weight >= HEAVY ? "heavy" : "light"),
      },
    ]),
  );
  // Members are named by number, so the output can be shared
  const members = users.map((u) => u.id);
  const memberLabel = (id: string) => `member ${members.indexOf(id) + 1}`;

  /** Everything each person said, with each ranking list rebuilt without the games hidden from it */
  function saidWithout(hidden: Set<string>): Said[] {
    const out = new Map<string, Said>();
    const at = (u: string, g: number) => {
      const k = `${u}:${g}`;
      if (!out.has(k)) out.set(k, { userId: u, gameId: g });
      return out.get(k)!;
    };
    const lists = new Map<string, number[]>();
    for (const r of [...dump.rankings].sort((a, b) => a.position - b.position)) {
      if (hidden.has(`${r.user_id}:${r.game_id}`) || !games.has(r.game_id)) continue;
      const key = `${r.user_id}|${games.get(r.game_id)!.tier}`;
      lists.set(key, [...(lists.get(key) ?? []), r.game_id]);
    }
    for (const [key, ids] of lists) ids.forEach((g, i) => (at(key.split("|")[0], g).rank = { position: i, of: ids.length }));
    for (const o of dump.opinions) if (o.sentiment && !hidden.has(`${o.user_id}:${o.game_id}`)) at(o.user_id, o.game_id).sentiment = o.sentiment;
    for (const c of dump.collection) if (c.bgg_user_rating && !hidden.has(`${c.user_id}:${c.game_id}`)) at(c.user_id, c.game_id).bggRating = c.bgg_user_rating;
    return [...out.values()].filter((s) => games.has(s.gameId) && members.includes(s.userId));
  }

  const all = saidWithout(new Set());
  const scales = personalScales(all);
  /** The truth: what each person said about each game, on their own scale, from everything */
  const truth = new Map(all.map((s) => [`${s.userId}:${s.gameId}`, saidZ(s, scales.get(s.userId)!)!]));
  const inApp = new Set(all.filter((s) => s.rank || s.sentiment).map((s) => `${s.userId}:${s.gameId}`));

  function shuffle<T>(xs: T[], seed: number) {
    let s = seed;
    const r = () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
    return [...xs].sort(() => r() - 0.5);
  }

  type Row = {
    user: string;
    game: number;
    truth: number;
    othersRated: boolean;
    inApp: boolean;
    scores: Record<string, { score: number; p?: number }>;
    /** The face they gave it, if any, and the odds of each face the model gave */
    face?: Sentiment;
    odds?: Record<Sentiment, number>;
  };
  const faceOf = new Map(dump.opinions.filter((o) => o.sentiment).map((o) => [`${o.user_id}:${o.game_id}`, o.sentiment!]));

  /** How much of the crowd's guess to add to the model's, to compare */
const BLENDS = (process.env.BLENDS ?? "").split(",").filter(Boolean).map(Number);

function run(hyper: Hyper, methods = new Set(["bgg", "others", "new"]), folds = 5) {
    const rows: Row[] = [];
    for (const u of members) {
      const mine = shuffle(all.filter((s) => s.userId === u).map((s) => s.gameId), 7);
      for (let f = 0; f < folds; f++) {
        const held = mine.filter((_, i) => i % folds === f);
        const hidden = new Set(held.map((g) => `${u}:${g}`));
        const train = saidWithout(hidden);
        const m = methods.has("new") ? fitTaste(train, games, hyper) : null;
        const trainScales = personalScales(train);
        for (const g of held) {
          const game = games.get(g)!;
          const others = train.filter((s) => s.gameId === g && s.userId !== u).map((s) => saidZ(s, trainScales.get(s.userId)!)!);
          const scores: Row["scores"] = {};
          let odds: Row["odds"];
          if (m) {
            const p = predict(m, u, game);
            scores.new = { score: p.z, p: p.chance };
            odds = faceOdds(p, trainScales.get(u)!);
          }
          scores.bgg = { score: qualityZ(game) ?? 0 };
          scores.others = { score: others.length ? others.reduce((a, b) => a + b, 0) / others.length : 0 };
          // The crowd's guess: their own ratings of the games BGG's crowd rates most like this one
          const mineTrain = train.filter((s) => s.userId === u && s.gameId !== g);
          const v = games.get(g)?.crowdVector;
          let num = 0;
          let den = 0;
          if (v) {
            for (const o of mineTrain) {
              const w = games.get(o.gameId)?.crowdVector;
              if (!w) continue;
              const sim = crowdSimilarity(v, w);
              if (sim <= 0.1) continue;
              num += sim * saidZ(o, trainScales.get(u)!)!;
              den += sim;
            }
          }
          scores.crowd = { score: den ? num / den : 0 };
          if (scores.new) for (const a of BLENDS) scores[`new+crowd×${a}`] = { score: scores.new.score + a * scores.crowd.score };
          rows.push({ user: u, game: g, truth: truth.get(`${u}:${g}`)!, othersRated: others.length > 0, inApp: inApp.has(`${u}:${g}`), scores, face: faceOf.get(`${u}:${g}`), odds });
        }
      }
    }
    return rows;
  }

  /** Share of pairs of one person's games the guesses put in the same order as they did (0.5 = a coin flip) */
  function concordance(rows: Row[], method: string) {
    let agree = 0;
    let pairs = 0;
    const byUser = Map.groupBy(rows, (r) => r.user);
    for (const rs of byUser.values()) {
      for (let i = 0; i < rs.length; i++) {
        for (let j = i + 1; j < rs.length; j++) {
          const dt = rs[i].truth - rs[j].truth;
          if (Math.abs(dt) < 0.25) continue;
          const ds = rs[i].scores[method].score - rs[j].scores[method].score;
          pairs++;
          agree += ds === 0 ? 0.5 : Math.sign(ds) === Math.sign(dt) ? 1 : 0;
        }
      }
    }
    return pairs ? agree / pairs : NaN;
  }

  function calibration(rows: Row[], method: string) {
    const rs = rows.filter((r) => r.scores[method].p !== undefined && Math.abs(r.truth) > 0.01);
    const y = (r: Row) => (r.truth > 0 ? 1 : 0);
    const brier = rs.reduce((s, r) => s + (r.scores[method].p! - y(r)) ** 2, 0) / rs.length;
    const logLoss = -rs.reduce((s, r) => s + Math.log(Math.max(1e-6, y(r) ? r.scores[method].p! : 1 - r.scores[method].p!)), 0) / rs.length;
    const edges = [0, 0.3, 0.45, 0.55, 0.7, 1.01];
    const bins = edges.slice(0, -1).map((lo, i) => {
      const hi = edges[i + 1];
      const b = rs.filter((r) => r.scores[method].p! >= lo && r.scores[method].p! < hi);
      return `${Math.round(lo * 100)}–${Math.min(100, Math.round(hi * 100))}%: said ${b.length ? Math.round((100 * b.filter((r) => y(r)).length) / b.length) : "–"}% (n=${b.length})`;
    });
    return { brier, logLoss, bins };
  }

  /**
   * Whether the odds of each face come true, on the hidden games someone gave a face: of the games
   * given "a like or better" at 70%, about 70% should be. Beside it, each person's own share of
   * each face (from the games not hidden), the guess that knows nothing about the game.
   */
  function faceCalibration(rows: Row[]) {
    const rs = rows.filter((r) => r.face && r.odds);
    if (!rs.length) return;
    console.log(`\n== faces: ${rs.length} hidden games with a face`);
    const events: [string, (o: Record<Sentiment, number>) => number, (f: Sentiment) => boolean][] = [
      ["a like or better", (o) => o.love + o.like, (f) => f === "love" || f === "like"],
      ["a love", (o) => o.love, (f) => f === "love"],
      ["a meh or nope", (o) => o.meh + o.nope, (f) => f === "meh" || f === "nope"],
    ];
    for (const [name, odds, happened] of events) {
      const ps = rs.map((r) => ({ p: odds(r.odds!), y: happened(r.face!) ? 1 : 0, user: r.user }));
      // The guess that knows nothing about the game: how often this person said it, on everything else
      const base = (user: string, self: number) => {
        const theirs = ps.filter((x) => x.user === user);
        return (theirs.reduce((t, x) => t + x.y, 0) - self) / Math.max(1, theirs.length - 1);
      };
      const brier = ps.reduce((t, x) => t + (x.p - x.y) ** 2, 0) / ps.length;
      const baseBrier = ps.reduce((t, x) => t + (base(x.user, x.y) - x.y) ** 2, 0) / ps.length;
      const edges = [0, 0.2, 0.4, 0.6, 0.8, 1.01];
      const bins = edges.slice(0, -1).map((lo, i) => {
        const b = ps.filter((x) => x.p >= lo && x.p < edges[i + 1]);
        const mean = b.length ? Math.round((100 * b.reduce((t, x) => t + x.p, 0)) / b.length) : 0;
        return `${Math.round(lo * 100)}–${Math.min(100, Math.round(edges[i + 1] * 100))}%: gave ${mean}%, came true ${b.length ? Math.round((100 * b.reduce((t, x) => t + x.y, 0)) / b.length) : "–"}% (n=${b.length})`;
      });
      console.log(`  ${name}: Brier ${brier.toFixed(3)} (their own share ${baseBrier.toFixed(3)})\n    ${bins.join("\n    ")}`);
    }
  }

  function report(rows: Row[], label: string) {
    const methods = Object.keys(rows[0].scores);
    console.log(`\n== ${label}: ${rows.length} hidden ratings`);
    const subsets: [string, (r: Row) => boolean][] = [
      ["all", () => true],
      ["others have rated it", (r) => r.othersRated],
      ["nobody else has", (r) => !r.othersRated],
      ["said in the app", (r) => r.inApp],
    ];
    for (const [name, keep] of subsets) {
      const rs = rows.filter(keep);
      console.log(`  ${name} (${rs.length}): ` + methods.map((m) => `${m} ${concordance(rs, m).toFixed(3)}`).join("  "));
    }
    for (const m of methods) {
      if (rows[0].scores[m].p === undefined) continue;
      const c = calibration(rows, m);
      console.log(`  ${m}: Brier ${c.brier.toFixed(3)} (coin 0.250), log loss ${c.logLoss.toFixed(3)} (coin 0.693)\n    ${c.bins.join("\n    ")}`);
    }
    for (const u of members) {
      const rs = rows.filter((r) => r.user === u);
      if (rs.length) console.log(`  ${memberLabel(u)} (${rs.length}): ` + methods.map((m) => `${m} ${concordance(rs, m).toFixed(3)}`).join("  "));
    }
  }

  /** How sure a difference in concordance is: resampling each person's hidden games, how often the new model still wins */
  function bootstrap(rows: Row[], a: string, b: string, times = 400) {
    const byUser = [...Map.groupBy(rows, (r) => r.user).values()];
    let s = 12345;
    const rand = () => ((s = (s * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
    const diffs: number[] = [];
    for (let t = 0; t < times; t++) {
      const sample = byUser.flatMap((rs) => rs.map(() => ({ ...rs[Math.floor(rand() * rs.length)], user: rs[0].user })));
      diffs.push(concordance(sample, a) - concordance(sample, b));
    }
    diffs.sort((x, y) => x - y);
    const wins = diffs.filter((d) => d > 0).length / times;
    return `${a} − ${b}: ${(concordance(rows, a) - concordance(rows, b)).toFixed(3)} (95% interval ${diffs[Math.floor(times * 0.025)].toFixed(3)} to ${diffs[Math.floor(times * 0.975)].toFixed(3)}; ahead in ${Math.round(wins * 100)}% of resamples)`;
  }

  const mode = process.env.MODE ?? "compare";
  if (process.env.HYPER_JSON) Object.assign(HYPER, JSON.parse(process.env.HYPER_JSON));
  if (mode === "significance") {
    const rows = run(HYPER);
    for (const other of ["bgg", "others"]) console.log(bootstrap(rows, "new", other));
  }
  if (mode === "ablate") {
    const base = run(HYPER, new Set(["new"]));
    console.log(`full model ${concordance(base, "new").toFixed(3)}`);
    for (const kind of Object.keys(HYPER.kinds) as (keyof Hyper["kinds"])[]) {
      const h = structuredClone(HYPER);
      h.kinds[kind] = 0;
      console.log(`  without ${kind}: ${concordance(run(h, new Set(["new"])), "new").toFixed(3)}`);
    }
    for (const k of ["shared", "own", "item"] as const) {
      const h = structuredClone(HYPER);
      h[k] = 0;
      console.log(`  without ${k} term: ${concordance(run(h, new Set(["new"])), "new").toFixed(3)}`);
    }
  }
  if (mode === "compare") {
    const rows = run(HYPER);
    report(rows, "concordance (share of pairs in the right order; 0.5 = coin flip)");
    faceCalibration(rows);
  }
  if (mode === "tune") {
    // Coordinate search on cross-validated concordance plus calibration
    let best = structuredClone(HYPER);
    const score = (h: Hyper) => {
      const rows = run(h, new Set(["new"]));
      return concordance(rows, "new") - 0.5 * calibration(rows, "new").logLoss;
    };
    let bestScore = score(best);
    console.log("start", bestScore.toFixed(4));
    const keys: [string, (h: Hyper) => { get: () => number; set: (v: number) => void }][] = [
      ...(["shared", "own", "item", "noise"] as const).map((k) => [k, (h: Hyper) => ({ get: () => h[k], set: (v: number) => (h[k] = v) })] as [string, (h: Hyper) => { get: () => number; set: (v: number) => void }]),
      ...(Object.keys(HYPER.kinds) as (keyof Hyper["kinds"])[]).map((k) => [k, (h: Hyper) => ({ get: () => h.kinds[k], set: (v: number) => (h.kinds[k] = v) })] as [string, (h: Hyper) => { get: () => number; set: (v: number) => void }]),
      ["weightScale", (h: Hyper) => ({ get: () => h.weightScale, set: (v: number) => (h.weightScale = v) })],
    ];
    for (let round = 0; round < Number(process.env.ROUNDS ?? 2); round++) {
      for (const [name, acc] of keys) {
        for (const f of [0, 0.5, 2]) {
          const h = structuredClone(best);
          const a = acc(h);
          const v = f === 0 ? 0.0 : a.get() * f || (f > 1 ? 0.1 : 0);
          if (name === "noise" && v <= 0.05) continue;
          a.set(v);
          const s = score(h);
          if (s > bestScore + 1e-4) {
            bestScore = s;
            best = h;
            console.log(`  ${name} → ${v.toFixed(3)}: ${s.toFixed(4)}`);
          }
        }
      }
    }
    console.log(JSON.stringify(best));
    report(run(best), "tuned");
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
