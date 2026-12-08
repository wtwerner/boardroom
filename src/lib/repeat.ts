/**
 * Events that repeat, by a rule like a calendar app's: every N days, weeks (on chosen weekdays),
 * months (on a day of the month, or a weekday: "the second Friday") or years, until a date or for
 * a number of events, or for good. Only the next event exists at a time (night-store.ts
 * makeNextEvents), so each event keeps its place in the series (its slot), and the series keeps
 * the dates someone skipped or moved ahead of time. Pure, and safe in the browser: dates are
 * "YYYY-MM-DD" and times "19:00" in the group's time zone.
 */

import type { Repeat } from "@/db/enums";

export const REPEAT_UNITS = ["day", "week", "month", "year"] as const;
export type RepeatUnit = (typeof REPEAT_UNITS)[number];

export type RepeatRule = {
  every: number;
  unit: RepeatUnit;
  /** Weekly: the days (0 is Sunday); none for the first event's weekday */
  weekdays?: number[];
  /** Monthly: on the same day of the month ("day 15"), or the same weekday of it ("the first Friday", the default) */
  monthBy?: "day" | "weekday";
  /** The series' time of day; none for each event's own, as it was made */
  time?: string;
  /** Ends on this date (the last event can fall on it), or after this many events */
  until?: string | null;
  count?: number | null;
};

/** Dates ahead in a series that were skipped, or moved to another date and time, by their place in it */
export type RepeatChanges = { skip?: string[]; move?: Record<string, { date: string; time: string }> };

const MAX_EVERY = 99;
const MAX_COUNT = 500;
const DAY = 86_400_000;
export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ORDINALS = ["first", "second", "third", "fourth"];

const utc = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (date: string, days: number) => iso(new Date(utc(date).getTime() + days * DAY));
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
export const weekdayOf = (date: string) => utc(date).getUTCDay();

/** Which of its weekday in the month a date is: 1 to 4, or "last" for a fifth */
function weekOfMonth(date: string): number | "last" {
  const n = Math.ceil(utc(date).getUTCDate() / 7);
  return n >= 5 ? "last" : n;
}

/** The weekly days a rule falls on, Sunday first */
const daysOf = (rule: RepeatRule, date: string) => (rule.weekdays?.length ? [...new Set(rule.weekdays)].sort((a, b) => a - b) : [weekdayOf(date)]);

/** The rule a repeat made before custom ones were possible stands for */
export function legacyRule(repeat: Repeat): RepeatRule {
  return repeat === "weekly" ? { every: 1, unit: "week" } : repeat === "biweekly" ? { every: 2, unit: "week" } : { every: 1, unit: "month", monthBy: "weekday" };
}

/** How an event repeats: its rule, or the one its older kind of repeat stands for; null when it doesn't */
export const ruleOf = (row: { repeat: Repeat | null; repeatRule: RepeatRule | null }) => row.repeatRule ?? (row.repeat ? legacyRule(row.repeat) : null);

/** The old kind of repeat a rule is the same as, so a site still on older code reads it; null for one it can't */
export function legacyOf(rule: RepeatRule, date: string): Repeat | null {
  if (rule.until || rule.count) return null;
  const oneDay = !rule.weekdays?.length || (rule.weekdays.length === 1 && rule.weekdays[0] === weekdayOf(date));
  if (rule.unit === "week" && oneDay && rule.every <= 2) return rule.every === 1 ? "weekly" : "biweekly";
  if (rule.unit === "month" && rule.every === 1 && rule.monthBy !== "day") return "monthly";
  return null;
}

/** The common ones for an event on `date`, as the form offers them */
export function presetRules(date: string): { key: string; rule: RepeatRule }[] {
  const day = weekdayOf(date);
  return [
    { key: "weekly", rule: { every: 1, unit: "week", weekdays: [day] } },
    { key: "biweekly", rule: { every: 2, unit: "week", weekdays: [day] } },
    { key: "monthly", rule: { every: 1, unit: "month", monthBy: "weekday" } },
  ];
}

/** A rule someone sent, made sensible, or null when it isn't one */
export function cleanRule(input: unknown): RepeatRule | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const unit = REPEAT_UNITS.find((u) => u === r.unit);
  const every = Math.trunc(Number(r.every));
  if (!unit || !(every >= 1 && every <= MAX_EVERY)) return null;
  const rule: RepeatRule = { every, unit };
  if (unit === "week" && Array.isArray(r.weekdays)) {
    const days = [...new Set(r.weekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
    if (days.length) rule.weekdays = days;
  }
  if (unit === "month") rule.monthBy = r.monthBy === "day" ? "day" : "weekday";
  if (typeof r.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) rule.time = r.time;
  if (typeof r.until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(r.until)) rule.until = r.until;
  else if (Number.isInteger(Number(r.count)) && Number(r.count) >= 1) rule.count = Math.min(MAX_COUNT, Number(r.count));
  return rule;
}

/** The date of the event after the one on `date` */
export function nextSlot(date: string, rule: RepeatRule): string {
  const d = utc(date);
  if (rule.unit === "day") return addDays(date, rule.every);
  if (rule.unit === "week") {
    const days = daysOf(rule, date);
    const today = d.getUTCDay();
    const later = days.find((x) => x > today);
    if (later !== undefined) return addDays(date, later - today);
    // The first chosen day of the week `every` weeks on
    return addDays(date, -today + 7 * rule.every + days[0]);
  }
  if (rule.unit === "year") {
    const y = d.getUTCFullYear() + rule.every;
    return iso(new Date(Date.UTC(y, d.getUTCMonth(), Math.min(d.getUTCDate(), daysIn(y, d.getUTCMonth())))));
  }
  const at = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + rule.every, 1));
  const [y, m] = [at.getUTCFullYear(), at.getUTCMonth()];
  if (rule.monthBy === "day") return iso(new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), daysIn(y, m)))));
  // The same weekday, the same week of the month; a fifth is the month's last
  const week = weekOfMonth(date);
  const first = ((d.getUTCDay() - new Date(Date.UTC(y, m, 1)).getUTCDay() + 7) % 7) + 1;
  if (week !== "last") return iso(new Date(Date.UTC(y, m, first + (week - 1) * 7)));
  let last = first;
  while (last + 7 <= daysIn(y, m)) last += 7;
  return iso(new Date(Date.UTC(y, m, last)));
}

/** Whether a series is over before the event in place `index` (1 for its first) on `date` */
export function endsBefore(rule: RepeatRule, date: string, index: number) {
  return Boolean((rule.until && date > rule.until) || (rule.count && index > rule.count));
}

export type Slot = { slot: string; index: number; date: string; time: string; skipped: boolean; moved: boolean };

/**
 * The series' events after the one in `slot` (at place `index`): each one's place, and where it
 * falls once skips and moves are counted. Up to `max`, through `until`, and not past its end.
 */
export function slotsAfter(rule: RepeatRule, from: { slot: string; index: number; time: string }, changes: RepeatChanges, { max, until }: { max: number; until?: string }) {
  const out: Slot[] = [];
  let slot = from.slot;
  for (let index = from.index + 1; out.length < max; index++) {
    slot = nextSlot(slot, rule);
    if ((until && slot > until) || endsBefore(rule, slot, index)) break;
    const move = changes.move?.[slot];
    out.push({ slot, index, date: move?.date ?? slot, time: move?.time ?? rule.time ?? from.time, skipped: changes.skip?.includes(slot) ?? false, moved: Boolean(move) });
  }
  return out;
}

const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const shortDate = (date: string) => `${MONTHS[utc(date).getUTCMonth()].slice(0, 3)} ${utc(date).getUTCDate()}, ${utc(date).getUTCFullYear()}`;

/** How it repeats, for its page, its post and the form: "Every week on Friday", "Every month on the first Friday, 10 times" */
export function ruleLabel(rule: RepeatRule, date: string) {
  const n = rule.every;
  const unit = (one: string) => (n === 1 ? `Every ${one}` : `Every ${n} ${one}s`);
  let label: string;
  if (rule.unit === "day") label = unit("day");
  else if (rule.unit === "week") label = `${unit("week")} on ${andList(daysOf(rule, date).map((d) => WEEKDAY_NAMES[d]))}`;
  else if (rule.unit === "year") label = `${unit("year")} on ${MONTHS[utc(date).getUTCMonth()]} ${utc(date).getUTCDate()}`;
  else if (rule.monthBy === "day") label = `${unit("month")} on day ${utc(date).getUTCDate()}`;
  else {
    const week = weekOfMonth(date);
    label = `${unit("month")} on the ${week === "last" ? "last" : ORDINALS[week - 1]} ${WEEKDAY_NAMES[weekdayOf(date)]}`;
  }
  if (rule.until) return `${label}, until ${shortDate(rule.until)}`;
  if (rule.count) return `${label}, ${rule.count} times`;
  return label;
}

/** What an event's series fields hold */
export type Series = { repeatRule: RepeatRule | null; slotDate: string | null; repeatIndex: number | null; repeatChanges: RepeatChanges | null };

const NO_SERIES: Series = { repeatRule: null, slotDate: null, repeatIndex: null, repeatChanges: null };

/**
 * An event's series once it's edited. Moving only this one keeps its place in the series (and the
 * series' time, when the time moved); moving this one and the ones after, or changing how it
 * repeats, starts the series again from it, its number kept when the count is the same.
 */
export function seriesOnEdit(
  old: Series & { date: string; time: string },
  next: { rule: RepeatRule | null; date: string; time: string; scope: "one" | "after" },
): Series {
  const moved = next.date !== old.date || next.time !== old.time;
  if (!old.repeatRule) return next.rule ? { repeatRule: next.rule, slotDate: null, repeatIndex: 1, repeatChanges: null } : NO_SERIES;
  const slot = old.slotDate ?? old.date;
  if (moved && next.scope === "one") {
    const rule = next.time !== old.time && !old.repeatRule.time ? { ...old.repeatRule, time: old.time } : old.repeatRule;
    return { repeatRule: rule, slotDate: next.date === slot ? null : slot, repeatIndex: old.repeatIndex, repeatChanges: old.repeatChanges };
  }
  if (!next.rule) return NO_SERIES;
  if (!moved && ruleLabel(next.rule, next.date) === ruleLabel(old.repeatRule, slot) && next.rule.time === old.repeatRule.time)
    return { repeatRule: old.repeatRule, slotDate: old.slotDate, repeatIndex: old.repeatIndex, repeatChanges: old.repeatChanges };
  const rule = { ...next.rule };
  delete rule.time;
  const keepCount = rule.count && rule.count === old.repeatRule.count;
  return { repeatRule: rule, slotDate: null, repeatIndex: keepCount ? old.repeatIndex : 1, repeatChanges: null };
}

export type SlotChange = { skip: true } | { move: { date: string; time: string } } | { undo: true };

/** A series' changes with one event ahead skipped, moved, or put back as it was; null once there are none */
export function changeSlot(changes: RepeatChanges | null, slot: string, change: SlotChange): RepeatChanges | null {
  const skip = (changes?.skip ?? []).filter((s) => s !== slot);
  const move = Object.fromEntries(Object.entries(changes?.move ?? {}).filter(([s]) => s !== slot));
  if ("skip" in change) skip.push(slot);
  if ("move" in change) move[slot] = change.move;
  const out: RepeatChanges = {};
  if (skip.length) out.skip = skip.sort();
  if (Object.keys(move).length) out.move = move;
  return out.skip || out.move ? out : null;
}

/** The changes still ahead of the event in `slot`, once it's made; null when there are none */
export function changesAfter(changes: RepeatChanges | null, slot: string): RepeatChanges | null {
  const skip = (changes?.skip ?? []).filter((d) => d > slot);
  const move = Object.fromEntries(Object.entries(changes?.move ?? {}).filter(([d]) => d > slot));
  const out: RepeatChanges = {};
  if (skip.length) out.skip = skip;
  if (Object.keys(move).length) out.move = move;
  return out.skip || out.move ? out : null;
}
