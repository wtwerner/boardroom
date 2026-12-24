import { describe, expect, it } from "vitest";
import { componentText } from "./discord-message";
import { buildGamesPanel, buildIdeas, matchGames, offeredIn, proposedLine } from "./games-message";
import { parseActionId } from "./interactions";

type Menu = { custom_id: string; min_values: number; max_values: number; options: { label: string; value: string; description?: string; default?: boolean }[] };
const menus = (m: { components: Record<string, unknown>[] }) =>
  m.components.flatMap((c) => (c.components as Record<string, unknown>[] | undefined) ?? []).filter((c) => c.type === 3) as unknown as Menu[];
const game = (planId: number, votes = 0, mine = false) => ({ planId, name: `Game ${planId}`, votes, mine });

describe("buildGamesPanel", () => {
  it("has every proposal in a menu that takes any number, most voted first, with mine picked", () => {
    const m = buildGamesPanel({ nightId: 12, title: "Thursday heavy", games: [game(1), game(2, 3, true), game(3, 1)] });
    const [menu, ...rest] = menus(m);
    expect(rest).toEqual([]);
    expect(parseActionId(menu.custom_id)).toEqual({ kind: "gamesVote", nightId: 12, menu: 0 });
    expect([menu.min_values, menu.max_values]).toEqual([0, 3]);
    expect(menu.options).toEqual([
      { label: "Game 2", value: "2", description: "3 votes", default: true },
      { label: "Game 3", value: "3", description: "1 vote", default: false },
      { label: "Game 1", value: "1", description: "No votes yet", default: false },
    ]);
    expect(componentText(m.components)).toContain("You've picked 1 of 3.");
  });

  it("splits a long list into menus of 25", () => {
    const all = menus(buildGamesPanel({ nightId: 12, title: "Thursday heavy", games: Array.from({ length: 30 }, (_, i) => game(i + 1)) }));
    expect(all.map((m) => m.options.length)).toEqual([25, 5]);
    expect(all.map((m) => parseActionId(m.custom_id))).toEqual([0, 1].map((menu) => ({ kind: "gamesVote", nightId: 12, menu })));
  });

  it("offers only proposing when nothing is yet", () => {
    const m = buildGamesPanel({ nightId: 12, title: "Thursday heavy", games: [] });
    expect(menus(m)).toEqual([]);
    expect(componentText(m.components)).toContain("Nothing's proposed yet.");
    expect(JSON.stringify(m.components)).toContain("Propose a game");
  });
});

describe("offeredIn", () => {
  it("reads what a menu offered from the message it was on, and not another menu's", () => {
    const m = buildGamesPanel({ nightId: 12, title: "Thursday heavy", games: Array.from({ length: 27 }, (_, i) => game(i + 1)) });
    expect(offeredIn(m.components, "v1:gamesVote:12:1")).toEqual([26, 27]);
    expect(offeredIn(m.components, "v1:gamesVote:13:0")).toEqual([]);
    expect(offeredIn(undefined, "v1:gamesVote:12:0")).toEqual([]);
  });
});

describe("buildIdeas", () => {
  it("offers the recommendations to propose any of, with why", () => {
    const m = buildIdeas({ nightId: 12, command: "event", ideas: [{ id: 7, name: "Azul", why: "Best with 4" }, { id: 8, name: "Brass", why: "" }] });
    const [menu] = menus(m);
    expect(parseActionId(menu.custom_id)).toEqual({ kind: "gamesPropose", nightId: 12 });
    expect([menu.min_values, menu.max_values]).toEqual([1, 2]);
    expect(menu.options).toEqual([{ label: "Azul", value: "7", description: "Best with 4" }, { label: "Brass", value: "8" }]);
    expect(m.content).toContain("`/event propose`");
  });

  it("points to the command when there are none", () => {
    expect(buildIdeas({ nightId: 12, command: "session", ideas: [] })).toMatchObject({ components: [], content: expect.stringContaining("`/session propose`") });
  });
});

describe("proposedLine", () => {
  it("says what's new and what was there already", () => {
    expect(proposedLine([{ name: "Azul", already: false }])).toBe("Proposed **Azul**, with your vote on it.");
    expect(proposedLine([{ name: "Azul", already: false }, { name: "Brass", already: false }, { name: "Catan", already: true }])).toBe(
      "Proposed **Azul** and **Brass**, with your vote on them. **Catan** was proposed already, and your vote's on it.",
    );
  });
});

describe("matchGames", () => {
  it("finds what's typed anywhere in a name, names that start with it first", () => {
    const games = ["Lost Cities", "Cities: Skylines", "Azul"].map((name) => ({ name }));
    expect(matchGames(games, " cit").map((g) => g.name)).toEqual(["Cities: Skylines", "Lost Cities"]);
    expect(matchGames(games, "")).toEqual(games);
  });
});
