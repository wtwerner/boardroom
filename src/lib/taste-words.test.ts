import { describe, expect, it } from "vitest";
import { describeTaste, saidVerb, shownChance, shownLabel, sureness, tasteParts } from "./taste-words";

const said = (over: Partial<Parameters<typeof saidVerb>[0]>) => ({ sentiment: null, bgg: null, rank: null, ...over });
const names = (id: string) => ({ b: "Alex" })[id] ?? "Someone";

describe("describeTaste", () => {
  it("names the game it's like, and what was said about it", () => {
    expect(describeTaste({ kind: "similar", gameId: 1, name: "Brass", said: said({ sentiment: "love" }), tone: "good" }, null, names)).toBe("Like Brass, which you love");
    expect(describeTaste({ kind: "similar", gameId: 1, name: "Brass", said: said({ bgg: 9 }), tone: "good" }, "Sam", names)).toBe("Like Brass, which Sam rates 9 on BGG");
    expect(describeTaste({ kind: "similar", gameId: 1, name: "Root", said: said({ sentiment: "nope" }), tone: "bad" }, null, names)).toBe("Like Root, which you would rather not play");
  });

  it("names someone else's take on the game itself", () => {
    expect(describeTaste({ kind: "theirs", userId: "b", said: said({ sentiment: "love" }), tone: "good" }, null, names)).toBe("Alex loves it");
    expect(describeTaste({ kind: "theirs", userId: "b", said: said({ bgg: 8.5 }), tone: "good" }, null, names)).toBe("Alex rates it 8.5 on BGG");
    expect(describeTaste({ kind: "theirs", userId: "b", said: said({ rank: "high" }), tone: "good" }, null, names)).toBe("Alex ranks it high");
  });

  it("names a designer with how many of their games it rests on", () => {
    expect(describeTaste({ kind: "designer", designer: "Uwe Rosenberg", games: 3, tone: "good" }, null, names)).toBe("You rate Uwe Rosenberg's games highly (3)");
    expect(describeTaste({ kind: "designer", designer: "Uwe Rosenberg", games: 2, tone: "bad" }, "Sam", names)).toBe("Sam rates Uwe Rosenberg's games below their average (2)");
  });

  it("says when it's the game's weight that suits someone", () => {
    expect(describeTaste({ kind: "weight", tone: "good" }, null, names)).toBe("You rate games about this heavy highly");
    expect(describeTaste({ kind: "weight", tone: "bad" }, "Sam", names)).toBe("Sam rates games about this heavy below their average");
  });

  it("reads a lukewarm face naturally", () => {
    expect(describeTaste({ kind: "similar", gameId: 1, name: "Root", said: said({ sentiment: "meh" }), tone: "bad" }, null, names)).toBe("Like Root, which you feel lukewarm about");
  });

  it("says how sure a guess is", () => {
    expect([0, 0.2, 0.5].map(sureness)).toEqual(["rough guess", "fair guess", "good guess"]);
  });
});

describe("tasteParts", () => {
  it("splits out the game a reason names, so it can be linked", () => {
    expect(tasteParts({ kind: "similar", gameId: 7, name: "Brass", said: said({ sentiment: "love" }), tone: "good" }, "Sam", names)).toEqual(["Like ", { id: 7, name: "Brass" }, ", which Sam loves"]);
  });
  it("leaves a reason without a game whole", () => {
    expect(tasteParts({ kind: "theirs", userId: "b", said: said({ sentiment: "love" }), tone: "good" }, null, names)).toEqual(["Alex loves it", null, ""]);
  });
});

describe("the number a guess shows", () => {
  const odds = { love: 0.38, like: 0.41, meh: 0.14, nope: 0.07 };

  it("is the chance it beats their average, or with faces shown, the chance of a love", () => {
    expect(shownChance({ chance: 0.58, odds }, "average")).toBe(0.58);
    expect(shownChance({ chance: 0.58, odds }, "faces")).toBe(0.38);
  });

  it("falls back to the chance for someone with no odds", () => {
    expect(shownChance({ chance: 0.75 }, "faces")).toBe(0.75);
  });

  it("says what the number is", () => {
    expect(shownLabel("average")).toBe("chance it beats their average");
    expect(shownLabel("average", true)).toBe("chance it beats your average");
    expect(shownLabel("faces")).toBe("chance they'll love it");
    expect(shownLabel("faces", true)).toBe("chance you'll love it");
  });
});
