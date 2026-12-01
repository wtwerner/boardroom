"use client";

import { useState, useTransition } from "react";
import clsx from "clsx";
import { Trophy } from "lucide-react";
import type { MeepleColor, Outcome } from "@/db/enums";
import { setPlayResult } from "@/app/actions";
import { SheetButton } from "@/components/sheet";
import { Meeple, buttonClass } from "@/components/ui";

/** Someone at the play, by a key that's theirs: a player id, or a typed-in name on the log form */
export type Seat = { key: string; name: string; color: MeepleColor | null };

/** How a play ended, as picked: an outcome (null for not said) and who won, by seat key */
export type Result = { outcome: Outcome | null; winners: string[] };

/** "Sam and Alex", "Everyone lost", "No winner", or null when nothing's said */
export function resultWords(result: Result, seats: Seat[]) {
  if (result.outcome === "lost") return "Everyone lost";
  if (result.outcome === "none") return "No winner";
  const names = seats.filter((s) => result.winners.includes(s.key)).map((s) => s.name);
  if (result.outcome !== "won" || !names.length) return null;
  if (names.length === seats.length && seats.length > 1) return "Everyone won";
  return names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Who won, picked from the people at the play: tap each winner (more than one for a tie, a team
 * or a co-op win), or say everyone lost or nobody won. Tapping a choice again takes it back.
 */
export function ResultChoice({ seats, value, onChange }: { seats: Seat[]; value: Result; onChange: (r: Result) => void }) {
  const toggleWinner = (key: string) => {
    const winners = value.outcome === "won" && value.winners.includes(key) ? value.winners.filter((k) => k !== key) : [...(value.outcome === "won" ? value.winners : []), key];
    onChange({ outcome: winners.length ? "won" : null, winners });
  };
  const choose = (outcome: Outcome) => onChange(value.outcome === outcome ? { outcome: null, winners: [] } : { outcome, winners: [] });
  const chip = (on: boolean) =>
    clsx("inline-flex items-center gap-1 rounded-full border py-1 pr-3 pl-1.5 text-sm", on ? "border-ink/70 bg-felt-soft font-medium" : "border-line text-slate hover:text-ink");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {seats.map((s) => {
          const on = value.outcome === "won" && value.winners.includes(s.key);
          return (
            <button key={s.key} type="button" aria-pressed={on} onClick={() => toggleWinner(s.key)} className={chip(on)}>
              {on ? <Trophy className="size-4 text-meeple-yellow" aria-hidden /> : <Meeple color={s.color} />}
              {s.name}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={value.outcome === "lost"} onClick={() => choose("lost")} className={clsx(chip(value.outcome === "lost"), "pl-3")}>
          Everyone lost
        </button>
        <button type="button" aria-pressed={value.outcome === "none"} onClick={() => choose("none")} className={clsx(chip(value.outcome === "none"), "pl-3")}>
          No winner
        </button>
      </div>
      <p className="text-xs text-slate">Tap more than one for a tie, a team or a co-op win. No winner leaves it out of the win records.</p>
    </div>
  );
}

/**
 * A logged play's result on an event's list: who won, or Who won? until someone says, opening a
 * sheet to pick it. `canChange` false shows it without the button.
 */
export function WhoWon({ playId, game, seats, result, canChange }: { playId: number; game: string; seats: Seat[]; result: Result; canChange: boolean }) {
  const said = resultWords(result, seats);
  const shown = (
    <>
      <Trophy className={clsx("size-3.5 shrink-0", said ? "text-meeple-yellow" : "text-slate")} aria-hidden />
      <span className="truncate">{said ?? "Who won?"}</span>
    </>
  );
  if (!canChange) return said ? <span className="mt-0.5 flex items-center gap-1 text-sm">{shown}</span> : null;
  return (
    <SheetButton
      title={`Who won ${game}?`}
      label={shown}
      className={clsx(
        "mt-0.5 flex max-w-full items-center gap-1 rounded text-left text-sm underline-offset-4 hover:underline",
        said ? "text-ink" : "font-medium text-accent",
      )}
    >
      <PickResult playId={playId} seats={seats} result={result} />
    </SheetButton>
  );
}

function PickResult({ playId, seats, result }: { playId: number; seats: Seat[]; result: Result }) {
  const [value, setValue] = useState(result);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = (e: React.MouseEvent<HTMLButtonElement>) => {
    const dialog = e.currentTarget.closest("dialog");
    start(async () => {
      const res = await setPlayResult(playId, value.outcome, value.outcome === "won" ? value.winners.map(Number) : []);
      if (res.ok) dialog?.close();
      else setError(res.error);
    });
  };
  return (
    <div className="space-y-4">
      <ResultChoice seats={seats} value={value} onChange={setValue} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={pending} className={buttonClass("primary")}>
          {pending ? "Saving…" : "Save"}
        </button>
        {error && (
          <span role="status" className="text-sm text-meeple-red">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
