import { describe, expect, it } from "vitest";
import { matchTier, rankCards, searchKey, shortlist } from "./bgg-rank";

describe("searchKey", () => {
  it("drops case, accents and punctuation", () => {
    expect(searchKey("Café: Crème!")).toBe("cafe creme");
    expect(searchKey("  7 Wonders – Duel ")).toBe("7 wonders duel");
  });
});

describe("matchTier", () => {
  it("ranks the whole name, then its start, then a word's start, then anywhere", () => {
    expect(matchTier("Catan", "catan")).toBe(0);
    expect(matchTier("Catan Junior", "catan")).toBe(1);
    expect(matchTier("The Castles of Burgundy", "castles of")).toBe(2);
    expect(matchTier("Dominion: Seaside", "aside")).toBe(3);
    expect(matchTier("Azul", "catan")).toBe(4);
  });

  it("ignores punctuation in either", () => {
    expect(matchTier("Brass: Birmingham", "brass birmingham")).toBe(0);
  });
});

describe("shortlist", () => {
  it("keeps the best matches, shortest names first, once each", () => {
    const hits = [
      { id: 3, name: "Catan: Seafarers" },
      { id: 1, name: "Catan" },
      { id: 4, name: "Azul" },
      { id: 2, name: "Catan Junior" },
      { id: 1, name: "Catan" },
    ];
    expect(shortlist(hits, "catan").map((h) => h.id)).toEqual([1, 2, 3]);
    expect(shortlist(hits, "catan", 2).map((h) => h.id)).toEqual([1, 2]);
  });
});

describe("rankCards", () => {
  const hits = [
    { id: 1, name: "Wingspan" },
    { id: 2, name: "Wingspan" },
    { id: 3, name: "Wingspan Asia" },
    { id: 4, name: "Wingspan: European Expansion" },
  ];
  const card = (id: number, usersRated: number | null, expansion = false) => ({ id, usersRated, expansion });

  it("puts the edition most people rated first among equal matches, and leaves out expansions", () => {
    const ranked = rankCards(hits, [card(2, 120), card(3, 9000), card(4, 20000, true), card(1, 95000)], "wingspan");
    expect(ranked.map((c) => c.id)).toEqual([1, 2, 3]);
  });

  it("stops at the size asked for", () => {
    expect(rankCards(hits, [card(1, 1), card(2, 2), card(3, 3)], "wingspan", 2).map((c) => c.id)).toEqual([2, 1]);
  });
});
