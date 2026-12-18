import { describe, expect, it } from "vitest";
import type { PersonChance } from "./group-chance";
import { EMPTY_FILTER, type FilterableGame, activeCount, allowedFilter, applyFilter, describeFilter, filterChips, filterGames, filterQuery, freeName, groupFor, normalizeQuery, parseFilter, shelfTags, sortFits, suitsPlayers } from "./shelf-filter";

const game = (id: number, name: string, extra: Partial<FilterableGame> = {}): FilterableGame => ({
  id,
  name,
  minPlayers: 2,
  maxPlayers: 4,
  bestPlayers: [3],
  notRecommendedPlayers: [],
  minPlaytime: 45,
  maxPlaytime: 60,
  weight: 2,
  bggRating: 7,
  categories: [],
  mechanics: [],
  ownerIds: ["u-sam"],
  plays: 0,
  nightPlays: { core: 0, casual: 0 },
  lastPlayed: null,
  sentiments: [],
  wantToPlay: [],
  mustPlay: [],
  ...extra,
});

const ctx = { myId: "u-sam", groups: { "@core": ["u-sam", "u-alex"], "@casual": ["u-alex", "u-jordan", "u-casey"] }, onBga: new Set([2]), shameRank: new Map([[3, 0], [1, 1]]) };
const names = (games: FilterableGame[]) => games.map((g) => g.name);
const parse = (q: string) => parseFilter(new URLSearchParams(q));

describe("parseFilter and filterQuery", () => {
  it("round-trips a full filter", () => {
    const q = "q=root&players=4&fit=best&weight=1.5-2.75&time=90&owners=u-sam,@casual&with=u-alex,u-jordan&played=new-casual&mine=unrated&tag=Deck%2C%20Bag%2C%20and%20Pool%20Building&rating=7.5&must=1&wanted=1&nonope=1&bga=1&sort=light";
    const f = parse(q);
    expect(f).toMatchObject({ q: "root", players: 4, fit: "best", weightMin: 1.5, weightMax: 2.75, time: 90, owners: ["u-sam", "@casual"], with: ["u-alex", "u-jordan"], tags: ["Deck, Bag, and Pool Building"], rating: 7.5, sort: "light" });
    expect(parse(filterQuery(f))).toEqual(f);
  });

  it("is empty for no filter, and leaves out defaults", () => {
    expect(filterQuery(EMPTY_FILTER)).toBe("");
    expect(parse("")).toEqual(EMPTY_FILTER);
    // The fit means nothing without a count
    expect(filterQuery({ ...EMPTY_FILTER, fit: "best" })).toBe("");
    expect(filterQuery({ ...EMPTY_FILTER, sort: "name" })).toBe("");
  });

  it("drops what it doesn't recognize", () => {
    expect(parse("players=0&time=abc&fit=always&played=sometimes&sort=random&weight=7-9&rating=11&bga=yes")).toEqual(EMPTY_FILTER);
  });

  it("keeps an open-ended weight and swaps a backward one", () => {
    expect(parse("weight=3-")).toMatchObject({ weightMin: 3, weightMax: null });
    expect(parse("weight=-2.5")).toMatchObject({ weightMin: null, weightMax: 2.5 });
    expect(parse("weight=4-2")).toMatchObject({ weightMin: 2, weightMax: 4 });
    expect(filterQuery(parse("weight=3-"))).toBe("weight=3-");
  });

  it("reads People pages' one-owner link", () => {
    expect(parse("owner=u-alex").owners).toEqual(["u-alex"]);
  });

  it("puts the shelf of shame in best-bets order unless another order is picked", () => {
    expect(parse("shame=1").sort).toBe("bet");
    expect(filterQuery(parse("shame=1"))).toBe("shame=1");
    expect(filterQuery({ ...parse("shame=1"), sort: "name" })).toBe("shame=1&sort=name");
  });

  it("puts what suits them first once people are picked as playing", () => {
    expect(parse("with=u-sam").sort).toBe("best");
    expect(parse("with=u-sam&shame=1").sort).toBe("best");
    expect(filterQuery(parse("with=u-sam"))).toBe("with=u-sam");
    expect(filterQuery({ ...parse("with=u-sam"), sort: "name" })).toBe("with=u-sam&sort=name");
    expect(sortFits("best", parse(""))).toBe(false);
  });

  it("normalizes the order a query comes in", () => {
    expect(normalizeQuery("sort=plays&players=3&junk=1")).toBe("players=3&sort=plays");
  });
});

describe("suitsPlayers", () => {
  const g = game(1, "Root", { minPlayers: 2, maxPlayers: 4, bestPlayers: [4], notRecommendedPlayers: [2] });
  it("plays: anything in its range", () => {
    expect([1, 2, 3, 4, 5].map((n) => suitsPlayers(g, n, "plays"))).toEqual([false, true, true, true, false]);
  });
  it("good: leaves out counts BGG's voters advise against", () => {
    expect([2, 3, 4].map((n) => suitsPlayers(g, n, "good"))).toEqual([false, true, true]);
  });
  it("best: only BGG's best counts", () => {
    expect([3, 4].map((n) => suitsPlayers(g, n, "best"))).toEqual([false, true]);
  });
  it("only: games for exactly that many", () => {
    const duel = { ...g, minPlayers: 2, maxPlayers: 2 };
    expect([1, 2, 3].map((n) => suitsPlayers(duel, n, "only"))).toEqual([false, true, false]);
    expect(suitsPlayers(g, 2, "only")).toBe(false);
    // A solo mode makes it a game for one or two
    expect(suitsPlayers({ ...duel, minPlayers: 1 }, 2, "only")).toBe(false);
  });
  it("leaves out a game with no player counts", () => {
    expect(suitsPlayers({ ...g, minPlayers: null }, 3, "plays")).toBe(false);
    expect(suitsPlayers({ ...g, minPlayers: null, maxPlayers: null }, 2, "only")).toBe(false);
  });
});

describe("applyFilter", () => {
  const shelf = [
    game(1, "Azul", { weight: 1.8, maxPlaytime: 45, ownerIds: ["u-jordan"], plays: 3, nightPlays: { core: 0, casual: 3 }, lastPlayed: "2026-10-01", sentiments: [{ userId: "u-alex", sentiment: "love" }, { userId: "u-sam", sentiment: "like" }] }),
    game(2, "Brass", { weight: 3.9, maxPlaytime: 120, minPlayers: 2, maxPlayers: 4, plays: 1, nightPlays: { core: 1, casual: 0 }, lastPlayed: "2026-06-01", sentiments: [{ userId: "u-jordan", sentiment: "nope" }], categories: ["Economic"] }),
    game(3, "Cascadia", { weight: 1.9, maxPlaytime: 45, ownerIds: ["u-casey"], mechanics: ["Tile Placement"], wantToPlay: ["u-casey"] }),
    game(4, "Dune", { weight: null, maxPlaytime: null, minPlaytime: null, bggRating: 8.2 }),
  ];

  it("sorts A–Z with no filter", () => {
    expect(names(applyFilter(shelf, EMPTY_FILTER, ctx))).toEqual(["Azul", "Brass", "Cascadia", "Dune"]);
  });

  it("narrows by weight, freely, leaving out games without one", () => {
    expect(names(applyFilter(shelf, parse("weight=-2"), ctx))).toEqual(["Azul", "Cascadia"]);
    expect(names(applyFilter(shelf, parse("weight=3-"), ctx))).toEqual(["Brass"]);
  });

  it("narrows by length, going by the longest listed time", () => {
    expect(names(applyFilter(shelf, parse("time=60"), ctx))).toEqual(["Azul", "Cascadia"]);
  });

  it("narrows to people's games, and a group's", () => {
    expect(names(applyFilter(shelf, parse("owners=u-jordan,u-casey"), ctx))).toEqual(["Azul", "Cascadia"]);
    expect(names(applyFilter(shelf, parse("owners=@casual"), ctx))).toEqual(["Azul", "Cascadia"]);
    // A group this person can't see narrows to nothing in particular
    expect(names(applyFilter(shelf, parse("owners=@hidden"), { ...ctx, groups: {} }))).toHaveLength(4);
  });

  it("narrows by where it's been played", () => {
    expect(names(applyFilter(shelf, parse("played=never"), ctx))).toEqual(["Cascadia", "Dune"]);
    expect(names(applyFilter(shelf, parse("played=casual"), ctx))).toEqual(["Azul"]);
    expect(names(applyFilter(shelf, parse("played=new-casual"), ctx))).toEqual(["Brass", "Cascadia", "Dune"]);
  });

  it("narrows by your own say", () => {
    expect(names(applyFilter(shelf, parse("mine=unrated"), ctx))).toEqual(["Brass", "Cascadia", "Dune"]);
    expect(names(applyFilter(shelf, parse("mine=liked"), ctx))).toEqual(["Azul"]);
  });

  it("narrows by categories and mechanics, all of them, and BGG rating", () => {
    expect(names(applyFilter(shelf, parse("tag=Economic"), ctx))).toEqual(["Brass"]);
    expect(names(applyFilter(shelf, parse("tag=Economic&tag=Tile%20Placement"), ctx))).toEqual([]);
    expect(names(applyFilter(shelf, parse("tag=Tile%20Placement"), ctx))).toEqual(["Cascadia"]);
    expect(names(applyFilter(shelf, parse("rating=8"), ctx))).toEqual(["Dune"]);
  });

  it("goes by the people playing for wants, turn-downs and favorites", () => {
    expect(names(applyFilter(shelf, parse("nonope=1"), ctx))).toEqual(["Azul", "Cascadia", "Dune"]);
    // Jordan's no doesn't count when Jordan isn't playing
    expect(names(applyFilter(shelf, parse("nonope=1&with=u-sam,u-alex"), ctx))).toHaveLength(4);
    expect(names(applyFilter(shelf, parse("wanted=1"), ctx))).toEqual(["Cascadia"]);
    expect(names(applyFilter(shelf, parse("wanted=1&with=u-sam"), ctx))).toEqual([]);
    expect(names(applyFilter(shelf, parse("sort=loved&with=@casual"), ctx))[0]).toBe("Azul");
    expect(names(applyFilter(shelf, parse("sort=loved&with=@casual"), ctx)).at(-1)).toBe("Brass");
  });

  it("puts first what the people playing would enjoy together, keeping anyone from a game they'd hate", () => {
    const fit = (chance: number, known = 1) => ({ chance, shown: chance, known });
    const taste = new Map<number, Record<string, PersonChance>>([
      [1, { "u-sam": fit(0.9), "u-alex": fit(0.8), "u-jordan": fit(0.1) }],
      [2, { "u-sam": fit(0.6), "u-alex": fit(0.6), "u-jordan": fit(0.6) }],
      [3, { "u-sam": fit(0.3), "u-alex": fit(0.4) }],
      // Dune: nobody has a say or a guess, so it goes last
    ]);
    const tasted = { ...ctx, taste };
    // Sam owns every one and none is best at either count, so it's their taste alone that orders them
    const shelf2 = shelf.map((g) => ({ ...g, ownerIds: ["u-sam"], bestPlayers: [] }));
    expect(names(applyFilter(shelf2, parse("with=u-sam,u-alex"), tasted))).toEqual(["Azul", "Brass", "Cascadia", "Dune"]);
    // Jordan would hate Azul: with Jordan playing, it drops below Brass, though its average is higher
    expect(names(applyFilter(shelf2, parse("with=u-sam,u-alex,u-jordan"), tasted))).toEqual(["Brass", "Azul", "Cascadia", "Dune"]);
    // A different crowd, a different order
    expect(names(applyFilter(shelf2, parse("with=u-jordan&players=2"), tasted))).toEqual(["Brass", "Azul", "Cascadia", "Dune"]);
    expect(groupFor(3, new Set(["u-jordan"]), taste)).toBeNull();
    expect(groupFor(1, new Set(["u-sam", "u-alex"]), taste)?.shown).toBeCloseTo(0.85);
  });

  it("leaves out games that don't play as many as are playing, unless a count is picked", () => {
    const counts = [game(1, "Azul", { minPlayers: 2, maxPlayers: 2, bestPlayers: [2] }), game(2, "Brass", { minPlayers: 3, maxPlayers: 4 }), game(3, "Cascadia", { minPlayers: 1, maxPlayers: 6 })];
    expect(names(applyFilter(counts, parse("with=u-sam,u-alex"), ctx))).toEqual(["Azul", "Cascadia"]);
    // A group counts as its people
    expect(names(applyFilter(counts, parse("with=@casual"), ctx))).toEqual(["Brass", "Cascadia"]);
    // A count picked wins: three of them and a guest
    expect(names(applyFilter(counts, parse("with=@casual&players=4"), ctx))).toEqual(["Brass", "Cascadia"]);
    expect(names(applyFilter(counts, parse("with=u-sam,u-alex&players=6"), ctx))).toEqual(["Cascadia"]);
    // The fit goes with the count they make
    expect(names(applyFilter(counts, parse("with=u-sam,u-alex&fit=best"), ctx))).toEqual(["Azul"]);
    expect(names(applyFilter(counts, parse("with=@casual&fit=best"), ctx))).toEqual(["Brass", "Cascadia"]);
  });

  it("puts the games someone playing owns first, then lifts what's best at their count", () => {
    const fit = (chance: number) => ({ chance, shown: chance, known: 1 });
    const taste = new Map<number, Record<string, PersonChance>>([
      [1, { "u-sam": fit(0.9), "u-alex": fit(0.9) }],
      [2, { "u-sam": fit(0.6), "u-alex": fit(0.6) }],
      [3, { "u-sam": fit(0.65), "u-alex": fit(0.65) }],
      [4, { "u-sam": fit(0.7), "u-alex": fit(0.7) }],
    ]);
    const owned = [
      // Jordan's, so it comes after theirs however much they'd enjoy it
      game(1, "Azul", { ownerIds: ["u-jordan"], bestPlayers: [] }),
      // Best at 2: lifted over Dune
      game(2, "Brass", { ownerIds: ["u-alex"], bestPlayers: [2] }),
      // BGG advises against 2: dropped below Brass
      game(3, "Cascadia", { ownerIds: ["u-sam"], bestPlayers: [], notRecommendedPlayers: [2] }),
      game(4, "Dune", { ownerIds: ["u-sam", "u-jordan"], bestPlayers: [] }),
    ];
    expect(names(applyFilter(owned, parse("with=u-sam,u-alex"), { ...ctx, taste }))).toEqual(["Brass", "Dune", "Cascadia", "Azul"]);
    // At 4, nothing's best or advised against: theirs by taste, then Jordan's
    expect(names(applyFilter(owned, parse("with=u-sam,u-alex&players=4"), { ...ctx, taste }))).toEqual(["Dune", "Cascadia", "Brass", "Azul"]);
    // Ownership only orders "Best for who's playing"
    expect(names(applyFilter(owned, parse("with=u-sam,u-alex&sort=name"), { ...ctx, taste }))).toEqual(["Azul", "Brass", "Cascadia", "Dune"]);
  });

  it("narrows to must-plays and puts them first, going by the people playing", () => {
    const votes = [
      game(1, "Azul", { wantToPlay: ["u-sam", "u-alex"] }),
      game(2, "Brass", { mustPlay: ["u-jordan"] }),
      game(3, "Cascadia", { mustPlay: ["u-alex", "u-casey"] }),
      game(4, "Dune", { mustPlay: ["u-sam"], wantToPlay: ["u-alex"] }),
      game(5, "Everdell"),
    ];
    expect(names(applyFilter(votes, parse("must=1"), ctx))).toEqual(["Brass", "Cascadia", "Dune"]);
    expect(names(applyFilter(votes, parse("must=1&with=@core"), ctx))).toEqual(["Cascadia", "Dune"]);
    // Most must-plays, then most want-to-plays, then A–Z
    expect(names(applyFilter(votes, parse("sort=must"), ctx))).toEqual(["Cascadia", "Dune", "Brass", "Azul", "Everdell"]);
    expect(names(applyFilter(votes, parse("sort=must&with=@core"), ctx))).toEqual(["Dune", "Cascadia", "Azul", "Brass", "Everdell"]);
    expect(filterChips(parse("must=1&with=u-sam"), new Map(), { core: "", casual: "" })[1].label).toBe("One of them must play it");
  });

  it("sorts with missing numbers last either way", () => {
    expect(names(applyFilter(shelf, parse("sort=weight"), ctx))).toEqual(["Brass", "Cascadia", "Azul", "Dune"]);
    expect(names(applyFilter(shelf, parse("sort=light"), ctx))).toEqual(["Azul", "Cascadia", "Brass", "Dune"]);
    expect(names(applyFilter(shelf, parse("sort=short"), ctx))).toEqual(["Azul", "Cascadia", "Brass", "Dune"]);
    expect(names(applyFilter(shelf, parse("sort=recent"), ctx)).slice(0, 2)).toEqual(["Azul", "Brass"]);
    const added = [
      game(1, "Azul", { added: { at: 100, by: "u-sam" } }),
      game(2, "Brass"),
      game(3, "Cascadia", { added: { at: 300, by: "u-alex" } }),
      game(4, "Arboretum"),
    ];
    expect(names(applyFilter(added, parse("sort=added"), ctx))).toEqual(["Cascadia", "Azul", "Arboretum", "Brass"]);
  });

  it("keeps to the shelf of shame in best-bets order, and to BGA", () => {
    expect(names(applyFilter(shelf, parse("shame=1"), ctx))).toEqual(["Cascadia", "Azul"]);
    expect(names(applyFilter(shelf, parse("bga=1"), ctx))).toEqual(["Brass"]);
  });
});

describe("activeCount", () => {
  it("counts the filters that are on, not the search or the order", () => {
    expect(activeCount(parse("q=root&sort=plays"))).toBe(0);
    expect(activeCount(parse("players=4&fit=best&weight=1-2&with=u-sam&tag=Economic&tag=Trains&bga=1"))).toBe(6);
  });
});

describe("filterChips", () => {
  it("clears just its own filter", () => {
    const f = parse("players=4&fit=best&tag=Economic&tag=Trains&shame=1");
    const chips = filterChips(f, new Map(), { core: "game night", casual: "open night" });
    expect(chips.map((c) => c.label)).toEqual(["4 players, best at it", "Economic", "Trains", "Shelf of shame"]);
    expect(filterQuery({ ...f, ...chips[1].clear })).toBe("players=4&fit=best&tag=Trains&shame=1");
    expect(filterQuery({ ...f, ...chips[0].clear })).toBe("tag=Economic&tag=Trains&shame=1");
  });
});

describe("shelfTags", () => {
  it("lists categories and mechanics, most common first", () => {
    const tags = shelfTags([{ categories: ["Economic", "Trains"], mechanics: null }, { categories: ["Trains"], mechanics: ["Auction"] }]);
    expect(tags.categories).toEqual([{ name: "Trains", count: 2 }, { name: "Economic", count: 1 }]);
    expect(tags.mechanics).toEqual([{ name: "Auction", count: 1 }]);
  });
});

describe("describeFilter", () => {
  const people = new Map([["u-sam", "Sam"], ["u-alex", "Alex"], ["@casual", "Open night regulars"]]);
  it("says what it narrows to", () => {
    expect(describeFilter(parse("players=2&fit=only"), people, { core: "game night", casual: "open night" })).toBe("2 players only");
    expect(describeFilter(parse("players=4&fit=best&weight=1-2.5&time=90&owners=@casual&with=u-sam,u-alex"), people, { core: "game night", casual: "open night" })).toBe(
      "4 players, best at it · Up to 90 min · Weight 1.0–2.5 · Owned by Open night regulars · With Sam, Alex",
    );
    expect(describeFilter(parse("played=new-casual"), people, { core: "game night", casual: "open night" })).toBe("New to open night");
    expect(describeFilter(parse("q=root&weight=3-"), people, { core: "game night", casual: "open night" })).toBe("“root” · Weight 3.0+");
  });
});

describe("allowedFilter", () => {
  const member = { people: ["u-sam", "u-alex", "@core", "@casual"], played: ["yes", "never", "core", "casual", "new-core", "new-casual"] as const, shame: true };
  const casual = { people: ["u-sam", "u-alex", "@casual"], played: ["yes", "never", "casual", "new-casual"] as const, shame: false };
  const link = parse("owners=@core,u-alex,u-gone&with=@casual,@core&played=new-core&shame=1");

  it("keeps everything a member can pick", () => {
    expect(allowedFilter(link, { ...member, played: [...member.played] })).toMatchObject({ owners: ["@core", "u-alex"], with: ["@casual", "@core"], played: "new-core", shame: true, sort: "best" });
  });

  it("drops the core group, its night and the shelf of shame for a casual account", () => {
    expect(allowedFilter(link, { ...casual, played: [...casual.played] })).toMatchObject({ owners: ["u-alex"], with: ["@casual"], played: null, shame: false, sort: "best" });
  });

  it("goes back to the usual order when nobody it can pick is left playing", () => {
    expect(allowedFilter(parse("with=@core"), { ...casual, played: [...casual.played] })).toMatchObject({ with: [], sort: "name" });
    expect(allowedFilter(parse("with=@core&shame=1"), { ...member, people: ["u-sam"], played: [...member.played] })).toMatchObject({ with: [], sort: "bet" });
  });
});

describe("freeName", () => {
  it("adds a number when the name's taken, within the length", () => {
    expect(freeName("4 players", [])).toBe("4 players");
    expect(freeName("4 players", ["4 players", "4 players (2)"])).toBe("4 players (3)");
    expect(freeName("x".repeat(40), ["x".repeat(40)])).toBe(`${"x".repeat(36)} (2)`);
  });
});

describe("filterGames", () => {
  it("keeps the same games as applyFilter, unsorted", () => {
    const shelf = [game(2, "Brass", { weight: 3.9 }), game(1, "Azul", { weight: 1.8 })];
    expect(names(filterGames(shelf, parse("weight=-2&sort=weight"), ctx))).toEqual(["Azul"]);
    expect(names(filterGames(shelf, EMPTY_FILTER, ctx))).toEqual(["Brass", "Azul"]);
  });

  it("counts everyone's say when the group picked has nobody in it", () => {
    const shelf = [game(1, "Azul", { sentiments: [{ userId: "u-jordan", sentiment: "nope" }] })];
    expect(filterGames(shelf, parse("with=@empty&nonope=1"), { ...ctx, groups: { ...ctx.groups, "@empty": [] } })).toEqual([]);
  });
});
