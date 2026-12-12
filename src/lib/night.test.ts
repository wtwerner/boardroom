import { describe, expect, it } from "vitest";
import { type NightGame, type NightInput, scoreNight, sharedReasons } from "./night";

const game = (over: Partial<NightGame> & Pick<NightGame, "id" | "name">): NightGame => ({
  minPlayers: 2,
  maxPlayers: 4,
  bestPlayers: [],
  notRecommendedPlayers: [],
  minPlaytime: 30,
  maxPlaytime: 60,
  weight: 2.5,
  ownerIds: ["a"],
  lastPlayedOn: "2026-01-01",
  playCount: 3,
  playedBy: ["a", "b"],
  ...over,
});

const base: NightInput = {
  games: [],
  opinions: [],
  rankings: [],
  presentUserIds: ["a", "b"],
  names: { a: "Sam", b: "Alex", c: "Jordan" },
  playerCount: 4,
  minutes: 90,
  ownedByPresentOnly: true,
  today: "2026-10-16",
};

describe("scoreNight", () => {
  it("filters by player count, time, and who owns it", () => {
    const result = scoreNight({
      ...base,
      games: [
        game({ id: 1, name: "Fits" }),
        game({ id: 2, name: "Too few seats", maxPlayers: 3 }),
        game({ id: 3, name: "Too long", minPlaytime: 180 }),
        game({ id: 4, name: "Owner not coming", ownerIds: ["c"] }),
        game({ id: 5, name: "Too light", weight: 1.4 }),
      ],
      minWeight: 2,
    });
    expect(result.map((r) => r.game.name)).toEqual(["Fits"]);
  });

  it("drops games heavier than the cap", () => {
    const result = scoreNight({ ...base, games: [game({ id: 1, name: "Light", weight: 1.8 }), game({ id: 2, name: "Heavy", weight: 3.6 })], maxWeight: 2.5 });
    expect(result.map((r) => r.game.name)).toEqual(["Light"]);
  });

  it("speaks of the casual night, and favors the games it keeps coming back to", () => {
    const games = [
      game({ id: 1, name: "Staple", playCount: 4, lastPlayedOn: "2026-08-16" }),
      game({ id: 2, name: "Once", playCount: 1, lastPlayedOn: "2026-08-16" }),
      game({ id: 3, name: "New to it", playCount: 0, lastPlayedOn: null }),
    ];
    const casual = scoreNight({ ...base, games, night: "casual" });
    expect(casual.map((r) => [r.game.name, r.score])).toEqual([
      ["New to it", 1],
      ["Staple", 1],
      ["Once", 0],
    ]);
    expect(casual.find((r) => r.game.id === 3)!.reasons.map((r) => r.text)).toEqual(["Never played at casual night"]);
    // The core group's nights don't reward replays
    expect(scoreNight({ ...base, games }).find((r) => r.game.id === 1)!.score).toBe(0);
  });

  it("lets taste stand in for people who haven't rated a game, so an unplayed one can compete", () => {
    const games = [
      game({ id: 1, name: "Old favorite", lastPlayedOn: "2026-08-16" }),
      game({ id: 2, name: "Unplayed", playCount: 0, lastPlayedOn: null, playedBy: [] }),
    ];
    const opinions = [{ userId: "a", gameId: 1, sentiment: "love" as const, wantToPlay: false, mustPlay: false }];
    // Without a guess Sam's love wins; with Sam and Alex likely to enjoy the new one, it leads
    expect(scoreNight({ ...base, games, opinions })[0].game.name).toBe("Old favorite");
    const guess = (z: number, chance: number) => ({ z, chance, from: "guess" as const });
    const result = scoreNight({ ...base, games, opinions, taste: { 2: { a: guess(0.6, 0.8), b: guess(0.4, 0.7), c: guess(-1.5, 0.1) } } });
    expect(result.map((r) => [r.game.name, r.score])).toEqual([
      // New to the group (2), plus Sam's and Alex's likely taste (2.5 points a step)
      ["Unplayed", 4.5],
      // Sam's love, read as the model reads a love
      ["Old favorite", 2.3],
    ]);
    // Jordan isn't coming, so their guess doesn't count
    expect(result[0].reasons.map((r) => r.text)).toEqual(["Suits Sam & Alex's taste", "Never played together"]);
    expect(scoreNight({ ...base, games, taste: { 2: { a: guess(-0.5, 0.2) } } }).find((r) => r.game.id === 2)!.reasons[0]).toEqual({ text: "Not Sam's usual thing", tone: "bad", taste: true });
  });

  it("marks a game down hard when someone coming is very unlikely to enjoy it", () => {
    const games = [game({ id: 1, name: "Splits us", lastPlayedOn: "2026-08-16" }), game({ id: 2, name: "Fine for all", lastPlayedOn: "2026-08-16" })];
    const taste = {
      1: { a: { z: 1.2, chance: 0.9, from: "app" as const }, b: { z: -1.3, chance: 0.05, from: "app" as const } },
      2: { a: { z: 0.1, chance: 0.55, from: "app" as const }, b: { z: 0.1, chance: 0.55, from: "app" as const } },
    };
    // Averaged, they're level; one miserable player sinks the first
    expect(scoreNight({ ...base, games, taste }).map((r) => r.game.name)).toEqual(["Fine for all", "Splits us"]);
  });

  it("names someone's BGG rating when that's where their guess came from", () => {
    const games = [game({ id: 2, name: "Unplayed", playCount: 0, lastPlayedOn: null, playedBy: [] })];
    const sam = { z: 1.2, chance: 0.85, from: "bgg" as const };
    const reasons = (alex: "bgg" | "guess", bggRatings: NightInput["bggRatings"]) =>
      scoreNight({ ...base, games, taste: { 2: { a: sam, b: { z: 0.4, chance: 0.7, from: alex } } }, bggRatings })[0].reasons.map((r) => r.text);
    expect(reasons("guess", { 2: { a: 9 } })).toEqual(["Suits Alex's taste", "Sam rates it 9 on BGG", "Never played together"]);
    expect(reasons("bgg", { 2: { a: 9, b: 8.5 } })).toEqual(["Rated highly on BGG by Sam (9) & Alex (8.5)", "Never played together"]);
    const low = scoreNight({ ...base, games, taste: { 2: { a: { z: -0.8, chance: 0.2, from: "bgg" } } }, bggRatings: { 2: { a: 4 } } });
    expect(low[0].reasons[0]).toEqual({ text: "Sam rates it 4 on BGG", tone: "bad", taste: true });
  });

  it("marks down a game BGG's voters advise against at this player count", () => {
    const games = [game({ id: 1, name: "Good at 4", bestPlayers: [4] }), game({ id: 2, name: "Plain" }), game({ id: 3, name: "Bad at 4", notRecommendedPlayers: [4] })];
    const result = scoreNight({ ...base, games });
    // Each also gets +0.5 for not being played in 4 months
    expect(result.map((r) => [r.game.name, r.score])).toEqual([
      ["Good at 4", 2],
      ["Plain", 0.5],
      ["Bad at 4", -1],
    ]);
    expect(result[2].reasons).toContainEqual({ text: "Not recommended at 4", tone: "bad" });
  });

  it("counts someone who's played it elsewhere as able to teach it", () => {
    const games = [game({ id: 1, name: "New here", playCount: 0, lastPlayedOn: null, playedBy: [] })];
    const casual = { ...base, games, night: "casual" as const, nightName: "Open night" };
    // Nobody coming has played it: a guest night needs a teacher
    expect(scoreNight(casual)[0]).toMatchObject({ score: -0.5 });
    // Alex has 12 plays on BGG; one play, or Jordan who isn't coming, wouldn't count
    const known = scoreNight({ ...casual, bggPlays: { 1: { b: 12, a: 1, c: 30 } } })[0];
    expect(known.score).toBe(1);
    expect(known.reasons.map((r) => r.text)).toEqual(["Never played at open night", "Alex knows it: 12 plays on BGG"]);
    // On the core group's nights it's still new to the group, and says who can teach it
    expect(scoreNight({ ...base, games, bggPlays: { 1: { a: 3, b: 5 } } })[0].reasons.map((r) => r.text)).toEqual(["Never played together", "Sam & Alex know it from BGG"]);
  });

  it("gives a game nobody coming has played more of a lift on the core group's nights, and can show only those", () => {
    const games = [
      game({ id: 1, name: "Played at casual night", playCount: 0, lastPlayedOn: null, playedBy: ["a"] }),
      game({ id: 2, name: "New to us", playCount: 0, lastPlayedOn: null, playedBy: ["c"] }),
    ];
    expect(scoreNight({ ...base, games }).map((r) => [r.game.name, r.score])).toEqual([
      ["New to us", 2],
      ["Played at casual night", 1],
    ]);
    // At casual night someone coming has to teach it
    const casual = scoreNight({ ...base, games, night: "casual" });
    expect(casual.map((r) => [r.game.name, r.score])).toEqual([
      ["Played at casual night", 1],
      ["New to us", -0.5],
    ]);
    expect(casual[1].reasons).toContainEqual({ text: "Nobody coming has played it", tone: "bad" });
    expect(scoreNight({ ...base, games, newOnly: true }).map((r) => r.game.name)).toEqual(["New to us"]);
  });

  it("ranks each game only against its own tier", () => {
    const result = scoreNight({
      ...base,
      games: [1, 2, 3, 4].map((id) => game({ id, name: `Game ${id}`, lastPlayedOn: "2026-08-16" })),
      // Sam's heavy list, then light list: each one's top game is a top game
      rankings: [{ a: [1, 2] }, { a: [3, 4] }],
    });
    const score = Object.fromEntries(result.map((r) => [r.game.id, r.score]));
    expect(score[1]).toBe(score[3]);
    expect(score[2]).toBe(score[4]);
    expect(score[1]).toBeGreaterThan(score[2]);
  });

  it("counts only the rankings of people who are coming, centered on the middle of their lists", () => {
    const result = scoreNight({
      ...base,
      // Played two months ago, so how recently doesn't move the score
      games: [1, 2, 3].map((id) => game({ id, name: ["Sam's top", "Sam's middle", "Sam's bottom"][id - 1], lastPlayedOn: "2026-08-16" })),
      rankings: [{ a: [1, 2, 3], c: [3, 2, 1] }], // Jordan (c) isn't coming
    });
    // The top of a 3-game list is a step about +0.97 on the model's scale (its normal score)
    expect(result.map((r) => [r.game.name, r.score])).toEqual([
      ["Sam's top", 2.4],
      ["Sam's middle", 0],
      ["Sam's bottom", -2.4],
    ]);
    expect(result[0].reasons.map((r) => r.text)).toContain("High in your rankings");
  });

  it("ranks by the opinions of people who are coming", () => {
    const result = scoreNight({
      ...base,
      games: [game({ id: 1, name: "Loved" }), game({ id: 2, name: "Disliked" })],
      opinions: [
        { userId: "a", gameId: 1, sentiment: "love", wantToPlay: true, mustPlay: false },
        { userId: "b", gameId: 2, sentiment: "nope", wantToPlay: false, mustPlay: false },
        // Jordan isn't coming, so this shouldn't help game 2
        { userId: "c", gameId: 2, sentiment: "love", wantToPlay: true, mustPlay: true },
      ],
    });
    expect(result.map((r) => r.game.name)).toEqual(["Loved", "Disliked"]);
    expect(result[0].reasons.map((r) => r.text)).toContain("Sam loves it");
    expect(result[1].reasons.map((r) => r.text)).toContain("Alex would rather not");
  });

  it("says who wants to play a game, whether they've played it with the group or not", () => {
    const result = scoreNight({
      ...base,
      games: [game({ id: 1, name: "Sam's played it", playedBy: ["a"] })],
      opinions: [
        { userId: "a", gameId: 1, sentiment: null, wantToPlay: true, mustPlay: false },
        { userId: "b", gameId: 1, sentiment: null, wantToPlay: true, mustPlay: false },
      ],
    });
    expect(result[0].reasons.map((r) => r.text)).toContain("Sam & Alex want to play it");
  });

  it("lets one person's must-play vote outweigh a single keen vote", () => {
    const result = scoreNight({
      ...base,
      games: [game({ id: 1, name: "Keen" }), game({ id: 2, name: "Must" })],
      opinions: [
        { userId: "a", gameId: 1, sentiment: "like", wantToPlay: true, mustPlay: false },
        { userId: "b", gameId: 2, sentiment: null, wantToPlay: false, mustPlay: true },
      ],
    });
    expect(result.map((r) => r.game.name)).toEqual(["Must", "Keen"]);
    expect(result[0].reasons.map((r) => r.text)).toContain("🔥 Alex really wants to play it");
  });

  it("penalises games played in the last two weeks", () => {
    const result = scoreNight({
      ...base,
      games: [game({ id: 1, name: "Recent", lastPlayedOn: "2026-10-12" }), game({ id: 2, name: "Older" })],
    });
    expect(result.map((r) => r.game.name)).toEqual(["Older", "Recent"]);
    expect(result[1].reasons[0].text).toBe("Played 4 days ago");
  });

  it("labels a game new on the shelf and gives it a small lift", () => {
    const day = 86_400_000;
    const today = Date.parse(base.today);
    const result = scoreNight({
      ...base,
      games: [game({ id: 1, name: "Fresh", added: { at: today - 3 * day, by: "a" } }), game({ id: 2, name: "Old", added: { at: today - 200 * day, by: "a" } }), game({ id: 3, name: "Undated" })],
    });
    const labeled = (name: string) => result.find((r) => r.game.name === name)!.reasons.some((r) => r.text === "New on the shelf");
    expect([labeled("Fresh"), labeled("Old"), labeled("Undated")]).toEqual([true, false, false]);
    const score = (name: string) => result.find((r) => r.game.name === name)!.score;
    expect(score("Fresh")).toBe(score("Old") + 1);
    expect(score("Old")).toBe(score("Undated"));
    expect(result[0].game.name).toBe("Fresh");
  });
});

describe("sharedReasons", () => {
  const best = { text: "Best at 4", tone: "good" } as const;
  const fresh = { text: "Never played together", tone: "neutral" } as const;
  const loves = { text: "Sam loves it", tone: "good", taste: true } as const;

  it("says a label on every game once, and marks one on most of them", () => {
    const { every, most } = sharedReasons([[best, loves, fresh], [best, fresh], [best, fresh], [best], [best, fresh]]);
    expect(every).toEqual([best]);
    expect([...most]).toEqual(["Never played together"]);
  });

  it("leaves a short list alone, where nothing repeats much", () => {
    const { every, most } = sharedReasons([[best], [best]]);
    expect(every).toEqual([]);
    expect(most.size).toBe(0);
  });
});
