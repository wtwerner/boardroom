import { describe, expect, it } from "vitest";
import { type AskCandidate, pickToAsk, playedChance } from "./quick-rate";

const c = (over: Partial<AskCandidate> & { gameId: number }): AskCandidate => ({ crowdShare: 0, bggRank: null, inTheirCollection: false, onTheShelf: false, known: 0, ...over });

describe("pickToAsk", () => {
  it("asks first about games they've likely played and the model is unsure of", () => {
    const picked = pickToAsk([
      c({ gameId: 1, crowdShare: 0.6, known: 0.8 }), // common, but already well known
      c({ gameId: 2, crowdShare: 0.6, known: 0.1 }), // common and unsure: the best question
      c({ gameId: 3, crowdShare: 0.01, known: 0 }), // nobody's played it
      c({ gameId: 4, inTheirCollection: true, known: 0.2 }), // they own it on BGG but never rated it
    ]);
    expect(picked.map((x) => x.gameId)).toEqual([2, 4, 1, 3]);
  });

  it("counts a game the group owns as likely played, and BGG's top games as somewhat likely", () => {
    expect(playedChance(c({ gameId: 1, onTheShelf: true }))).toBeGreaterThan(playedChance(c({ gameId: 2, bggRank: 50 })));
    expect(playedChance(c({ gameId: 2, bggRank: 50 }))).toBeGreaterThan(playedChance(c({ gameId: 3, bggRank: 3000 })));
  });
});
