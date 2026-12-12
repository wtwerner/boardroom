import { describe, expect, it } from "vitest";
import { seededRandom } from "./pairwise";
import { type GameFacts, type Said, because, faceOdds, fitTaste, normalCdf, personalScales, predict, predictFor, probit, rankZ, saidZ } from "./taste-model";

describe("the common scale", () => {
  it("has a normal CDF and its inverse that undo each other", () => {
    for (const p of [0.01, 0.2, 0.5, 0.8, 0.99]) expect(normalCdf(probit(p))).toBeCloseTo(p, 6);
    expect(probit(0.975)).toBeCloseTo(1.96, 2);
  });

  it("reads a ranking as normal scores: the middle is 0, the ends are equal and opposite", () => {
    expect(rankZ(2, 5)).toBeCloseTo(0);
    expect(rankZ(0, 5)).toBeCloseTo(-rankZ(4, 5));
    expect(rankZ(0, 20)).toBeGreaterThan(rankZ(0, 5));
    expect(rankZ(0, 1)).toBe(0);
  });

  it("reads a BGG rating against the person's own average, so a generous 8 is only their usual", () => {
    const generous: Said[] = [9, 8.5, 8, 8, 7.5, 9, 8, 8.5, 8, 7.5, 8, 9].map((r, i) => ({ userId: "a", gameId: i, bggRating: r }));
    const harsh: Said[] = [6, 6.5, 7, 5, 6, 7, 6.5, 5.5, 6, 7, 6, 6].map((r, i) => ({ userId: "b", gameId: i, bggRating: r }));
    const scales = personalScales([...generous, ...harsh]);
    const z = (userId: string, r: number) => saidZ({ userId, gameId: 99, bggRating: r }, scales.get(userId)!)!;
    expect(Math.abs(z("a", 8))).toBeLessThan(0.3);
    expect(z("b", 8)).toBeGreaterThan(1);
  });

  it("places each person's faces where their other ratings of those games sit, in order", () => {
    // Sam's likes are games ranked near the bottom: a like means less from Sam
    const said: Said[] = Array.from({ length: 10 }, (_, i) => ({ userId: "a", gameId: i, rank: { position: i, of: 10 }, sentiment: i < 3 ? "love" : "like" }));
    const s = personalScales(said).get("a")!;
    expect(s.faces.like).toBeLessThan(0);
    expect(s.faces.love).toBeGreaterThan(s.faces.like);
    expect(s.faces.meh).toBeLessThanOrEqual(s.faces.like);
  });
});

describe("the odds of each face", () => {
  // Sam likes nearly everything; Alex gives plenty of mehs and nopes
  const faces = (userId: string, list: Said["sentiment"][]): Said[] => list.map((sentiment, i) => ({ userId, gameId: i, sentiment, rank: { position: i, of: list.length } }));
  const scales = personalScales([
    ...faces("a", ["love", "love", "love", "like", "like", "like", "like", "like", "like", "like", "like", "meh"]),
    ...faces("b", ["love", "love", "like", "like", "like", "meh", "meh", "meh", "nope", "nope", "nope", "nope"]),
  ]);

  it("adds up to one, with each face's odds between 0 and 1", () => {
    for (const z of [-2, -0.5, 0, 0.7, 2]) {
      const o = faceOdds({ z, sd: 0.9 }, scales.get("a")!);
      expect(o.love + o.like + o.meh + o.nope).toBeCloseTo(1, 10);
      for (const p of Object.values(o)) expect(p).toBeGreaterThanOrEqual(0);
    }
  });

  it("reads an average game against how often someone gives each face", () => {
    const sam = faceOdds({ z: 0, sd: 0.9 }, scales.get("a")!);
    const alex = faceOdds({ z: 0, sd: 0.9 }, scales.get("b")!);
    // Most of what Sam rates is a like, so an average game for Sam likely is one; not so for Alex
    expect(sam.love + sam.like).toBeGreaterThan(0.75);
    expect(alex.love + alex.like).toBeLessThan(sam.love + sam.like);
    expect(alex.meh + alex.nope).toBeGreaterThan(sam.meh + sam.nope);
  });

  it("gives a better guess better odds of a love, and a surer one odds further from even", () => {
    const s = scales.get("a")!;
    expect(faceOdds({ z: 1, sd: 0.9 }, s).love).toBeGreaterThan(faceOdds({ z: 0, sd: 0.9 }, s).love);
    expect(faceOdds({ z: 1, sd: 0.7 }, s).love).toBeGreaterThan(faceOdds({ z: 1, sd: 1.2 }, s).love);
  });
});

/** A made-up group: each person's liking is the sum of hidden tastes for each mechanic, plus a game's own appeal, plus noise */
function simulate(seed: number) {
  const random = seededRandom(seed);
  const normal = () => Math.sqrt(-2 * Math.log(random() || 1e-12)) * Math.cos(2 * Math.PI * random());
  const MECHANICS = ["Drafting", "Worker Placement", "Bluffing", "Deck Building", "Trick Taking", "Area Control", "Dice Rolling", "Tile Placement"];
  const games: GameFacts[] = Array.from({ length: 80 }, (_, i) => ({
    id: i + 1,
    weight: 1.5 + 3 * random(),
    mechanics: [...MECHANICS].sort(() => random() - 0.5).slice(0, 3),
    categories: [],
    bggRating: 6.5 + 1.5 * random(),
  }));
  const appeal = new Map(games.map((g) => [g.id, 0.5 * normal()]));
  const people = ["a", "b", "c", "d"].map((id) => {
    const taste = Object.fromEntries(MECHANICS.map((k) => [k, normal()]));
    const utility = new Map(games.map((g) => [g.id, g.mechanics!.reduce((s, k) => s + taste[k], 0) / 2 + appeal.get(g.id)! + 0.4 * normal()]));
    return { id, utility };
  });
  // Everyone has played the first 50; each has ranked 30 of them
  const said: Said[] = people.flatMap((p) => {
    const played = games.slice(0, 50).sort(() => random() - 0.5).slice(0, 30).sort((x, y) => p.utility.get(y.id)! - p.utility.get(x.id)!);
    return played.map((g, i) => ({ userId: p.id, gameId: g.id, rank: { position: i, of: played.length } }));
  });
  return { games: new Map(games.map((g) => [g.id, g])), people, said, unseen: games.slice(50) };
}

/** Share of pairs of games put in the right order */
function concordance(pairs: { guess: number; truth: number }[]) {
  let agree = 0;
  let n = 0;
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      n++;
      if (Math.sign(pairs[i].guess - pairs[j].guess) === Math.sign(pairs[i].truth - pairs[j].truth)) agree++;
    }
  }
  return agree / n;
}

describe("fitTaste and predict", () => {
  it("says 50%, and that it's a rough guess, with nothing to go on", () => {
    const model = fitTaste([], new Map());
    const p = predict(model, "a", { id: 1, weight: 2, mechanics: ["Drafting"], categories: [] });
    expect(p.chance).toBeCloseTo(0.5);
    expect(p.known).toBeCloseTo(0);
  });

  it("orders games nobody has played well beyond a coin flip, and its percentages mean what they say", () => {
    const all: { p: number; hit: number }[] = [];
    let total = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { games, people, said, unseen } = simulate(seed);
      const model = fitTaste(said, games);
      for (const person of people) {
        const guesses = unseen.map((g) => ({ g, p: predict(model, person.id, g) }));
        total += concordance(guesses.map(({ g, p }) => ({ guess: p.z, truth: person.utility.get(g.id)! })));
        // "Above their usual": above the middle of what they've ranked
        const ranked = said.filter((s) => s.userId === person.id).map((s) => person.utility.get(s.gameId)!).sort((x, y) => x - y);
        const middle = ranked[Math.floor(ranked.length / 2)];
        for (const { g, p } of guesses) all.push({ p: p.chance, hit: person.utility.get(g.id)! > middle ? 1 : 0 });
      }
    }
    // A coin flip is 0.5; the noise and each game's own appeal, which nobody has seen yet, cap it near 0.7
    expect(total / 48).toBeGreaterThan(0.6);
    // Calibration: games given under 35% are liked less often than those given over 65%, and roughly as often as claimed
    const bin = (lo: number, hi: number) => all.filter((r) => r.p >= lo && r.p < hi);
    const rate = (rs: typeof all) => rs.reduce((s, r) => s + r.hit, 0) / rs.length;
    expect(rate(bin(0, 0.35))).toBeLessThan(0.35);
    expect(rate(bin(0.65, 1))).toBeGreaterThan(0.65);
  });

  it("lets others' opinions of the very game count for someone who hasn't played it", () => {
    const games = new Map<number, GameFacts>([1, 2, 3].map((id) => [id, { id, weight: null, mechanics: [], categories: [] }]));
    const loved: Said[] = ["b", "c", "d"].map((userId) => ({ userId, gameId: 1, sentiment: "love" }));
    const panned: Said[] = ["b", "c", "d"].map((userId) => ({ userId, gameId: 2, sentiment: "nope" }));
    const model = fitTaste([...loved, ...panned, { userId: "a", gameId: 3, sentiment: "like" }], games);
    expect(predict(model, "a", games.get(1)!).chance).toBeGreaterThan(0.6);
    expect(predict(model, "a", games.get(2)!).chance).toBeLessThan(0.4);
  });

  it("explains a guess as exactly the sum of what moved it", () => {
    const { games, said, unseen } = simulate(3);
    const model = fitTaste(said, games);
    const g = unseen[0];
    const total = because(model, "a", g).reduce((s, r) => s + r.pull, 0);
    expect(total).toBeCloseTo(predict(model, "a", g).z, 8);
  });

  it("tells a game that's like the one rated from one that's only as heavy and as well rated", () => {
    const g = (id: number, mechanics: string[]): GameFacts => ({ id, weight: 2, bggRating: 8, mechanics, categories: [] });
    const games = new Map<number, GameFacts>([
      [1, g(1, ["Trick-taking", "Cooperative Game"])],
      [2, g(2, ["Worker Placement", "Dice Rolling"])],
      [3, g(3, ["Trick-taking", "Cooperative Game"])],
      [4, g(4, ["Worker Placement", "Dice Rolling"])],
    ]);
    const said: Said[] = [
      { userId: "a", gameId: 1, sentiment: "love" },
      { userId: "a", gameId: 2, sentiment: "nope" },
      { userId: "b", gameId: 3, sentiment: "like" },
      { userId: "b", gameId: 4, sentiment: "like" },
    ];
    const model = fitTaste(said, games);
    const likeIt = because(model, "a", games.get(3)!).find((p) => p.gameId === 1)!;
    const sameWeight = because(model, "a", games.get(4)!).find((p) => p.gameId === 1)!;
    expect(likeIt.likeness).toBeCloseTo(1, 6);
    expect(likeIt.alike).toBeGreaterThan(0);
    // Unlike it but just as heavy: the loved game still lifts the guess, through weight, but isn't like it
    expect(sameWeight.pull).toBeGreaterThan(0);
    expect(sameWeight.weight).toBeGreaterThan(0);
    expect(sameWeight.likeness).toBeLessThan(0.4);
    expect(sameWeight.alike).toBeLessThan(sameWeight.weight);
  });

  it("predicts the same for several people at once as one at a time", () => {
    const { games, said, unseen } = simulate(5);
    const model = fitTaste(said, games);
    const many = predictFor(model, ["a", "b"], unseen[1]);
    expect(many.get("b")!.z).toBeCloseTo(predict(model, "b", unseen[1]).z, 10);
    expect(many.get("b")!.chance).toBeCloseTo(predict(model, "b", unseen[1]).chance, 10);
  });

  it("is surer about a game like the ones someone has rated than one unlike any of them", () => {
    const games = new Map<number, GameFacts>(
      Array.from({ length: 12 }, (_, i) => [i + 1, { id: i + 1, weight: 3, mechanics: i < 10 ? ["Drafting", "Set Collection"] : ["Bluffing"], categories: [] }]),
    );
    const said: Said[] = Array.from({ length: 10 }, (_, i) => ({ userId: "a", gameId: i + 1, rank: { position: i, of: 10 } }));
    const model = fitTaste(said, games);
    const like = predict(model, "a", { id: 50, weight: 3, mechanics: ["Drafting", "Set Collection"], categories: [] });
    const unlike = predict(model, "a", { id: 51, weight: null, mechanics: ["Bluffing"], categories: [] });
    expect(like.known).toBeGreaterThan(unlike.known);
  });
});
