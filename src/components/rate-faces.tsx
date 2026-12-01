"use client";

import { useOptimistic, useTransition } from "react";
import clsx from "clsx";
import { SENTIMENTS, type Sentiment } from "@/db/enums";
import { setOpinion } from "@/app/actions";
import { SENTIMENT_LABEL } from "@/lib/sentiment";

/**
 * How you found a game you just played, in one tap: the four faces, the one you picked lit. It's
 * the same face as on the game's page and Rate games, so the rankings and the planner hear it.
 */
export function RateFaces({ gameId, name, sentiment }: { gameId: number; name: string; sentiment: Sentiment | null }) {
  const [shown, show] = useOptimistic(sentiment);
  const [, start] = useTransition();
  return (
    <div role="group" aria-label={`How was ${name}?`} className="flex items-center gap-0.5">
      {!shown && (
        <span className="mr-1 text-xs whitespace-nowrap text-slate" aria-hidden>
          How was it?
        </span>
      )}
      {SENTIMENTS.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={shown === s}
          title={SENTIMENT_LABEL[s].label}
          aria-label={SENTIMENT_LABEL[s].label}
          onClick={() =>
            start(async () => {
              const next = shown === s ? null : s;
              show(next);
              await setOpinion(gameId, { sentiment: next });
            })
          }
          className={clsx(
            "grid size-8 place-items-center rounded-full text-lg leading-none transition",
            shown === s ? "bg-felt-soft ring-2 ring-accent" : shown ? "opacity-35 grayscale hover:opacity-100 hover:grayscale-0" : "hover:bg-felt-soft",
          )}
        >
          <span aria-hidden>{SENTIMENT_LABEL[s].emoji}</span>
        </button>
      ))}
    </div>
  );
}
