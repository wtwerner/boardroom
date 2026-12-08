import { describe, expect, it } from "vitest";
import { fillTitle, handTitle, retitle, titleGame, ownName } from "./night-title";

const core = "{date} Game Night — {game}";
const casual = "{date} Casual Night";

describe("fillTitle", () => {
  it("puts in the date as month and day, and TBD before a game is locked in", () => {
    expect(fillTitle(core, "2026-10-29")).toBe("10/29/26 Game Night — TBD");
    expect(fillTitle(core, "2026-11-05", "Brass: Birmingham")).toBe("11/5/26 Game Night — Brass: Birmingham");
    expect(fillTitle(casual, "2026-10-29", "Brass: Birmingham")).toBe("10/29/26 Casual Night");
  });

  it("keeps to 100 characters", () => {
    expect(fillTitle(core, "2026-10-29", "x".repeat(120))).toHaveLength(100);
  });
});

describe("titleGame", () => {
  it("reads the game out of a title the template made", () => {
    expect(titleGame("10/29 Game Night — TBD", core, "2026-10-29")).toBe("TBD");
    expect(titleGame("10/29 Game Night — Root", core, "2026-10-29")).toBe("Root");
  });

  it("is null for a title named by hand, or made for another date", () => {
    expect(titleGame("Thursday heavy", core, "2026-10-29")).toBeNull();
    expect(titleGame("10/30 Game Night — Root", core, "2026-10-29")).toBeNull();
    expect(titleGame("10/29 Game Night — ", core, "2026-10-29")).toBeNull();
  });

  it("matches a template without a game only exactly", () => {
    expect(titleGame("10/29 Casual Night", casual, "2026-10-29")).toBe("");
    expect(titleGame("10/29 Casual Night at Sam's", casual, "2026-10-29")).toBeNull();
  });
});

describe("titles made before the year was added", () => {
  it("still follow their game", () => {
    expect(titleGame("10/29 Game Night — Root", core, "2026-10-29")).toBe("Root");
    expect(retitle("10/29 Game Night — TBD", core, "2026-10-29", "Root")).toBe("10/29/26 Game Night — Root");
    expect(handTitle("11/4 Casual Night", casual, "2026-11-04")).toBeNull();
  });
});

describe("retitle", () => {
  it("swaps in the locked-in game, typed in by hand or not", () => {
    expect(retitle("10/29 Game Night — TBD", core, "2026-10-29", "Root")).toBe("10/29/26 Game Night — Root");
    expect(retitle("10/29 Game Night — Brass", core, "2026-10-29", "Root")).toBe("10/29/26 Game Night — Root");
  });

  it("goes back to TBD when the game is unlocked", () => {
    expect(retitle("10/29 Game Night — Root", core, "2026-10-29", null)).toBe("10/29/26 Game Night — TBD");
  });

  it("leaves a title named by hand alone", () => {
    expect(retitle("Thursday heavy", core, "2026-10-29", "Root")).toBe("Thursday heavy");
  });
});

describe("handTitle", () => {
  it("keeps a title named by hand, whatever the date", () => {
    expect(handTitle("Brass all-nighter", core, "2026-11-28")).toBe("Brass all-nighter");
  });

  it("drops one the template made, game and all, so the next date gets its own", () => {
    expect(handTitle("11/28 Game Night — TBD", core, "2026-11-28")).toBeNull();
    expect(handTitle("11/28 Game Night — Root", core, "2026-11-28")).toBeNull();
    expect(handTitle("11/4 Casual Night", casual, "2026-11-04")).toBeNull();
  });
});

describe("ownName", () => {
  const template = "{date} Game Night — {game}";
  it("is null for a title the template made, with or without its game", () => {
    expect(ownName("10/29/26 Game Night — TBD", template, "2026-10-29", "Game night")).toBeNull();
    expect(ownName("10/29/26 Game Night — Brass", template, "2026-10-29", "Game night")).toBeNull();
  });
  it("is null for a title that's only the date and the kind of night", () => {
    expect(ownName("9/28/25 Game Night", template, "2025-09-28", "Game night")).toBeNull();
    expect(ownName("Casual night", template, null, "Casual night")).toBeNull();
  });
  it("keeps a name given by hand, leaving off the date it starts with", () => {
    expect(ownName("Brass all-nighter", template, null, "Game night")).toBe("Brass all-nighter");
    expect(ownName("10/29/26 Halloween special", template, "2026-10-29", "Game night")).toBe("Halloween special");
    expect(ownName("10/29 — Halloween special", template, "2026-10-29", "Game night")).toBe("Halloween special");
  });
  it("keeps a date that isn't the night's own", () => {
    expect(ownName("11/2 rematch", template, "2026-10-29", "Game night")).toBe("11/2 rematch");
  });
});
