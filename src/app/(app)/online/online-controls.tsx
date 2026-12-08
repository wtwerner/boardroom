"use client";

import { useActionState, useOptimistic, useState, useTransition } from "react";
import clsx from "clsx";
import { type ActionResult, loadBgaGames, setOpinion } from "@/app/actions";
import { buttonClass } from "@/components/ui";

/** "Up for it on BGA": used on the Online page and on game pages. */
export function OnlineToggle({ gameId, on: initial, label = "I'm up for it", size = "sm" }: { gameId: number; on: boolean; label?: string; /** `md` matches the game page's other toggles */ size?: "sm" | "md" }) {
  const [on, setOn] = useOptimistic(initial);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const toggle = () =>
    start(async () => {
      setOn(!on);
      const res = await setOpinion(gameId, { playOnline: !on });
      setError(res.ok ? null : res.error);
    });
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <button
        type="button"
        aria-pressed={on}
        title="You'd play this on Board Game Arena with the group"
        onClick={toggle}
        className={clsx(
          "rounded-full border transition-transform active:translate-y-0.5",
          size === "md" ? "px-3 py-1.5 text-sm" : "px-2.5 py-1 text-xs",
          on ? "border-ink/80 bg-felt text-felt-ink shadow-token" : "border-line bg-card text-slate hover:border-ink/40",
        )}
      >
        {label}
      </button>
      {error && <span role="status" className="text-xs text-meeple-red">{error}</span>}
    </span>
  );
}

export function LoadBgaButton() {
  const [state, action, pending] = useActionState<ActionResult | null>(() => loadBgaGames(), null);
  return (
    <form action={action} className="mt-3 flex flex-wrap items-center justify-center gap-2">
      <button className={buttonClass("secondary")} disabled={pending}>{pending ? "Loading…" : "Load the game list from BGA"}</button>
      {state && !pending && <span className={clsx("text-xs", state.ok ? "text-slate" : "text-meeple-red")}>{state.ok ? state.message : state.error}</span>}
    </form>
  );
}
