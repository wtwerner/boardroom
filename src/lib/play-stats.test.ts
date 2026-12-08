import { describe, expect, it } from "vitest";
import { buildStats, eventsOf, longestGap, mostPlayed, peopleStats, type StatPlay, weekStreak, yearRows } from "./play-stats";

const p = (date: string, game: string, players: number[], night: StatPlay["night"] = "core", weight: number | null = 2): StatPlay => ({
  date,
  night,
  game,
  weight,
  heavy: weight !== null && weight >= 2.75,
  players,
  outcome: null,
  winners: [],
});

describe("eventsOf", () => {
  it("counts each kind of night on a day as its own event", () => {
    const events = eventsOf([p("2025-03-07", "1", [1, 2]), p("2025-03-07", "2", [2, 3]), p("2025-03-07", "3", [4], "casual")]);
    expect(events).toEqual([
      { night: "casual", date: "2025-03-07", plays: 1, games: 1, people: 1 },
      { night: "core", date: "2025-03-07", plays: 2, games: 2, people: 3 },
    ]);
  });
});

describe("weekStreak", () => {
  it("counts weeks from Monday to Sunday, so a Sunday and the next Monday are two weeks", () => {
    // Sunday 9 March, Monday 10 March, Friday 21 March, then a skipped week
    expect(weekStreak(["2025-03-09", "2025-03-10", "2025-03-21", "2025-04-04"])).toEqual({ weeks: 3, from: "2025-03-09", to: "2025-03-21" });
  });

  it("keeps two events in one week as one", () => {
    expect(weekStreak(["2025-03-10", "2025-03-14"])).toEqual({ weeks: 1, from: "2025-03-10", to: "2025-03-14" });
  });

  it("is nothing without events", () => {
    expect(weekStreak([])).toBeNull();
  });
});

describe("longestGap", () => {
  it("finds the longest wait between one event and the next", () => {
    expect(longestGap(["2025-01-01", "2025-01-08", "2025-02-20", "2025-02-27"])).toEqual({ days: 43, from: "2025-01-08", to: "2025-02-20" });
  });

  it("needs two events", () => {
    expect(longestGap(["2025-01-01"])).toBeNull();
  });
});

describe("peopleStats", () => {
  it("counts the most events in a row someone came to, one kind of night at a time", () => {
    const plays = [
      p("2025-01-03", "1", [1, 2]),
      p("2025-01-04", "1", [3], "casual"),
      p("2025-01-10", "1", [1]),
      p("2025-01-17", "1", [1, 2]),
      p("2025-01-24", "1", [2]),
    ];
    const [sam, alex] = peopleStats(plays);
    expect(sam).toMatchObject({ id: 1, events: 3, run: 3 });
    expect(alex).toMatchObject({ id: 2, events: 3, run: 2 });
  });

  it("picks the game someone played most, the latest on a tie", () => {
    const [sam] = peopleStats([p("2025-01-03", "1", [1]), p("2025-01-10", "2", [1]), p("2025-01-17", "1", [1]), p("2025-01-24", "2", [1])]);
    expect(sam.top).toEqual({ game: "2", plays: 2 });
    expect(sam.byNight).toEqual({ core: 4, casual: 0 });
  });
});

describe("mostPlayed", () => {
  it("orders by plays, then by the latest played", () => {
    const games = mostPlayed([p("2025-01-03", "1", [1]), p("2025-01-10", "2", [1, 2]), p("2025-01-10", "1", [2]), p("2025-02-01", "2", [3], "casual")]);
    expect(games.map((g) => [g.game, g.plays, g.people])).toEqual([
      ["2", 2, 3],
      ["1", 2, 2],
    ]);
    expect(games[0].byNight).toEqual({ core: 1, casual: 1 });
  });
});

describe("buildStats", () => {
  const plays = [
    p("2024-11-01", "1", [1, 2], "core", 3.5),
    p("2025-01-03", "1", [1, 2], "core", 3.5),
    p("2025-01-03", "2", [1, 2, 3]),
    p("2025-01-04", "3", [3, 4], "casual", null),
  ];

  it("counts a game as new to the group only in the year it was first played", () => {
    const year = buildStats(plays, "2025");
    expect(year.newGames.map((g) => g.game)).toEqual(["3", "2"]);
    expect(year.totals.plays).toEqual({ core: 2, casual: 1, total: 3 });
    expect(year.totals.events).toEqual({ core: 1, casual: 1, total: 2 });
    expect(year.players).toBe(4);
  });

  it("finds the year's records", () => {
    const { records } = buildStats(plays, "2025");
    expect(records.biggest).toMatchObject({ date: "2025-01-03", plays: 2, people: 3 });
    expect(records.heavyShare).toBeCloseTo(1 / 3);
    expect(records.heaviest?.game).toBe("1");
    expect(records.busiest).toEqual({ month: "2025-01", plays: 3, events: 2 });
    // 3 January 2025 was a Friday and the 4th a Saturday: one each, so neither is the usual day
    expect(records.usualDay).toBeNull();
    expect(buildStats([...plays, p("2025-01-10", "2", [1])], "2025").records.usualDay).toEqual({ day: 5, share: 2 / 3 });
  });

  it("covers every play for all time", () => {
    const all = buildStats(plays, null);
    expect(all.totals.plays.total).toBe(4);
    expect(all.first).toBe("2024-11-01");
    expect(all.records.gap).toEqual({ days: 63, from: "2024-11-01", to: "2025-01-03" });
  });
});

describe("yearRows", () => {
  it("lists each year with plays, newest first", () => {
    expect(yearRows([p("2024-11-01", "1", [1]), p("2025-01-03", "1", [1]), p("2025-01-03", "2", [1])])).toEqual([
      { year: "2025", plays: 2, events: 1, games: 2, newGames: 1 },
      { year: "2024", plays: 1, events: 1, games: 1, newGames: 1 },
    ]);
  });
});
