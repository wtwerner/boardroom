import { describe, expect, it } from "vitest";
import { seededRandom } from "./pairwise";
import { agreement, alikeness, groupLeanings, leaningPhrase, personLeanings, tasteFeatures, weightCurve } from "./taste-insights";
import type { GameFacts } from "./taste-model";

const random = seededRandom(42);
const normal = () => Math.sqrt(-2 * Math.log(random() || 1e-12)) * Math.cos(2 * Math.PI * random());
const MECHANICS = Array.from({ length: 30 }, (_, i) => `Mechanic ${i}`);
const games = new Map<number, GameFacts>(
  Array.from({ length: 120 }, (_, i) => [
    i,
    {
      id: i,
      weight: 1 + (i % 9) * 0.5,
      mechanics: [...MECHANICS].sort(() => random() - 0.5).slice(0, 3),
      categories: [],
      designers: i % 10 === 0 ? ["Uwe Rosenberg"] : [],
    },
  ]),
);

describe("personLeanings", () => {
  it("finds nothing in noise, even testing thirty mechanics at once", () => {
    const z = new Map([...games.keys()].map((id) => [id, normal()]));
    expect(personLeanings({ userId: "a", z }, games).filter((l) => l.clear)).toEqual([]);
  });

  it("finds a designer someone really does rate above their usual", () => {
    const z = new Map([...games.values()].map((g) => [g.id, normal() * 0.8 + (g.designers?.length ? 1.5 : 0)]));
    const found = personLeanings({ userId: "a", z }, games);
    expect(found[0]).toMatchObject({ key: "designer:Uwe Rosenberg", n: 12, clear: true });
    expect(found[0].mean).toBeGreaterThan(1);
  });
});

describe("groupLeanings", () => {
  it("calls a feature shared when everyone leans the same way, and splitting when they don't", () => {
    const uwe = (g: GameFacts) => Boolean(g.designers?.length);
    const person = (userId: string, lean: number) => ({ userId, z: new Map([...games.values()].map((g) => [g.id, normal() * 0.6 + (uwe(g) ? lean : 0)])) });
    const shared = groupLeanings([person("a", 1.2), person("b", 1.4)], games);
    expect(shared.likes.map((l) => l.key)).toContain("designer:Uwe Rosenberg");
    const split = groupLeanings([person("a", 1.5), person("b", -1.5)], games);
    expect(split.splits.map((l) => l.key)).toContain("designer:Uwe Rosenberg");
    expect(split.likes.map((l) => l.key)).not.toContain("designer:Uwe Rosenberg");
  });
});

describe("alikeness", () => {
  it("only calls two people alike when the evidence does", () => {
    const ids = [...games.keys()];
    const base = new Map(ids.map((id) => [id, normal()]));
    const close = new Map(ids.map((id) => [id, base.get(id)! + 0.4 * normal()]));
    expect(alikeness({ userId: "a", z: base }, { userId: "b", z: close })?.verdict).toBe("very alike");
    const few = (m: Map<number, number>) => new Map([...m].slice(0, 6));
    expect(alikeness({ userId: "a", z: few(base) }, { userId: "b", z: few(new Map(ids.map((id) => [id, normal()]))) })?.verdict).toBe("too soon to say");
  });
});

describe("weightCurve", () => {
  it("finds the weight someone likes best", () => {
    const z = new Map([...games.values()].map((g) => [g.id, -Math.abs(g.weight! - 3.5) + 0.8 + 0.2 * normal()]));
    expect(weightCurve({ userId: "a", z }, games).sweetSpot).toBeCloseTo(3.5, 0);
  });
});

describe("agreement", () => {
  it("lists games everyone rates alike, and games that split people", () => {
    const a = { userId: "a", z: new Map([[1, 1.2], [2, 1.5], [3, 0.1]]) };
    const b = { userId: "b", z: new Map([[1, 1.0], [2, -1.2], [3, 0.2]]) };
    const r = agreement([a, b], 2);
    expect(r.agreed.map((g) => g.gameId)).toEqual([1, 3]);
    expect(r.split.map((g) => g.gameId)).toEqual([2]);
  });
});

describe("words", () => {
  it("names features the way people would", () => {
    const g: GameFacts = { id: 1, weight: 3, mechanics: ["Deduction"], categories: ["Deduction", "Economic"], designers: ["Uwe Rosenberg"], families: ["Theme: Trains", "Game: Catan", "Components: Miniatures", "Admin: Better Description Needed!"] };
    const f = tasteFeatures(g);
    // "Deduction" is both a mechanic and a category on BGG: once is enough
    expect(f.filter((x) => x.label === "Deduction")).toHaveLength(1);
    expect(f.map((x) => leaningPhrase(x))).toEqual(["Deduction games", "Economic games", "Uwe Rosenberg's games", "Trains games", "Catan games", "games with miniatures"]);
  });
});
