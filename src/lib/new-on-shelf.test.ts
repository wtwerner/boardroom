import { describe, expect, it } from "vitest";
import { NEW_ON_SHELF_DAYS, copiesAdded, firstAdded, newOnShelf, ownedSinceFor } from "./new-on-shelf";

const day = 86_400_000;
const now = new Date("2026-12-10T12:00:00Z");
const earlier = new Date("2026-11-01T12:00:00Z");

describe("ownedSinceFor", () => {
  it("dates nothing in someone's first collection: they owned it before joining", () => {
    expect(ownedSinceFor([], now)(1)).toBeNull();
  });

  it("keeps the date of what they owned already, and dates what's new to them now", () => {
    const since = ownedSinceFor(
      [
        { gameId: 1, own: true, ownedSince: earlier },
        { gameId: 2, own: true, ownedSince: null },
        { gameId: 3, own: false, ownedSince: null },
      ],
      now,
    );
    expect(since(1)).toBe(earlier);
    expect(since(2)).toBeNull();
    // On their wishlist last time, bought since
    expect(since(3)).toBe(now);
    expect(since(4)).toBe(now);
  });
});

describe("firstAdded", () => {
  it("is the first copy's", () => {
    expect(firstAdded([{ at: 5, by: "u-alex" }, { at: 3, by: "u-sam" }])).toEqual({ at: 3, by: "u-sam" });
  });

  it("is nothing when any copy was there before dates were kept", () => {
    expect(firstAdded([{ at: 5, by: "u-alex" }, null])).toBeNull();
    expect(copiesAdded([{ userId: "u-alex", ownedSince: now }, { userId: "u-sam", ownedSince: null }])).toBeNull();
    expect(firstAdded([])).toBeNull();
  });
});

describe("newOnShelf", () => {
  it("keeps games added in the window, newest first", () => {
    const games = [
      { id: 1, added: { at: now.getTime() - 3 * day, by: "u-sam" } },
      { id: 2, added: { at: now.getTime() - (NEW_ON_SHELF_DAYS + 1) * day, by: "u-sam" } },
      { id: 3, added: null },
      { id: 4, added: { at: now.getTime() - day, by: "u-alex" } },
    ];
    expect(newOnShelf(games, Infinity, now.getTime()).map((g) => g.id)).toEqual([4, 1]);
    expect(newOnShelf(games, 1, now.getTime()).map((g) => g.id)).toEqual([4]);
  });
});
