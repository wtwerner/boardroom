/**
 * Which games to ask someone to rate, so each answer teaches the taste model the most. Pure and tested.
 *
 * An answer is worth most for a game the model is unsure about (uncertainty sampling, the usual
 * way to pick what to ask), but only if they've played it: asking about games nobody's heard of
 * wastes their time. How likely they've played it comes from how common it is among BGG raters
 * like the group (the share of the sampled raters who've rated it), whether the group owns or has
 * played it, and whether it's in their own BGG collection.
 */

export type AskCandidate = {
  gameId: number;
  /** Share of the sampled BGG raters who've rated it, 0–1 */
  crowdShare: number;
  /** BGG's overall rank, for games the sample hasn't reached */
  bggRank: number | null;
  /** In their own BGG collection (owned, owned before, wishlisted) without a rating there */
  inTheirCollection: boolean;
  /** Someone in the group owns it or the group has played it */
  onTheShelf: boolean;
  /** 0–1 from taste-model's `known`: how much the evidence already settles their guess */
  known: number;
};

/** The chance they've played it, roughly: never 0 or 1, it's only for ordering */
export function playedChance(c: AskCandidate): number {
  let p = Math.min(0.85, c.crowdShare * 1.6);
  if (c.bggRank) p = Math.max(p, c.bggRank <= 100 ? 0.45 : c.bggRank <= 500 ? 0.25 : 0.08);
  if (c.onTheShelf) p = Math.max(p, 0.5);
  if (c.inTheirCollection) p = Math.max(p, 0.9);
  return Math.max(0.02, p);
}

/** How much an answer about it would teach the model: likely played, and not yet settled */
export const askValue = (c: AskCandidate) => playedChance(c) * (1 - c.known) * (c.onTheShelf ? 1.3 : 1);

/** The best `n` to ask about, most useful first */
export function pickToAsk(candidates: AskCandidate[], n = 20): AskCandidate[] {
  return [...candidates].sort((a, b) => askValue(b) - askValue(a) || a.gameId - b.gameId).slice(0, n);
}
