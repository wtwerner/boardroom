/**
 * How a group takes a game, from how each of them would: the average of their numbers, less a
 * penalty for anyone very unlikely to enjoy it. Pure and client-safe, so the Shelf can score
 * whoever's picked as playing in the browser, the same way an event's recommendations do.
 */

/** A person this unlikely to enjoy a game (and the model fairly sure of it) pulls the group's pick down: an average without misery */
export const MISERY_CHANCE = 0.25;
/** How hard: the group's score loses this much per point of chance someone falls below MISERY_CHANCE, shared over the group */
const MISERY_WEIGHT = 2;
/** Below this much narrowing by the evidence, a low guess is mostly doubt, not misery */
const MISERY_KNOWN = 0.15;

/** One person's take, enough to count it toward a group's */
export type PersonChance = {
  /** 0–1: the chance they'd put it above their average game */
  chance: number;
  /** The number shown for them (shownChance): the chance itself, or of a 😍 */
  shown: number;
  /** 0–1: how much the evidence narrows the guess (1 for something they said) */
  known: number;
};

/** The group's take on a game: how likely each is to enjoy it, averaged, and who probably won't */
export type GroupChance = {
  /** The average of everyone's chances: the share of the group you'd expect to enjoy it */
  chance: number;
  /** The average of the number each person shows (shownChance): what the group's number says */
  shown: number;
  of: number;
  /** What lists are sorted by: the shown average, less a penalty for anyone unlikely to enjoy it */
  score: number;
  /** Who's unlikely to enjoy it (under MISERY_CHANCE), least likely first */
  unlikely: string[];
};

export function groupScore(fits: [string, PersonChance][]): GroupChance {
  if (!fits.length) return { chance: 0.5, shown: 0.5, of: 0, score: 0.5, unlikely: [] };
  const chance = fits.reduce((a, [, f]) => a + f.chance, 0) / fits.length;
  const shown = fits.reduce((a, [, f]) => a + f.shown, 0) / fits.length;
  // Only a guess the evidence backs counts as misery: a rough guess near the bottom is mostly doubt
  const miserable = fits.filter(([, f]) => f.chance < MISERY_CHANCE && f.known >= MISERY_KNOWN).sort((a, b) => a[1].chance - b[1].chance);
  const penalty = (MISERY_WEIGHT * miserable.reduce((a, [, f]) => a + (MISERY_CHANCE - f.chance), 0)) / fits.length;
  return { chance, shown, of: fits.length, score: shown - penalty, unlikely: miserable.map(([id]) => id) };
}
