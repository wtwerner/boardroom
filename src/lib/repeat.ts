/**
 * Events that repeat: every week, every two weeks, or once a month on the same weekday ("the
 * second Friday"). Only the next one exists at a time: once an event is over, the next is made
 * (night-store.ts makeNextEvents), so a change to one carries on to the rest. Pure, and safe in the
 * browser: dates are "YYYY-MM-DD" in the group's time zone.
 */

import type { Repeat } from "@/db/enums";

const DAY = 86_400_000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ORDINALS = ["first", "second", "third", "fourth"];

const utc = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

/** Which of its weekday in the month a date is: 1 to 4, or "last" for a fifth */
function weekOfMonth(date: string): number | "last" {
  const d = utc(date);
  const n = Math.ceil(d.getUTCDate() / 7);
  return n >= 5 ? "last" : n;
}

/** The date of the event after this one */
export function nextDate(date: string, repeat: Repeat): string {
  const d = utc(date);
  if (repeat === "weekly") return iso(new Date(d.getTime() + 7 * DAY));
  if (repeat === "biweekly") return iso(new Date(d.getTime() + 14 * DAY));
  // Monthly: the same weekday, the same week of next month
  const weekday = d.getUTCDay();
  const week = weekOfMonth(date);
  const y = d.getUTCMonth() === 11 ? d.getUTCFullYear() + 1 : d.getUTCFullYear();
  const m = (d.getUTCMonth() + 1) % 12;
  const first = (weekday - new Date(Date.UTC(y, m, 1)).getUTCDay() + 7) % 7 + 1;
  if (week !== "last") return iso(new Date(Date.UTC(y, m, first + (week - 1) * 7)));
  let last = first;
  while (last + 7 <= daysIn(y, m)) last += 7;
  return iso(new Date(Date.UTC(y, m, last)));
}

/** How it repeats, for its page and the form: "Every week", "Every month, on the second Friday" */
export function repeatLabel(repeat: Repeat, date: string) {
  if (repeat === "weekly") return "Every week";
  if (repeat === "biweekly") return "Every 2 weeks";
  const week = weekOfMonth(date);
  return `Every month, on the ${week === "last" ? "last" : ORDINALS[week - 1]} ${WEEKDAYS[utc(date).getUTCDay()]}`;
}
