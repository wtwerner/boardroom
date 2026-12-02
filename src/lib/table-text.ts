/**
 * An event's tables in words, for where the site isn't: its post in Discord, the reminder, its
 * emails and people's calendars. Pure. Only an event with tables (Tables at events on, in Group
 * settings) has any, so none of these say anything about tables otherwise.
 */

import { clockLabel } from "./clock";

export type TableBrief = {
  /** When it starts, a time of day ("13:00") */
  time: string;
  game: string | null;
  hostName: string | null;
  seated: number;
  /** Null for no limit */
  seats: number | null;
  /** More needed before its game can start */
  needed: number;
};

/** A table as these need it, from an event's (events.ts) */
export function tableBrief(t: { time: string; game: { name: string } | null; hostName: string | null; seated: unknown[]; seats: number | null; needed: number }): TableBrief {
  return { time: t.time, game: t.game?.name ?? null, hostName: t.hostName, seated: t.seated.length, seats: t.seats, needed: t.needed };
}

/** Times only say something when the tables don't all start together */
export const showTimes = (tables: Pick<TableBrief, "time">[]) => new Set(tables.map((t) => t.time)).size > 1;

/** How full it is: "2 of 4", "3 sitting", with how many more it needs to start */
export function seatText(t: TableBrief) {
  const filled = t.seats === null ? `${t.seated} sitting` : `${t.seated} of ${t.seats}`;
  return t.needed > 0 ? `${filled}, needs ${t.needed} more` : filled;
}

/** One table on a line: "1pm · Brass: Birmingham · hosted by Alex · 2 of 4" (the time when tables differ) */
export function tableLine(t: TableBrief, withTime: boolean) {
  return [withTime && clockLabel(t.time), t.game ?? "Game to decide", t.hostName && `hosted by ${t.hostName}`, seatText(t)].filter(Boolean).join(" · ");
}

/**
 * The tables in a calendar event's notes: someone's own, when it's their calendar and they've sat
 * down, or else every table on a line of its own. Nothing without tables.
 */
export function calendarTableNotes(tables: TableBrief[], mine?: TableBrief | null) {
  if (mine) return [`Your table: ${myTableText(mine)}`];
  if (!tables.length) return [];
  const withTime = showTimes(tables);
  return ["Tables:", ...tables.map((t) => `- ${tableLine(t, withTime)}`)];
}

/** Someone's own table, for their reminder and calendar: "Brass: Birmingham at 1pm, hosted by Alex" */
export function myTableText(t: TableBrief) {
  return `${t.game ?? "The table without a game yet"} at ${clockLabel(t.time)}${t.hostName ? `, hosted by ${t.hostName}` : ""}`;
}
