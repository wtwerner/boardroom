import { describe, expect, it } from "vitest";
import { type CrowdRating, crowdSimilarity, factorize, nearest, pickRaters } from "./crowd";
import { seededRandom } from "./pairwise";

/** Two kinds of player: heavy-game fans (games 1–10 high, 11–20 low) and light-game fans (the other way round) */
function crowd(raters = 80) {
  const random = seededRandom(3);
  const out: CrowdRating[] = [];
  for (let u = 0; u < raters; u++) {
    const heavyFan = u % 2 === 0;
    for (let g = 1; g <= 20; g++) {
      if (random() < 0.3) continue; // nobody rates everything
      const likes = (g <= 10) === heavyFan;
      out.push({ rater: `r${u}`, gameId: g, rating: Math.max(1, Math.min(10, Math.round((likes ? 8 : 5) + (random() - 0.5) * 3))) });
    }
  }
  return out;
}

describe("factorize", () => {
  it("puts games the same people rate highly together", () => {
    const v = factorize(crowd());
    const sim = (a: number, b: number) => crowdSimilarity(v.get(a)!.vector, v.get(b)!.vector);
    expect(sim(1, 2)).toBeGreaterThan(0.5);
    expect(sim(11, 12)).toBeGreaterThan(0.5);
    expect(sim(1, 11)).toBeLessThan(0);
  });

  it("leaves out games too few raters have rated", () => {
    const v = factorize([...crowd(), { rater: "r0", gameId: 99, rating: 9 }, { rater: "r1", gameId: 99, rating: 9 }]);
    expect(v.has(99)).toBe(false);
    expect(v.get(1)!.raters).toBeGreaterThan(20);
  });

  it("gives the same vectors for the same ratings", () => {
    expect(factorize(crowd()).get(3)).toEqual(factorize(crowd()).get(3));
  });
});

describe("nearest", () => {
  it("lists a game's neighbors in the crowd's taste, not itself", () => {
    const near = nearest(1, factorize(crowd()), 5);
    expect(near.map((n) => n.gameId)).not.toContain(1);
    expect(near.every((n) => n.gameId <= 10)).toBe(true);
  });
});

describe("pickRaters", () => {
  it("picks a few, the same way each time", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i);
    expect(pickRaters(xs, 4, 7)).toEqual(pickRaters(xs, 4, 7));
    expect(new Set(pickRaters(xs, 4, 7)).size).toBe(4);
  });
});
