/**
 * Splitting the people at an event who aren't at a table yet into tables, each with a game: the
 * planner (night.ts scoreNight) picks a game for the people left, the ones who'd enjoy it most sit
 * there, and then people swap tables, and tables their game, while that makes the evening better
 * overall. Guests without accounts have no say, so they fill the seats that are left. Pure, and
 * fast enough to run as someone changes how many tables they want.
 */

import { type NightInput, type Reason, scoreNight } from "./night";

export type SplitBase = Omit<NightInput, "presentUserIds" | "playerCount">;

export type SuggestedTable = {
  gameId: number;
  /** Members sitting there, by user id */
  members: string[];
  /** How many of the guests without accounts sit there */
  others: number;
  /** Why it suits them, from the planner */
  reasons: Reason[];
};

/** At most this many tables are offered, and each needs two people */
export const MAX_TABLES = 6;

/** How many tables `people` could split into, and the one to start with: about four to a table */
export function tableChoices(people: number) {
  const most = Math.min(MAX_TABLES, Math.floor(people / 2));
  if (most < 2) return { choices: [] as number[], start: null };
  const choices = Array.from({ length: most - 1 }, (_, i) => i + 2);
  return { choices, start: Math.min(most, Math.max(2, Math.round(people / 4))) };
}

/** `n` people in `k` tables as evenly as they go, the bigger tables first */
export function tableSizes(n: number, k: number) {
  return Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
}

const NONE = -1e9;

/**
 * Tables for `members` (user ids) and `others` guests, or null when there's no way to give every
 * table a game of its own from the shelf: too few games fit, say.
 */
export function splitTables(base: SplitBase, members: string[], others: number, k: number): SuggestedTable[] | null {
  const sizes = tableSizes(members.length + others, k);
  // Members spread out first, then guests fill each table to its size
  const memberSizes = tableSizes(members.length, k);
  const score = (gameId: number, who: string[], size: number) =>
    scoreNight({ ...base, games: base.games.filter((g) => g.id === gameId), presentUserIds: who, playerCount: size })[0] ?? null;
  const tableScore = (t: { gameId: number; members: string[]; size: number }) => score(t.gameId, t.members, t.size)?.score ?? NONE;

  // Each table in turn: the game that suits the people still to sit, and the ones who'd like it most
  const tables: { gameId: number; members: string[]; size: number }[] = [];
  let left = [...members];
  for (let i = 0; i < k; i++) {
    const used = new Set(tables.map((t) => t.gameId));
    const pick = scoreNight({ ...base, presentUserIds: left, playerCount: sizes[i] }).find((s) => !used.has(s.game.id));
    if (!pick) return null;
    const gameId = pick.game.id;
    // Who'd enjoy it, one by one (ownership aside: whoever owns it is among the people left)
    const keen = (u: string) => scoreNight({ ...base, ownedByPresentOnly: false, games: [pick.game], presentUserIds: [u], playerCount: sizes[i] })[0]?.score ?? NONE;
    const seated = [...left].sort((a, b) => keen(b) - keen(a)).slice(0, memberSizes[i]);
    tables.push({ gameId, members: seated, size: sizes[i] });
    left = left.filter((u) => !seated.includes(u));
  }

  // Swap people between tables, and change a table's game, while either makes it better
  for (let pass = 0; pass < 3; pass++) {
    let better = false;
    for (let a = 0; a < tables.length; a++) {
      for (let b = a + 1; b < tables.length; b++) {
        for (const x of [...tables[a].members]) {
          for (const y of [...tables[b].members]) {
            const before = tableScore(tables[a]) + tableScore(tables[b]);
            const ta = { ...tables[a], members: tables[a].members.map((u) => (u === x ? y : u)) };
            const tb = { ...tables[b], members: tables[b].members.map((u) => (u === y ? x : u)) };
            if (tableScore(ta) + tableScore(tb) > before + 0.01) {
              tables[a] = ta;
              tables[b] = tb;
              better = true;
            }
          }
        }
      }
    }
    for (const t of tables) {
      const taken = new Set(tables.filter((o) => o !== t).map((o) => o.gameId));
      const best = scoreNight({ ...base, presentUserIds: t.members, playerCount: t.size }).find((s) => !taken.has(s.game.id));
      if (best && best.game.id !== t.gameId && best.score > tableScore(t) + 0.01) {
        t.gameId = best.game.id;
        better = true;
      }
    }
    if (!better) break;
  }

  if (tables.some((t) => tableScore(t) === NONE)) return null;
  return tables.map((t, i) => ({ gameId: t.gameId, members: t.members, others: sizes[i] - t.members.length, reasons: score(t.gameId, t.members, t.size)?.reasons ?? [] }));
}
