/**
 * What the Events page's calendar marks on each day: events, the dates a date poll offers, and the
 * dates repeating events will fall on (only the next of those exists, so the rest are projected).
 * Pure; dates are "YYYY-MM-DD" in the group's time zone.
 */

import type { Night, Repeat } from "@/db/enums";
import { clockLabel } from "./clock";
import { nextDate } from "./repeat";

export type CalendarMark = {
  date: string;
  /** An event; a date on offer while one's picking its date; a date a repeating event will fall on */
  kind: "event" | "offer" | "repeat";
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
  repeat: Repeat | null;
  /** The event made as its next one, once it's been made */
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
  for (const n of nights) {
    const href = `/events/${n.id}`;
    marks.push({ at: n.time, mark: { date: n.date, kind: "event", night: n.night, title: n.title, time: n.fromPlays ? null : clockLabel(n.time), href, cancelled: n.cancelled } });
    // The latest of a series draws the ones after it, which link to it
    if (!n.repeat || n.nextId !== null) continue;
    const until = addDays(today, REPEAT_DAYS);
    let date = nextDate(n.date, n.repeat);
    for (let i = 0; i < REPEAT_MAX && date <= until; i++, date = nextDate(date, n.repeat)) {
      if (date >= today) marks.push({ at: n.time, mark: { date, kind: "repeat", night: n.night, title: n.title, time: clockLabel(n.time), href, cancelled: false } });
    }
  }
  for (const p of polls) {
    for (const d of p.dates) {
      if (d.date >= today) marks.push({ at: d.time, mark: { date: d.date, kind: "offer", night: p.night, title: p.title, time: clockLabel(d.time), href: `/events/${p.nightId}`, cancelled: false } });
    }
  }
  return marks.sort((a, b) => a.mark.date.localeCompare(b.mark.date) || a.at.localeCompare(b.at)).map((x) => x.mark);
}
