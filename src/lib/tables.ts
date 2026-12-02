/**
 * Tables at an event, for a group playing more than one game at once or through the day: who's
 * sitting, who's waiting for a seat, when each starts, and which ones clash. An event with no
 * tables is one table, planned the way it always was. Pure, so the rules are tested.
 */

import { KNOWS_IT_PLAYS } from "./night";
import { zonedToUtc } from "./nights";

/** A table's game, as far as seating and timing go */
export type TableGame = { minPlayers: number | null; maxPlayers: number | null; minPlaytime: number | null; maxPlaytime: number | null };

/** Most seats a table can have, and the longest note */
export const MAX_SEATS = 30;
export const MAX_NOTE = 80;

/** A table's seats: the number it was given, else its game's most players, else no limit (null) */
export function seatCount(seats: number | null, game: Pick<TableGame, "maxPlayers"> | null) {
  return seats ?? game?.maxPlayers ?? null;
}

export type SeatingTable<S> = TimedTable & { seats: number | null; sat: S[] };

/**
 * Everyone's seats at an event's tables, first come first served across all of them: each person
 * in the order they sat down takes a seat at that table if one's free and they aren't sitting at
 * a table on at the same time; otherwise they wait. So nobody holds two seats at once, and a seat
 * that opens goes to the first in line who can take it. Only people going to the event count.
 */
export function seatAll<S extends { playerId: number; satAt: Date }>(tables: SeatingTable<S>[], going: Set<number>) {
  const out = new Map(tables.map((t) => [t.id, { seated: [] as S[], waiting: [] as S[] }]));
  const rows = tables
    .flatMap((t) => t.sat.filter((s) => going.has(s.playerId)).map((s) => ({ t, s })))
    .sort((a, b) => a.s.satAt.getTime() - b.s.satAt.getTime() || a.t.id - b.t.id);
  const at = new Map<number, SeatingTable<S>[]>();
  for (const { t, s } of rows) {
    const here = out.get(t.id)!;
    const elsewhere = at.get(s.playerId) ?? [];
    const free = t.seats === null || here.seated.length < t.seats;
    if (free && !elsewhere.some((o) => clash(o, t))) {
      here.seated.push(s);
      at.set(s.playerId, [...elsewhere, t]);
    } else here.waiting.push(s);
  }
  return out;
}

/**
 * Who at a table can teach its game, and who's playing it for the first time: their plays with
 * the group, or on BGG when that's more. The one who's played it most knows it, with
 * KNOWS_IT_PLAYS or more, so a newcomer can pick a table where someone does.
 */
export function knowhow<S extends { playerId: number; name: string; userId: string | null }>(
  seated: S[],
  groupPlays: Map<number, number>,
  bggPlays: Record<string, number>,
) {
  const plays = (s: S) => Math.max(groupPlays.get(s.playerId) ?? 0, (s.userId && bggPlays[s.userId]) || 0);
  const best = [...seated].sort((a, b) => plays(b) - plays(a))[0];
  return {
    knows: best && plays(best) >= KNOWS_IT_PLAYS ? { name: best.name, plays: plays(best) } : null,
    newTo: seated.filter((s) => plays(s) === 0).map((s) => s.name),
  };
}

/** How many more a table needs before its game can start, or 0 */
export function playersNeeded(seated: number, game: Pick<TableGame, "minPlayers"> | null) {
  return Math.max(0, (game?.minPlayers ?? 0) - seated);
}

/**
 * When a table starts: its time on the event's date in the group's time zone, or the event's
 * start. A time earlier than the event's is after midnight, the next day.
 */
export function tableStart(eventStart: Date, startTime: string | null, timeZone: string) {
  if (!startTime) return eventStart;
  const date = eventStart.toLocaleDateString("en-CA", { timeZone });
  const at = zonedToUtc(date, startTime, timeZone);
  return at.getTime() < eventStart.getTime() ? zonedToUtc(nextDay(date), startTime, timeZone) : at;
}

function nextDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** How long a table's game runs in minutes, from BGG's playing time: its longest, else its shortest, else unknown */
export function tableLength(game: Pick<TableGame, "minPlaytime" | "maxPlaytime"> | null) {
  return game?.maxPlaytime || game?.minPlaytime || null;
}

export type TimedTable = { id: number; start: Date; minutes: number | null };

/**
 * Whether two tables are on at once, so nobody can sit at both: they start together, or one
 * starts before the other's game is done. A game of unknown length only clashes with a table that
 * starts at the same time.
 */
export function clash(a: TimedTable, b: TimedTable) {
  if (a.id === b.id) return false;
  const [first, second] = a.start.getTime() <= b.start.getTime() ? [a, b] : [b, a];
  if (first.start.getTime() === second.start.getTime()) return true;
  if (first.minutes === null) return false;
  return second.start.getTime() < first.start.getTime() + first.minutes * 60_000;
}

/** The tables someone is at that sitting at `target` would take them away from */
export function clashesWith<T extends TimedTable>(target: TimedTable, mine: T[]) {
  return mine.filter((t) => clash(target, t));
}

/** Tables in the order they're on: by start, then the order they were added */
export function byStart<T extends TimedTable>(tables: T[]) {
  return [...tables].sort((a, b) => a.start.getTime() - b.start.getTime() || a.id - b.id);
}

/** The table a play goes to by default as it's logged: the one I'm at that's on now, or else the first one on */
export function currentTable<T extends TimedTable>(tables: T[], mine: Set<number>, now: Date) {
  const sorted = byStart(tables);
  const on = (t: T) => t.start.getTime() <= now.getTime() && (t.minutes === null || now.getTime() < t.start.getTime() + t.minutes * 60_000 * 1.5);
  return sorted.find((t) => mine.has(t.id) && on(t)) ?? sorted.find((t) => mine.has(t.id)) ?? sorted.find(on) ?? sorted[0] ?? null;
}
