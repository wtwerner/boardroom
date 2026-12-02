import type { Outcome } from "@/db/enums";

/**
 * Who wins, from the plays with a result (for a group that tracks it, TRACK_WINS). Pure.
 *
 * Only a contest says anything about who's better at a game: a play someone won and someone
 * else didn't. A co-op game (everyone won, or everyone lost) is the table's record instead, and
 * "No winner" (a teach game, one left unfinished) counts for nothing.
 *
 * Wins are set against a fair share: what someone would win if everyone at the table had the
 * same chance. One winner of four is a quarter of a win each; two winners of four (a tie, a
 * team) are half each. So winning 3 of 10 four-player games is more than a fair share (2.5),
 * though it's less than half.
 */

export type ResultPlay = {
  /** The game's id, or its name as logged when it isn't matched to one */
  game: string;
  date: string;
  /** Player ids */
  players: number[];
  outcome: Outcome | null;
  /** Player ids, with outcome "won" */
  winners: number[];
};

/** Someone won and someone else at the table didn't */
export const isContest = (p: ResultPlay) => p.outcome === "won" && p.winners.length > 0 && p.winners.length < p.players.length;

/** Everyone at the table won together, or lost together */
export const isTogether = (p: ResultPlay) => p.outcome === "lost" || (p.outcome === "won" && p.players.length > 0 && p.winners.length === p.players.length);

/** Stats lists someone's wins once they've played this many contests */
export const MIN_CONTESTS = 5;

/** A game is one someone wins most once they've played it this many times with a winner */
export const BEST_GAME_MIN = 3;

export type WinRecord = { id: number; contests: number; wins: number; fair: number };

/** Each person's wins in contests, against a fair share of them */
export function winRecords(plays: ResultPlay[]): Map<number, WinRecord> {
  const out = new Map<number, WinRecord>();
  for (const p of plays) {
    if (!isContest(p)) continue;
    const share = p.winners.length / p.players.length;
    for (const id of p.players) {
      const r = out.get(id) ?? { id, contests: 0, wins: 0, fair: 0 };
      r.contests++;
      r.fair += share;
      if (p.winners.includes(id)) r.wins++;
      out.set(id, r);
    }
  }
  return out;
}

/** How the table did at co-op games: won together, out of all played together */
export function togetherRecord(plays: ResultPlay[]): { won: number; played: number } {
  const together = plays.filter(isTogether);
  return { won: together.filter((p) => p.outcome === "won").length, played: together.length };
}

/**
 * The games someone wins most, beyond a fair share: at least `min` contests at each, best first.
 * A game they win less than a fair share of isn't one of theirs, and nor is one they've won once.
 */
export function bestGames(plays: ResultPlay[], id: number, min = BEST_GAME_MIN): (WinRecord & { game: string })[] {
  const by = new Map<string, ResultPlay[]>();
  for (const p of plays) if (p.players.includes(id) && isContest(p)) by.set(p.game, [...(by.get(p.game) ?? []), p]);
  return [...by.entries()]
    .map(([game, ps]) => ({ game, ...winRecords(ps).get(id)! }))
    .filter((r) => r.contests >= min && r.wins >= 2 && r.wins > r.fair)
    .sort((a, b) => b.wins - b.fair - (a.wins - a.fair) || b.wins - a.wins);
}

/**
 * The most contests someone won in a row, counting only the ones they played, oldest first. The
 * latest such run wins a tie. Null until someone's won two in a row.
 */
export function winStreak(plays: ResultPlay[]): { id: number; wins: number; from: string; to: string } | null {
  const sorted = plays.filter(isContest).sort((a, b) => a.date.localeCompare(b.date));
  const runs = new Map<number, { wins: number; from: string; to: string }>();
  let best: { id: number; wins: number; from: string; to: string } | null = null;
  for (const p of sorted) {
    for (const id of p.players) {
      if (!p.winners.includes(id)) {
        runs.delete(id);
        continue;
      }
      const run = runs.get(id);
      const next = run ? { wins: run.wins + 1, from: run.from, to: p.date } : { wins: 1, from: p.date, to: p.date };
      runs.set(id, next);
      if (next.wins >= 2 && (!best || next.wins >= best.wins)) best = { id, ...next };
    }
  }
  return best;
}

/**
 * Someone's wins against even odds, in words: "about 3 more than even odds", "about 1 fewer than
 * even odds", or "about what even odds would give" within half a win of it
 */
export function againstEvenOdds(wins: number, fair: number) {
  const diff = wins - fair;
  if (Math.abs(diff) < 0.5) return "about what even odds would give";
  return `about ${Math.round(Math.abs(diff))} ${diff > 0 ? "more" : "fewer"} than even odds`;
}
