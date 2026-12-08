import { describe, expect, it } from "vitest";
import { byStart, clash, knowhow, clashesWith, currentTable, playersNeeded, seatAll, seatCount, tableLength, tableStart } from "./tables";

const TZ = "America/Chicago";
const at = (iso: string) => new Date(iso);

describe("seatCount", () => {
  it("takes the number given, then the game's most players, then no limit", () => {
    expect(seatCount(3, { maxPlayers: 5 })).toBe(3);
    expect(seatCount(null, { maxPlayers: 5 })).toBe(5);
    expect(seatCount(null, { maxPlayers: null })).toBeNull();
    expect(seatCount(null, null)).toBeNull();
  });
});

describe("seatAll", () => {
  const one = at("2026-12-12T19:00:00Z");
  const four = at("2026-12-12T22:00:00Z");
  const sat = (playerId: number, n: number) => ({ playerId, satAt: new Date(n) });
  const ids = (xs: { playerId: number }[]) => xs.map((s) => s.playerId);

  it("seats first come first served, and the rest wait", () => {
    const seats = seatAll([{ id: 1, start: one, minutes: 60, seats: 2, sat: [sat(3, 3), sat(1, 1), sat(2, 2)] }], new Set([1, 2, 3]));
    expect(ids(seats.get(1)!.seated)).toEqual([1, 2]);
    expect(ids(seats.get(1)!.waiting)).toEqual([3]);
  });

  it("keeps someone waiting at a table on at the same time as their seat, and the next in line gets it", () => {
    const seats = seatAll(
      [
        { id: 1, start: one, minutes: 60, seats: 2, sat: [sat(1, 1)] },
        // 1 is waiting here too; when 2 leaves, the seat goes to 3, since 1 is sitting at table 1
        { id: 2, start: one, minutes: 60, seats: 1, sat: [sat(1, 2), sat(3, 3)] },
      ],
      new Set([1, 3]),
    );
    expect(ids(seats.get(2)!.seated)).toEqual([3]);
    expect(ids(seats.get(2)!.waiting)).toEqual([1]);
  });

  it("seats someone at tables on at different times", () => {
    const seats = seatAll(
      [
        { id: 1, start: one, minutes: 120, seats: 4, sat: [sat(1, 1)] },
        { id: 2, start: four, minutes: 60, seats: 4, sat: [sat(1, 2)] },
      ],
      new Set([1]),
    );
    expect(ids(seats.get(2)!.seated)).toEqual([1]);
  });

  it("leaves out anyone not going", () => {
    const seats = seatAll([{ id: 1, start: one, minutes: null, seats: null, sat: [sat(1, 1), sat(2, 2)] }], new Set([2]));
    expect(ids(seats.get(1)!.seated)).toEqual([2]);
  });
});

describe("knowhow", () => {
  const seated = [
    { playerId: 1, name: "Sam", userId: "u-sam" },
    { playerId: 2, name: "Alex", userId: "u-alex" },
    { playerId: 3, name: "Drew", userId: null },
  ];

  it("names whoever's played it most, with the group or on BGG", () => {
    expect(knowhow(seated, new Map([[1, 3], [2, 1]]), { "u-alex": 12 }).knows).toEqual({ name: "Alex", plays: 12 });
    expect(knowhow(seated, new Map([[1, 3]]), {}).knows).toEqual({ name: "Sam", plays: 3 });
  });

  it("names nobody under a couple of plays", () => {
    expect(knowhow(seated, new Map([[1, 1]]), {}).knows).toBeNull();
  });

  it("lists who's never played it", () => {
    expect(knowhow(seated, new Map([[1, 3]]), { "u-alex": 1 }).newTo).toEqual(["Drew"]);
    expect(knowhow([], new Map(), {})).toEqual({ knows: null, newTo: [] });
  });
});

describe("playersNeeded", () => {
  it("counts up to the game's fewest players", () => {
    expect(playersNeeded(2, { minPlayers: 4 })).toBe(2);
    expect(playersNeeded(5, { minPlayers: 4 })).toBe(0);
    expect(playersNeeded(1, null)).toBe(0);
  });
});

describe("tableStart", () => {
  const event = at("2026-12-12T19:00:00Z"); // 1pm in Chicago

  it("is the event's start without a time", () => {
    expect(tableStart(event, null, TZ)).toEqual(event);
  });

  it("is that time on the event's date", () => {
    expect(tableStart(event, "16:00", TZ)).toEqual(at("2026-12-12T22:00:00Z"));
  });

  it("is the next day for a time before the event's", () => {
    const evening = at("2026-12-13T01:00:00Z"); // 7pm on the 12th in Chicago
    expect(tableStart(evening, "00:30", TZ)).toEqual(at("2026-12-13T06:30:00Z"));
  });
});

describe("tableLength", () => {
  it("takes the longest playing time, then the shortest", () => {
    expect(tableLength({ minPlaytime: 60, maxPlaytime: 120 })).toBe(120);
    expect(tableLength({ minPlaytime: 45, maxPlaytime: null })).toBe(45);
    expect(tableLength({ minPlaytime: null, maxPlaytime: 0 })).toBeNull();
    expect(tableLength(null)).toBeNull();
  });
});

describe("clash", () => {
  const one = at("2026-12-12T19:00:00Z");
  const t = (id: number, start: Date, minutes: number | null) => ({ id, start, minutes });

  it("clashes when two start together, even without a length", () => {
    expect(clash(t(1, one, null), t(2, one, null))).toBe(true);
  });

  it("clashes when one starts before the other's game is done", () => {
    expect(clash(t(1, one, 120), t(2, at("2026-12-12T20:00:00Z"), 60))).toBe(true);
    expect(clash(t(2, at("2026-12-12T20:00:00Z"), 60), t(1, one, 120))).toBe(true);
  });

  it("doesn't clash once the first is done, or when its length isn't known", () => {
    expect(clash(t(1, one, 120), t(2, at("2026-12-12T22:00:00Z"), 60))).toBe(false);
    expect(clash(t(1, one, null), t(2, at("2026-12-12T20:00:00Z"), 60))).toBe(false);
  });

  it("never clashes with itself", () => {
    expect(clash(t(1, one, 60), t(1, one, 60))).toBe(false);
  });

  it("finds the tables someone would leave", () => {
    const mine = [t(1, one, 120), t(3, at("2026-12-12T22:00:00Z"), 60)];
    expect(clashesWith(t(2, one, 90), mine).map((x) => x.id)).toEqual([1]);
  });
});

describe("byStart and currentTable", () => {
  const one = at("2026-12-12T19:00:00Z");
  const four = at("2026-12-12T22:00:00Z");
  const tables = [
    { id: 3, start: four, minutes: 120 },
    { id: 1, start: one, minutes: 120 },
    { id: 2, start: one, minutes: 60 },
  ];

  it("sorts by start, then the order they were added", () => {
    expect(byStart(tables).map((t) => t.id)).toEqual([1, 2, 3]);
  });

  it("picks the table I'm at that's on now", () => {
    expect(currentTable(tables, new Set([2, 3]), at("2026-12-12T22:30:00Z"))?.id).toBe(3);
    expect(currentTable(tables, new Set([2, 3]), at("2026-12-12T19:30:00Z"))?.id).toBe(2);
  });

  it("falls back to one that's on, then the first", () => {
    expect(currentTable(tables, new Set(), at("2026-12-12T22:30:00Z"))?.id).toBe(3);
    expect(currentTable(tables, new Set(), at("2026-12-12T18:00:00Z"))?.id).toBe(1);
    expect(currentTable([], new Set(), one)).toBeNull();
  });
});
