import clsx from "clsx";
import { CASUAL_NIGHT, GROUP_NIGHTS, NIGHT_NAMES } from "@/config";
import type { MeepleColor, Night } from "@/db/enums";
import { monthLabel } from "@/lib/nights";
import { Meeple } from "./ui";

const NIGHT_FILL: Record<Night, string> = { core: "bg-night-core", casual: "bg-night-casual" };

export type ByNight = Record<Night, number>;

/**
 * The kinds of night a chart splits by: both, once the group has a casual night, for someone who
 * sees both. A casual account's charts have one series, so the core group's night is never named.
 */
const split = (nights?: readonly Night[]) => (nights ?? GROUP_NIGHTS).filter((n) => n === "core" || CASUAL_NIGHT);

/** Both series are always named, so color is never the only cue. One kind of night has one series and no legend. */
function NightLegend({ nights, totals, unit }: { nights: readonly Night[]; totals?: ByNight; unit?: string }) {
  if (nights.length < 2) return null;
  return (
    <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate">
      {nights.map((n) => (
        <li key={n} className="flex items-center gap-1.5">
          <span className={clsx("size-2.5 rounded-[3px]", NIGHT_FILL[n])} aria-hidden />
          {NIGHT_NAMES[n]}
          {totals && (
            <span className="tabular font-medium text-ink">
              {totals[n]}
              {unit && <span className="font-normal text-slate"> {unit}</span>}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Plays per month ("2025-11"), core nights stacked under casual ones; hover or focus a column for
 * both counts. Every other month is labeled, with the year on the first and wherever it changes.
 */
export function MonthColumns({ data, nights: only }: { data: ({ month: string } & ByNight)[]; nights?: readonly Night[] }) {
  const nights = split(only);
  const both = nights.length > 1;
  const max = Math.max(1, ...data.map((d) => d.core + d.casual));
  const labeled = data.filter((_, i) => i % 2 === data.length % 2).map((d) => d.month);
  const axisLabel = (month: string) => {
    const i = labeled.indexOf(month);
    if (i < 0) return "";
    return monthLabel(month, i === 0 || labeled[i - 1].slice(0, 4) !== month.slice(0, 4));
  };
  const totals = { core: sum(data.map((d) => d.core)), casual: sum(data.map((d) => d.casual)) };
  return (
    <figure>
      <NightLegend nights={nights} totals={totals} unit="plays" />
      <div className="flex h-36 items-end gap-[2px] border-b border-line" role="list">
        {data.map((d) => {
          const total = d.core + d.casual;
          return (
            <div
              key={d.month}
              role="listitem"
              tabIndex={0}
              aria-label={`${monthLabel(d.month, true)}: ${both ? byNight(d, ", ") : plays(total)}`}
              className="group relative flex h-full flex-1 flex-col justify-end outline-none"
            >
              {/* Casual on top, a 2px gap of card between the two */}
              <div className="flex flex-col gap-[2px] transition-opacity group-hover:opacity-80 group-focus-visible:opacity-80" style={{ height: `${(total / max) * 100}%` }}>
                {(["casual", "core"] as const).map((n, i, order) =>
                  d[n] ? (
                    <div
                      key={n}
                      className={clsx(NIGHT_FILL[n], order.slice(0, i).every((above) => !d[above]) && "rounded-t-[4px]")}
                      style={{ flexGrow: d[n], minHeight: 3 }}
                    />
                  ) : null,
                )}
              </div>
              <span className="pointer-events-none absolute -top-12 left-1/2 z-10 hidden -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-xs whitespace-nowrap text-card group-hover:block group-focus-visible:block">
                <span className="block font-semibold">{monthLabel(d.month, true)}</span>
                {!total ? "No plays" : both ? byNight(d) : plays(total)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[2px] text-[0.65rem] text-slate">
        {data.map((d) => (
          <span key={d.month} className="flex-1 text-center whitespace-nowrap">
            {axisLabel(d.month)}
          </span>
        ))}
      </div>
    </figure>
  );
}

/** One bar per person, core nights then casual nights, labeled directly with the total. */
export function AttendanceBars({ rows, nights: only }: { rows: ({ id: number; name: string; color: MeepleColor | null } & ByNight)[]; nights?: readonly Night[] }) {
  const nights = split(only);
  const both = nights.length > 1;
  const max = Math.max(1, ...rows.map((r) => r.core + r.casual));
  return (
    <figure>
      <NightLegend nights={nights} />
      <ul className="space-y-2.5">
        {rows.map((r) => {
          const total = r.core + r.casual;
          return (
            <li
              key={r.id}
              aria-label={`${r.name}: ${both ? byNight(r, ", ") : `${total} ${total === 1 ? "event" : "events"}`}`}
              className="grid grid-cols-[minmax(0,7rem)_1fr_4.5rem] items-center gap-3 text-sm"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Meeple color={r.color} className="size-4" />
                <span className="truncate">{r.name}</span>
              </span>
              <span className="flex h-3 gap-[2px] rounded-r-[4px] bg-line/50" title={both ? byNight(r, ", ") : undefined}>
                {nights.map((n) =>
                  r[n] ? (
                    <span
                      key={n}
                      className={clsx("block h-full", NIGHT_FILL[n], (n === "casual" || !r.casual) && "rounded-r-[4px]")}
                      style={{ width: `${(r[n] / max) * 100}%` }}
                    />
                  ) : null,
                )}
              </span>
              <span className="tabular text-right text-slate">
                <span className="font-semibold text-ink">{total}</span> {total === 1 ? "event" : "events"}
              </span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** "Strategy night 3 · Casual night 1": each night by its name, so the counts never need a plural */
const byNight = (n: ByNight, sep = " · ") => GROUP_NIGHTS.map((k) => `${NIGHT_NAMES[k]} ${n[k]}`).join(sep);
const plays = (n: number) => `${n} ${n === 1 ? "play" : "plays"}`;

/** A headline number, split by kind of night when someone sees both */
export function Stat({ label, value, split: by, nights: only }: { label: string; value: number; split?: ByNight; nights?: readonly Night[] }) {
  const nights = split(only);
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-sm text-slate">{label}</dt>
      <dd className="font-display tabular mt-0.5 text-3xl">{value}</dd>
      {by && nights.length > 1 && (
        <dd className="tabular mt-1 flex flex-wrap gap-x-2.5 text-xs text-slate">
          {nights.map((n) => (
            <span key={n} className="flex items-center gap-1" title={NIGHT_NAMES[n]}>
              <span className={clsx("size-2 rounded-[2px]", NIGHT_FILL[n])} aria-hidden />
              <span className="sr-only">{NIGHT_NAMES[n]}</span>
              {by[n]}
            </span>
          ))}
        </dd>
      )}
    </div>
  );
}
