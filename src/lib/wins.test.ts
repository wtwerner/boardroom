import { describe, expect, it } from "vitest";
import { type ResultPlay, bestGames, isContest, isTogether, togetherRecord, winRecords, winStreak, againstEvenOdds } from "./wins";

// Sam 1, Alex 2, Jordan 3, Casey 4
const play = (game: string, date: string, players: number[], winners: number[], outcome: ResultPlay["outcome"] = "won"): ResultPlay => ({ game, date, players, winners, outcome });

describe("what a play says", () => {
  it("is a contest when someone won and someone didn't", () => {
    expect(isContest(play("azul", "2026-01-01", [1, 2], [1]))).toBe(true);
    expect(isContest(play("azul", "2026-01-01", [1, 2], [1, 2]))).toBe(false);
    expect(isContest(play("azul", "2026-01-01", [1, 2], [], "none"))).toBe(false);
    expect(isContest(play("azul", "2026-01-01", [1], [1]))).toBe(false);
  });

  it("is played together when everyone won or everyone lost", () => {
    expect(isTogether(play("crew", "2026-01-01", [1, 2], [1, 2]))).toBe(true);
    expect(isTogether(play("crew", "2026-01-01", [1, 2], [], "lost"))).toBe(true);
    expect(isTogether(play("crew", "2026-01-01", [1, 2], [], "none"))).toBe(false);
    expect(isTogether(play("crew", "2026-01-01", [1, 2], [], null))).toBe(false);
  });
});

describe("winRecords", () => {
  it("sets each person's wins against a fair share of them", () => {
    const r = winRecords([
      play("azul", "2026-01-01", [1, 2, 3, 4], [1]),
      play("azul", "2026-01-08", [1, 2, 3, 4], [1, 2]),
      play("root", "2026-01-15", [1, 2], [2]),
      // Not contests: co-op, no winner, nothing said
      play("crew", "2026-01-15", [1, 2], [1, 2]),
      play("skull", "2026-01-15", [1, 2], [], "none"),
      play("skull", "2026-01-15", [1, 2], [], null),
    ]);
    expect(r.get(1)).toEqual({ id: 1, contests: 3, wins: 2, fair: 0.25 + 0.5 + 0.5 });
    expect(r.get(2)).toEqual({ id: 2, contests: 3, wins: 2, fair: 1.25 });
    expect(r.get(3)).toEqual({ id: 3, contests: 2, wins: 0, fair: 0.75 });
    // Every win is someone's fair share
    const all = [...r.values()];
    expect(all.reduce((s, x) => s + x.wins, 0)).toBeCloseTo(all.reduce((s, x) => s + x.fair, 0));
  });
});

describe("togetherRecord", () => {
  it("counts co-op wins out of co-op games", () => {
    expect(togetherRecord([play("crew", "a", [1, 2], [1, 2]), play("crew", "b", [1, 2], [], "lost"), play("azul", "c", [1, 2], [1])])).toEqual({ won: 1, played: 2 });
  });
});

describe("bestGames", () => {
  const plays = [
    ...["01", "02", "03"].map((d) => play("azul", `2026-01-${d}`, [1, 2], [1])),
    ...["04", "05", "06"].map((d) => play("root", `2026-01-${d}`, [1, 2], [2])),
    play("cascadia", "2026-01-07", [1, 2], [1]),
  ];

  it("lists the games someone wins more than a fair share of, with enough plays", () => {
    expect(bestGames(plays, 1).map((g) => [g.game, g.wins, g.contests])).toEqual([["azul", 3, 3]]);
    expect(bestGames(plays, 2).map((g) => g.game)).toEqual(["root"]);
    // Won once isn't a game of theirs, however few they've played
    expect(bestGames(plays, 1, 1).map((g) => g.game)).toEqual(["azul"]);
  });
});

describe("winStreak", () => {
  it("finds the most wins in a row, counting only games they played", () => {
    const s = winStreak([
      play("azul", "2026-01-01", [1, 2], [1]),
      play("root", "2026-01-02", [2, 3], [3]),
      play("azul", "2026-01-03", [1, 2], [1]),
      play("azul", "2026-01-04", [1, 3], [1]),
      play("azul", "2026-01-05", [1, 2], [2]),
    ]);
    expect(s).toEqual({ id: 1, wins: 3, from: "2026-01-01", to: "2026-01-04" });
  });

  it("is nothing until someone wins two in a row", () => {
    expect(winStreak([play("azul", "2026-01-01", [1, 2], [1]), play("azul", "2026-01-02", [1, 2], [2])])).toBeNull();
  });
});

describe("againstEvenOdds", () => {
  it("says how someone's wins compare with even odds", () => {
    expect(againstEvenOdds(12, 8.6)).toBe("about 3 more than even odds");
    expect(againstEvenOdds(2, 3.4)).toBe("about 1 fewer than even odds");
    expect(againstEvenOdds(3, 2.7)).toBe("about what even odds would give");
  });
});
