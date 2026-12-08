/**
 * What the Events page's calendar marks on each day: events, the dates a date poll offers, and the
 * dates repeating events will fall on (only the next of those exists, so the rest are projected).
 * Pure; dates are "YYYY-MM-DD" in the group's time zone.
 */

import { fillTitle } from "./night-title";
import type { Night } from "@/db/enums";
import { clockLabel } from "./clock";
import { type RepeatChanges, type RepeatRule, slotsAfter } from "./repeat";

export type CalendarMark = {
  date: string;
  /** An event; a date on offer while one's picking its date; a date a repeating event will fall on */
  kind: "event" | "offer" | "repeat";
  /** A repeat ahead that was skipped, or moved here from its usual date */
  change?: "skipped" | "moved";
  night: Night;
  title: string;
  /** "7pm", or null when it isn't known (an event made from logged plays) */
  time: string | null;
  href: string;
  cancelled: boolean;
};

export type MarkNight = {
  id: number;
  night: Night;
  title: string;
  /** Its date and time of day ("19:00") in the group's time zone */
  date: string;
  time: string;
  /** Made from logged plays, so its time is a guess */
  fromPlays: boolean;
  cancelled: boolean;
  rule: RepeatRule | null;
  /** Its place in its series, when it was moved from there */
  slot: string | null;
  repeatIndex: number;
  repeatChanges: RepeatChanges;
  /** The template its name came from, so its repeats are named for their own day; null for a name typed in */
  template?: string | null;
  /** The event made as its next one, once it's been made (-1: its series ended) */
  nextId: number | null;
};

export type MarkPoll = { nightId: number; night: Night; title: string; dates: { date: string; time: string }[] };

/** How far ahead repeating events are drawn, and at most how many of each */
const REPEAT_DAYS = 120;
const REPEAT_MAX = 8;

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export function calendarMarks({ nights, polls, today }: { nights: MarkNight[]; polls: MarkPoll[]; today: string }): CalendarMark[] {
  // Each with its time of day, to sort by
  const marks: { at: string; mark: CalendarMark }[] = [];
  // A repeat that falls on a day the same kind of night already has an event carries on as that one (makeNextEvents)
  const made = new Set(nights.filter((n) => !n.cancelled).map((n) => `${n.night} ${n.date}`));
  for (const n of nights) {
    const href = `/events/${n.id}`;
    marks.push({ at: n.time, mark: { date: n.date, kind: "event", night: n.night, title: n.title, time: n.fromPlays ? null : clockLabel(n.time), href, cancelled: n.cancelled } });
    // The latest of a series draws the ones after it, which link to it, skips and moves as they are
    if (!n.rule || n.nextId !== null) continue;
    for (const x of slotsAfter(n.rule, { slot: n.slot ?? n.date, index: n.repeatIndex, time: n.time }, n.repeatChanges, { max: REPEAT_MAX, until: addDays(today, REPEAT_DAYS) })) {
      if (x.date >= today && !made.has(`${n.night} ${x.date}`))
        marks.push({ at: x.time, mark: { date: x.date, kind: "repeat", night: n.night, title: n.template ? fillTitle(n.template, x.date) : n.title, time: clockLabel(x.time), href, cancelled: x.skipped, ...(x.skipped ? { change: "skipped" as const } : x.moved ? { change: "moved" as const } : {}) } });
    }
  }
  for (const p of polls) {
    for (const d of p.dates) {
      if (d.date >= today) marks.push({ at: d.time, mark: { date: d.date, kind: "offer", night: p.night, title: p.title, time: clockLabel(d.time), href: `/events/${p.nightId}`, cancelled: false } });
    }
  }
  return marks.sort((a, b) => a.mark.date.localeCompare(b.mark.date) || a.at.localeCompare(b.at)).map((x) => x.mark);
}
