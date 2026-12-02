import { describe, expect, it } from "vitest";
import type { NightGame, NightOpinion } from "./night";
import { type SplitBase, splitTables, tableChoices, tableSizes } from "./split-tables";

const game = (over: Partial<NightGame> & Pick<NightGame, "id" | "name">): NightGame => ({
  minPlayers: 2,
  maxPlayers: 4,
  bestPlayers: [],
  notRecommendedPlayers: [],
  minPlaytime: 30,
  maxPlaytime: 60,
  weight: 2.5,
  ownerIds: ["a", "b", "c", "d", "e", "f", "g", "h"],
  lastPlayedOn: "2026-01-01",
  playCount: 3,
  playedBy: [],
  ...over,
});

const love = (userId: string, gameId: number): NightOpinion => ({ userId, gameId, sentiment: "love", wantToPlay: true, mustPlay: false });
const nope = (userId: string, gameId: number): NightOpinion => ({ userId, gameId, sentiment: "nope", wantToPlay: false, mustPlay: false });

const base: SplitBase = {
  games: [game({ id: 1, name: "Brass" }), game({ id: 2, name: "Cascadia" }), game({ id: 3, name: "Azul" })],
  opinions: [],
  rankings: [],
  names: {},
  minutes: null,
  ownedByPresentOnly: true,
  today: "2026-12-01",
};

describe("tableChoices and tableSizes", () => {
  it("offers from two tables up to one for every two people, starting at about four a table", () => {
    expect(tableChoices(3)).toEqual({ choices: [], start: null });
    expect(tableChoices(8)).toEqual({ choices: [2, 3, 4], start: 2 });
    expect(tableChoices(14)).toEqual({ choices: [2, 3, 4, 5, 6], start: 4 });
  });

  it("splits people as evenly as they go", () => {
    expect(tableSizes(7, 2)).toEqual([4, 3]);
    expect(tableSizes(10, 3)).toEqual([4, 3, 3]);
  });
});

describe("splitTables", () => {
  it("sits people at the game they'd enjoy, a game to a table", () => {
    const opinions = [love("a", 1), love("b", 1), love("c", 1), love("d", 1), love("e", 2), love("f", 2), love("g", 2), love("h", 2), nope("a", 2), nope("e", 1)];
    const tables = splitTables({ ...base, opinions }, ["a", "e", "b", "f", "c", "g", "d", "h"], 0, 2)!;
    const byGame = Object.fromEntries(tables.map((t) => [t.gameId, [...t.members].sort()]));
    expect(byGame).toEqual({ 1: ["a", "b", "c", "d"], 2: ["e", "f", "g", "h"] });
  });

  it("fills the seats left with guests", () => {
    const tables = splitTables(base, ["a", "b", "c"], 3, 2)!;
    expect(tables.map((t) => t.members.length + t.others)).toEqual([3, 3]);
    expect(tables.reduce((n, t) => n + t.others, 0)).toBe(3);
  });

  it("gives up when there aren't enough games for the tables", () => {
    expect(splitTables({ ...base, games: [game({ id: 1, name: "Brass" })] }, ["a", "b", "c", "d"], 0, 2)).toBeNull();
  });

  it("keeps a game at a table where someone owns it", () => {
    const games = [game({ id: 1, name: "Brass", ownerIds: ["a"] }), game({ id: 2, name: "Cascadia", ownerIds: ["c"] })];
    const tables = splitTables({ ...base, games }, ["a", "b", "c", "d"], 0, 2)!;
    for (const t of tables) expect(t.members).toContain(t.gameId === 1 ? "a" : "c");
  });
});
