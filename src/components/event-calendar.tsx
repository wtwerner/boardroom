"use client";

import Link from "next/link";
import { useState } from "react";
import clsx from "clsx";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import type { Night } from "@/db/enums";
import type { CalendarMark } from "@/lib/calendar-marks";

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** How many months back and ahead of this one it goes */
const BACK = 2;
const AHEAD = 6;

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const dayLabel = (date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...opts });

const KIND_LABEL: Record<CalendarMark["kind"], string | null> = { event: null, offer: "Date on offer", repeat: "Repeats" };

/** Each kind of night's dot, written out whole so Tailwind sees the classes */
const DOT: Record<Night, Record<CalendarMark["kind"], string>> = {
  core: { event: "bg-night-core", offer: "border border-dashed border-night-core", repeat: "bg-night-core/50" },
  casual: { event: "bg-night-casual", offer: "border border-dashed border-night-casual", repeat: "bg-night-casual/50" },
};

/** A day's mark: filled for an event, a dashed ring for a date on offer, faded for a repeat still to be made */
function Dot({ mark }: { mark: Pick<CalendarMark, "kind" | "night" | "cancelled"> }) {
  return <span aria-hidden className={clsx("block size-2 shrink-0 rounded-full", mark.cancelled ? "border border-slate/60" : DOT[mark.night][mark.kind])} />;
}

/**
 * The Events page's month calendar: a dot on each day for its events, the dates a date poll
 * offers and the dates repeating events will fall on. Picking a day lists what's on it, each
 * linking to its event. On phones it starts as the week, and opens to the month.
 */
export function EventCalendar({ today, marks, nightNames }: { today: string; marks: CalendarMark[]; /** The kinds of night shown, named, when there's more than one */ nightNames: Partial<Record<Night, string>> | null }) {
  const [ty, tm] = parts(today);
  const [selected, setSelected] = useState(today);
  const [month, setMonth] = useState<[number, number]>([ty, tm]);
  const [open, setOpen] = useState(false);
  const [y, m] = month;
  const offset = (y - ty) * 12 + (m - tm);
  const shift = (by: number) => {
    const at = new Date(Date.UTC(y, m - 1 + by, 1));
    setMonth([at.getUTCFullYear(), at.getUTCMonth() + 1]);
    // The week shown on a phone follows: the 1st of a month that isn't this one
    const first = iso(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
    setSelected(first.slice(0, 7) === today.slice(0, 7) ? today : first);
  };

  const byDay = new Map<string, CalendarMark[]>();
  for (const mark of marks) byDay.set(mark.date, [...(byDay.get(mark.date) ?? []), mark]);

  // Whole weeks, Sunday first, from the one the 1st is in to the one the last day is in
  const firstDay = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((firstDay + days) / 7) * 7 }, (_, i) => iso(y, m, i - firstDay + 1));
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const shownWeek = Math.max(0, weeks.findIndex((w) => w.includes(selected)));

  const onDay = byDay.get(selected) ?? [];
  const next = onDay.length ? null : marks.find((x) => x.date > selected && x.kind !== "repeat");
  const kinds = new Set(marks.map((x) => x.kind));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-wide text-lg" aria-live="polite">
          {MONTHS[m - 1]} {y !== ty && y}
        </h2>
        <span className="flex items-center gap-1">
          <button type="button" aria-label="Previous month" disabled={offset <= -BACK} onClick={() => shift(-1)} className="grid size-8 place-items-center rounded-lg text-slate hover:bg-felt-soft hover:text-ink disabled:opacity-30">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label="Next month" disabled={offset >= AHEAD} onClick={() => shift(1)} className="grid size-8 place-items-center rounded-lg text-slate hover:bg-felt-soft hover:text-ink disabled:opacity-30">
            <ChevronRight className="size-4" />
          </button>
        </span>
      </div>

      <div role="grid" aria-label={`${MONTHS[m - 1]} ${y}`} className="space-y-1">
        <div role="row" className="grid grid-cols-7 text-center text-xs font-medium text-slate">
          {WEEKDAYS.map((d, i) => (
            <span key={i} role="columnheader">
              {d}
            </span>
          ))}
        </div>
        {weeks.map((week, w) => (
          <div key={w} role="row" className={clsx("grid grid-cols-7 gap-0.5", !open && w !== shownWeek && "max-lg:hidden")}>
            {week.map((date) => {
              const day = byDay.get(date) ?? [];
              const inMonth = date.slice(0, 7) === `${y}-${String(m).padStart(2, "0")}`;
              const label = [dayLabel(date, { weekday: "long", month: "long", day: "numeric" }), ...day.map((x) => `${x.title}${x.time ? ` at ${x.time}` : ""}${KIND_LABEL[x.kind] ? `, ${KIND_LABEL[x.kind]!.toLowerCase()}` : ""}`)].join(": ");
              return (
                <button
                  key={date}
                  type="button"
                  role="gridcell"
                  aria-selected={date === selected}
                  aria-label={label}
                  onClick={() => setSelected(date)}
                  className={clsx(
                    "flex h-11 flex-col items-center justify-start gap-1 rounded-lg pt-1.5 text-sm tabular",
                    date === selected ? "bg-felt-soft font-semibold ring-1 ring-ink/50" : "hover:bg-felt-soft",
                    !inMonth && date !== selected && "text-slate/50",
                    date < today && date !== selected && inMonth && "text-slate",
                  )}
                >
                  <span className={clsx("grid size-6 place-items-center rounded-full leading-none", date === today && date !== selected && "font-bold ring-1 ring-ink/40")}>{Number(date.slice(8))}</span>
                  <span className="flex h-2 items-center gap-0.5">
                    {day.slice(0, 3).map((x, i) => (
                      <Dot key={i} mark={x} />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-center gap-1 text-sm font-medium text-slate hover:text-ink lg:hidden">
        {open ? (
          <>
            <ChevronUp className="size-4" /> Show the week
          </>
        ) : (
          <>
            <ChevronDown className="size-4" /> Show the month
          </>
        )}
      </button>

      <div className="border-t border-line pt-3" aria-live="polite">
        <h3 className="mb-1.5 text-sm font-semibold">{selected === today ? `Today, ${dayLabel(selected, { month: "short", day: "numeric" })}` : dayLabel(selected)}</h3>
        {onDay.length ? (
          <ul className="space-y-1">
            {onDay.map((x, i) => (
              <li key={i}>
                <Link href={x.href} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-felt-soft">
                  <Dot mark={x} />
                  <span className={clsx("min-w-0 flex-1 truncate", x.cancelled && "line-through")}>
                    {x.time && <span className="tabular text-slate">{x.time} · </span>}
                    {x.title}
                  </span>
                  {(x.cancelled || KIND_LABEL[x.kind]) && (
                    <span className="shrink-0 text-xs text-slate">{x.change === "skipped" ? "Skipped" : x.change === "moved" ? "Moved here" : x.cancelled ? "Canceled" : KIND_LABEL[x.kind]}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate">
            Nothing on.
            {next && (
              <>
                {" "}
                Next:{" "}
                <Link href={next.href} className="font-medium text-accent underline-offset-4 hover:underline">
                  {next.title}, {dayLabel(next.date)}
                </Link>
              </>
            )}
          </p>
        )}
      </div>

      {(kinds.size > 1 || nightNames) && (
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate" aria-label="Key">
          {nightNames &&
            (Object.entries(nightNames) as [Night, string][]).map(([night, name]) => (
              <li key={night} className="flex items-center gap-1.5">
                <Dot mark={{ kind: "event", night, cancelled: false }} /> {name}
              </li>
            ))}
          {kinds.has("offer") && (
            <li className="flex items-center gap-1.5">
              <Dot mark={{ kind: "offer", night: "core", cancelled: false }} /> Date on offer
            </li>
          )}
          {kinds.has("repeat") && (
            <li className="flex items-center gap-1.5">
              <Dot mark={{ kind: "repeat", night: "core", cancelled: false }} /> Repeats
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
