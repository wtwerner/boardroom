"use client";

import Link from "next/link";
import { type ReactNode, useOptimistic, useState, useTransition } from "react";
import { Check, Plus } from "lucide-react";
import clsx from "clsx";
import { MUST_PLAY_LIMIT, SENTIMENTS, type Sentiment } from "@/db/enums";
import { setOpinion } from "@/app/actions";
import { formatBggRating } from "@/lib/bgg-ratings";
import { SENTIMENT_LABEL } from "@/lib/sentiment";

type State = { sentiment: Sentiment | null; wantToPlay: boolean; mustPlay: boolean };

/**
 * `mustPlayLeft` is how many must-play votes the member has free, not counting
 * this game. `compact` is the one-line version used in the rate-games list. `suggested` is the
 * face your BGG rating (`bggRating`) points to, outlined until you've picked one.
 */
export function OpinionControls({
  gameId,
  mustPlayLeft,
  compact = false,
  explain = true,
  suggested = null,
  bggRating = null,
  extra,
  ...initial
}: State & {
  gameId: number;
  mustPlayLeft: number;
  compact?: boolean;
  explain?: boolean;
  suggested?: Sentiment | null;
  bggRating?: number | null;
  /** More toggles for the same row (the game's page: up for it on BGA) */
  extra?: ReactNode;
}) {
  const [state, setState] = useOptimistic<State, Partial<State>>(initial, (s, patch) => ({ ...s, ...patch }));
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const update = (patch: Partial<State>) =>
    start(async () => {
      setState(patch);
      const res = await setOpinion(gameId, patch);
      setError(res.ok ? null : res.error);
    });

  const outOfVotes = !state.mustPlay && mustPlayLeft <= 0;
  const mustPlayTitle = state.mustPlay
    ? "Take back your must-play vote"
    : outOfVotes
      ? `All ${MUST_PLAY_LIMIT} must-play votes are in use`
      : `For the few games you really want on the table: ${mustPlayLeft} of your ${MUST_PLAY_LIMIT} left. It comes back once you play it.`;
  const toggleMustPlay = () => (outOfVotes ? setError(`${mustPlayTitle}. Take one back first.`) : update({ mustPlay: !state.mustPlay }));
  const wantTitle = "You'd like it on the table soon. It clears once you've played it, so tap it again if you still do.";
  // Only while nothing's picked: once you choose, the outline goes
  const hint = state.sentiment ? null : suggested;
  const hintTitle = bggRating !== null ? ` (suggested by your ${formatBggRating(bggRating)} on BGG)` : "";

  if (compact) {
    const chip = (on: boolean) =>
      clsx(
        "rounded-full border px-2.5 py-1 text-xs",
        on ? "border-ink/80 bg-felt text-felt-ink" : "border-line bg-card text-slate hover:border-ink/40",
      );
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1">
          <div role="group" aria-label="How do you feel about it?" className="flex gap-1">
            {SENTIMENTS.map((s) => (
              <button
                key={s}
                type="button"
                title={SENTIMENT_LABEL[s].label + (hint === s ? hintTitle : "")}
                aria-label={SENTIMENT_LABEL[s].label + (hint === s ? hintTitle : "")}
                aria-pressed={state.sentiment === s}
                onClick={() => update({ sentiment: state.sentiment === s ? null : s })}
                className={clsx(
                  "grid size-9 place-items-center rounded-full border text-lg transition-transform active:translate-y-0.5",
                  state.sentiment === s
                    ? "border-ink/80 bg-felt shadow-token"
                    : hint === s
                      ? "border-dashed border-ink/60 bg-card"
                      : "border-line bg-card grayscale-[60%] hover:grayscale-0",
                )}
              >
                {SENTIMENT_LABEL[s].emoji}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={state.wantToPlay}
            title={wantTitle}
            onClick={() => update({ wantToPlay: !state.wantToPlay })}
            className={chip(state.wantToPlay)}
          >
            {/* Short on phones, so a row's controls fit on one line */}
            <span className="sm:hidden" aria-hidden>
              Want
            </span>
            <span className="max-sm:sr-only">Want to play</span>
          </button>
          <MustPlayButton on={state.mustPlay} disabled={outOfVotes} title={mustPlayTitle} onClick={toggleMustPlay} small />
        </div>
        {error && <p role="status" className="text-xs text-meeple-red">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <p id={`feel-${gameId}`} className="mb-1.5 text-sm font-medium">
          Do you like it?
        </p>
        <div role="group" aria-labelledby={`feel-${gameId}`} className="flex flex-wrap gap-1.5">
          {SENTIMENTS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={state.sentiment === s}
              onClick={() => update({ sentiment: state.sentiment === s ? null : s })}
              className={clsx(
                "rounded-full border px-3 py-1.5 text-sm transition-transform active:translate-y-0.5",
                state.sentiment === s
                  ? "border-ink/80 bg-felt text-felt-ink shadow-token"
                  : hint === s
                    ? "border-dashed border-ink/60 bg-card"
                    : "border-line bg-card hover:border-ink/40",
              )}
            >
              <span aria-hidden>{SENTIMENT_LABEL[s].emoji}</span> {SENTIMENT_LABEL[s].label}
            </button>
          ))}
        </div>
        {hint && bggRating !== null && (
          <p className="mt-1.5 text-xs text-slate">
            Outlined from your {formatBggRating(bggRating)} on BGG. Tap it to keep it, or pick another.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={state.wantToPlay}
          title={wantTitle}
          onClick={() => update({ wantToPlay: !state.wantToPlay })}
          className={clsx(
            "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm transition-transform active:translate-y-0.5",
            state.wantToPlay ? "border-ink/80 bg-felt text-felt-ink shadow-token" : "border-line bg-card hover:border-ink/40",
          )}
        >
          {state.wantToPlay ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
          Want to play
        </button>
        <MustPlayButton on={state.mustPlay} disabled={outOfVotes} title={mustPlayTitle} onClick={toggleMustPlay} left={mustPlayLeft} />
        {extra}
        {explain && (
          <Link href="/about#votes" className="ml-1 text-xs text-accent underline-offset-4 hover:underline">
            How votes work
          </Link>
        )}
      </div>
      {error && <p role="status" className="text-sm text-meeple-red">{error}</p>}
    </div>
  );
}

function MustPlayButton({ on, disabled, title, onClick, small, left }: { on: boolean; disabled: boolean; title: string; onClick: () => void; small?: boolean; /** Votes free, said on the button when it's off */ left?: number }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-disabled={disabled}
      title={title}
      onClick={onClick}
      className={clsx(
        "rounded-full border transition-transform active:translate-y-0.5",
        small ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm",
        on ? "border-meeple-orange bg-meeple-orange/25 font-semibold text-ink shadow-token" : "border-line bg-card text-slate hover:border-meeple-orange/60",
        disabled && "opacity-50",
      )}
    >
      🔥{" "}
      <span className={small ? "max-sm:sr-only" : undefined}>Must play</span>
      {left !== undefined && !on && <span className="tabular text-xs text-slate"> · {left ? `${left} left` : "none left"}</span>}
    </button>
  );
}
