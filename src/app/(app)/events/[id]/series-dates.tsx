"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ChevronDown, Repeat } from "lucide-react";
import clsx from "clsx";
import Link from "next/link";
import { type RepeatChanges, type RepeatRule, ruleLabel, slotsAfter } from "@/lib/repeat";
import { changeSeriesDate } from "@/app/actions";
import { DateInput } from "@/components/date-input";
import { buttonClass } from "@/components/ui";

const SHOWN = 4;

const day = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const clock = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return new Date(Date.UTC(2000, 0, 1, h, m)).toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" });
};

/**
 * How an event repeats, opening onto its next few dates, where someone who runs events can skip
 * one or move it to another day or time, ahead of it being made.
 */
export function SeriesDates({
  id,
  rule,
  slot,
  index,
  time,
  changes,
  made,
  canChange,
}: {
  id: number;
  rule: RepeatRule;
  slot: string;
  index: number;
  /** This event's time, which the next ones keep unless the series has its own */
  time: string;
  changes: RepeatChanges;
  /** Days that kind of night already has an event on, to its id: the series carries on as it */
  made: Record<string, number>;
  canChange: boolean;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ahead = slotsAfter(rule, { slot, index, time }, changes, { max: SHOWN });

  // Closes on a click outside it, or Escape
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  const send = (s: string, change: Parameters<typeof changeSeriesDate>[2]) =>
    start(async () => {
      const res = await changeSeriesDate(id, s, change);
      setError(res.ok ? null : res.error);
      if (res.ok) setMoving(null);
    });

  return (
    <details ref={ref} className="relative" onToggle={() => setMoving(null)}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md hover:text-ink [&::-webkit-details-marker]:hidden">
        <Repeat className="size-4 shrink-0" aria-hidden />
        {ruleLabel(rule, slot)}
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      </summary>
      <div className="absolute left-0 top-full z-30 mt-2 w-[min(22rem,calc(100vw-2rem))] space-y-2 rounded-xl border border-line bg-card p-3 text-sm text-ink shadow-token">
        <p className="font-medium">Next in this series</p>
        {ahead.length ? (
          <ul className="divide-y divide-line">
            {ahead.map((s) => (
              <li key={s.slot} className="py-2">
                <div className="flex items-center gap-2">
                  <span className={clsx("tabular flex-1", s.skipped && "text-slate line-through")}>
                    {day(s.date)} · {clock(s.time)}
                    {s.moved && <span className="block text-xs text-slate">Moved from {day(s.slot)}</span>}
                  </span>
                  {s.skipped && <span className="text-xs text-slate">Skipped</span>}
                  {!s.skipped && made[s.date] ? (
                    <Link href={`/events/${made[s.date]}`} className="text-xs font-medium text-accent hover:underline">
                      Already an event
                    </Link>
                  ) : canChange &&
                    (s.skipped || s.moved ? (
                      <button type="button" disabled={pending} onClick={() => send(s.slot, { undo: true })} className={buttonClass("ghost", "px-2 py-1 text-xs")}>
                        Undo
                      </button>
                    ) : (
                      <>
                        <button type="button" disabled={pending} onClick={() => setMoving(moving === s.slot ? null : s.slot)} className={buttonClass("ghost", "px-2 py-1 text-xs")}>
                          Move
                        </button>
                        <button type="button" disabled={pending} onClick={() => send(s.slot, { skip: true })} className={buttonClass("ghost", "px-2 py-1 text-xs")}>
                          Skip
                        </button>
                      </>
                    ))}
                </div>
                {moving === s.slot && (
                  <form
                    className="mt-2 flex flex-wrap items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      send(s.slot, { move: { date: String(f.get("date")), time: String(f.get("time")) } });
                    }}
                  >
                    <DateInput name="date" required defaultValue={s.date} aria-label="New date" className="rounded-md border border-line bg-table px-2 py-1 text-sm" />
                    <input name="time" type="time" required defaultValue={s.time} aria-label="New time" className="rounded-md border border-line bg-table px-2 py-1 text-sm" />
                    <button className={buttonClass("primary", "px-2.5 py-1 text-xs")} disabled={pending}>
                      Move it
                    </button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-slate">This is the last one.</p>
        )}
        {error && (
          <p role="alert" className="text-meeple-red">
            {error}
          </p>
        )}
      </div>
    </details>
  );
}
