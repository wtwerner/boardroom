"use client";

import clsx from "clsx";
import { REPEAT_UNITS, type RepeatRule, type RepeatUnit, WEEKDAY_NAMES, presetRules, ruleLabel, weekdayOf } from "@/lib/repeat";
import { DateInput } from "@/components/date-input";

/** What the picker holds: a preset's key, "custom" with its own rule, or "" for once */
export type RepeatChoice = { key: string; custom: Custom };

type Custom = { every: number; unit: RepeatUnit; weekdays: number[]; monthBy: "day" | "weekday"; ends: "never" | "until" | "count"; until: string; count: number };

const field = "rounded-md border border-line bg-table px-2.5 py-1.5 text-sm";

const sameRule = (a: RepeatRule, aDate: string, b: RepeatRule, bDate: string) => ruleLabel(a, aDate) === ruleLabel(b, bDate);

/** The picker's start for an event's rule: the preset it is, or Custom */
export function choiceFor(rule: RepeatRule | null, slot: string | null, date: string): RepeatChoice {
  const custom: Custom = {
    every: rule?.every ?? 1,
    unit: rule?.unit ?? "week",
    weekdays: rule?.weekdays ?? (date ? [weekdayOf(slot ?? date)] : []),
    monthBy: rule?.monthBy ?? "weekday",
    ends: rule?.until ? "until" : rule?.count ? "count" : "never",
    until: rule?.until ?? "",
    count: rule?.count ?? 10,
  };
  if (!rule) return { key: "", custom };
  const preset = slot === date && !rule.time ? presetRules(date).find((p) => sameRule(p.rule, date, rule, date)) : undefined;
  return { key: preset?.key ?? "custom", custom };
}

/** The rule a choice makes for an event on `date`, or null for once */
export function ruleFor(choice: RepeatChoice, date: string): RepeatRule | null {
  if (!choice.key || !date) return null;
  if (choice.key !== "custom") return presetRules(date).find((p) => p.key === choice.key)?.rule ?? null;
  const c = choice.custom;
  const rule: RepeatRule = { every: Math.max(1, Math.min(99, Math.trunc(c.every) || 1)), unit: c.unit };
  if (c.unit === "week") rule.weekdays = c.weekdays.length ? [...c.weekdays].sort((a, b) => a - b) : [weekdayOf(date)];
  if (c.unit === "month") rule.monthBy = c.monthBy;
  if (c.ends === "until" && c.until) rule.until = c.until;
  if (c.ends === "count") rule.count = Math.max(1, Math.trunc(c.count) || 1);
  return rule;
}

const unitWord = (u: RepeatUnit, n: number) => (n === 1 ? u : `${u}s`);

/**
 * How an event repeats: the common ones for its date in a list, or Custom, which opens the
 * rest (every so many days, weeks, months or years, which weekdays, and when it ends).
 */
export function RepeatPicker({ date, value, onChange, disabled, note }: { date: string; value: RepeatChoice; onChange: (v: RepeatChoice) => void; disabled?: boolean; note?: string }) {
  const c = value.custom;
  const set = (patch: Partial<Custom>) => onChange({ ...value, custom: { ...c, ...patch } });
  const rule = ruleFor(value, date);
  const day = date ? weekdayOf(date) : null;
  const monthly = date ? { day: ruleLabel({ every: 1, unit: "month", monthBy: "day" }, date), weekday: ruleLabel({ every: 1, unit: "month", monthBy: "weekday" }, date) } : null;

  return (
    <div className="space-y-2 text-sm">
      <label className="block">
        <span className="mb-1 block font-medium">Repeats</span>
        <select
          value={value.key}
          disabled={disabled || !date}
          onChange={(e) => {
            const key = e.target.value;
            // Custom starts from the preset it was on, so a tweak is one change away
            if (key === "custom" && value.key && value.key !== "custom") {
              const from = presetRules(date).find((p) => p.key === value.key)?.rule;
              if (from) return onChange({ key, custom: { ...c, every: from.every, unit: from.unit, weekdays: from.weekdays ?? [weekdayOf(date)], monthBy: from.monthBy ?? "weekday" } });
            }
            if (key === "custom" && day !== null && !c.weekdays.length) return onChange({ key, custom: { ...c, weekdays: [day] } });
            onChange({ ...value, key });
          }}
          className={clsx(field, "w-full disabled:opacity-60")}
        >
          <option value="">Doesn&apos;t repeat</option>
          {date && presetRules(date).map((p) => (
            <option key={p.key} value={p.key}>
              {ruleLabel(p.rule, date)}
            </option>
          ))}
          <option value="custom">{value.key === "custom" && rule ? ruleLabel(rule, date) : "Custom…"}</option>
        </select>
      </label>

      {value.key === "custom" && date && !disabled && (
        <fieldset className="space-y-3 rounded-lg border border-line bg-table/40 p-3">
          <legend className="sr-only">Custom repeat</legend>
          <div className="flex flex-wrap items-center gap-2">
            <span>Every</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={99}
              value={c.every}
              onChange={(e) => set({ every: Number(e.target.value) })}
              aria-label="How many"
              className={clsx(field, "tabular w-16")}
            />
            <select value={c.unit} onChange={(e) => set({ unit: e.target.value as RepeatUnit })} aria-label="Days, weeks, months or years" className={field}>
              {REPEAT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {unitWord(u, c.every)}
                </option>
              ))}
            </select>
          </div>

          {c.unit === "week" && (
            <div className="flex gap-1" role="group" aria-label="On">
              {WEEKDAY_NAMES.map((name, d) => {
                const on = c.weekdays.includes(d);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={on}
                    aria-label={name}
                    title={name}
                    // The last day can't be turned off: a week needs one
                    onClick={() => set({ weekdays: on ? (c.weekdays.length > 1 ? c.weekdays.filter((x) => x !== d) : c.weekdays) : [...c.weekdays, d] })}
                    className={clsx(
                      "size-8 rounded-full border text-xs font-medium",
                      on ? "border-ink/80 bg-felt text-felt-ink" : "border-line bg-card text-slate hover:text-ink",
                    )}
                  >
                    {name[0]}
                  </button>
                );
              })}
            </div>
          )}

          {c.unit === "month" && monthly && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {(["day", "weekday"] as const).map((by) => (
                <label key={by} className="inline-flex items-center gap-1.5">
                  <input type="radio" name="monthBy" checked={c.monthBy === by} onChange={() => set({ monthBy: by })} />
                  {monthly[by].replace(/^Every month /, "")}
                </label>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <span className="block font-medium">Ends</span>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="ends" checked={c.ends === "never"} onChange={() => set({ ends: "never" })} />
              Never
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="ends" checked={c.ends === "until"} onChange={() => set({ ends: "until" })} />
              On
              <DateInput
                value={c.until}
                min={date}
                onChange={(e) => set({ until: e.target.value, ends: "until" })}
                aria-label="Last date"
                className={clsx(field, "ml-1")}
              />
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="ends" checked={c.ends === "count"} onChange={() => set({ ends: "count" })} />
              After
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                value={c.count}
                onChange={(e) => set({ count: Number(e.target.value), ends: "count" })}
                aria-label="How many events"
                className={clsx(field, "tabular ml-1 w-16")}
              />
              {c.count === 1 ? "event" : "events"}
            </label>
          </div>
        </fieldset>
      )}
      {note && <p className="text-xs text-slate">{note}</p>}
    </div>
  );
}
