"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Undo2 } from "lucide-react";
import { SENTIMENTS, type Sentiment } from "@/db/enums";
import { setNotPlayed, setOpinion } from "@/app/actions";
import { GameCover, buttonClass } from "@/components/ui";
import { SENTIMENT_LABEL } from "@/lib/sentiment";

type Game = { id: number; name: string; year: number | null; thumbnail: string | null; image: string | null; weight: number | null; bggRating: number | null; onShelf: boolean; inCollection: boolean };
type Answer = { game: Game; said: Sentiment | "not played" | "skip" };

/** Keys 1–4 pick a face, H is "haven't played", S skips, Z (or Backspace) undoes */
const KEYS: Record<string, Sentiment | "not played" | "skip"> = { "1": "love", "2": "like", "3": "meh", "4": "nope", h: "not played", s: "skip" };

/**
 * One game at a time, as big as a card: a face if you've played it, anywhere, or "Haven't played".
 * Each answer saves at once; Undo takes the last one back. The games come best question first
 * (getQuickRateQueue), so even a few answers do the most good.
 */
export function QuickRate({ games }: { games: Game[] }) {
  const router = useRouter();
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const [finding, startFinding] = useTransition();
  const current = games[answers.length];
  const rated = answers.filter((a) => a.said !== "not played" && a.said !== "skip").length;

  const answer = (said: Answer["said"]) => {
    if (!current) return;
    setAnswers((a) => [...a, { game: current, said }]);
    start(async () => {
      const res = said === "skip" ? { ok: true as const } : said === "not played" ? await setNotPlayed(current.id, true) : await setOpinion(current.id, { sentiment: said });
      setError(res.ok ? null : res.error);
    });
  };
  const undo = () => {
    const last = answers.at(-1);
    if (!last) return;
    setAnswers((a) => a.slice(0, -1));
    start(async () => {
      if (last.said === "not played") await setNotPlayed(last.game.id, false);
      else if (last.said !== "skip") await setOpinion(last.game.id, { sentiment: null });
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, select")) return;
      if (e.key === "z" || e.key === "Backspace") return undo();
      const said = KEYS[e.key.toLowerCase()];
      if (said) answer(said);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!games.length) {
    return (
      <div className="max-w-md space-y-3 rounded-xl border border-line bg-card p-6 text-sm">
        <p className="font-semibold">Nothing to ask right now.</p>
        <p className="text-slate">You&apos;ve rated or skipped every game worth asking about. New ones come up as the group&apos;s shelf and BGG&apos;s sample grow.</p>
        <Link href="/discover?view=you" className={buttonClass("primary")}>
          See your picks
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-md space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-slate">
          <span>
            Each answer sharpens your picks the most it can. <span className="tabular">{Math.min(answers.length + 1, games.length)}</span> of{" "}
            <span className="tabular">{games.length}</span>
          </span>
          <button type="button" onClick={undo} disabled={!answers.length} className="inline-flex items-center gap-1 hover:text-ink disabled:opacity-40">
            <Undo2 className="size-3.5" aria-hidden /> Undo
          </button>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={games.length} aria-valuenow={answers.length}>
          <div className="h-full rounded-full bg-felt transition-[width] duration-300" style={{ width: `${(answers.length / games.length) * 100}%` }} />
        </div>
      </div>

      {current ? (
        <article key={current.id} className="quick-card space-y-4 rounded-2xl border border-line bg-card p-5 shadow-token" aria-live="polite">
          <div className="flex items-center gap-4">
            <GameCover src={current.thumbnail} image={current.image} name={current.name} size="lg" sizes="112px" />
            <div className="min-w-0">
              <h2 className="font-display text-xl leading-tight">{current.name}</h2>
              <p className="text-sm text-slate">
                {[current.year, current.weight ? `weight ${current.weight.toFixed(1)}` : null, current.bggRating ? `BGG ${current.bggRating.toFixed(1)}` : null].filter(Boolean).join(" · ")}
              </p>
              {(current.onShelf || current.inCollection) && (
                <p className="mt-1 text-xs text-accent">{current.inCollection ? "In your BGG collection" : "On the group's shelf"}</p>
              )}
            </div>
          </div>
          <p className="text-sm font-medium">Played it, anywhere? How was it?</p>
          <div role="group" aria-label="How do you feel about it?" className="grid grid-cols-4 gap-2">
            {SENTIMENTS.map((s, i) => (
              <button
                key={s}
                type="button"
                onClick={() => answer(s)}
                className="flex flex-col items-center gap-1 rounded-xl border border-line bg-card py-3 text-xs text-slate transition-transform hover:border-ink/40 hover:text-ink active:translate-y-0.5"
              >
                <span className="text-2xl" aria-hidden>
                  {SENTIMENT_LABEL[s].emoji}
                </span>
                {SENTIMENT_LABEL[s].label}
                <kbd className="hidden text-[0.6rem] text-slate/70 sm:block">{i + 1}</kbd>
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => answer("not played")} className={buttonClass("secondary", "flex-1")}>
              Haven&apos;t played it
            </button>
            <button type="button" onClick={() => answer("skip")} className={buttonClass("ghost")}>
              Not sure
            </button>
          </div>
        </article>
      ) : (
        <div className="space-y-3 rounded-2xl border border-line bg-card p-6 text-sm">
          <p className="font-display text-xl">
            {rated ? `${rated} rated. Your picks just got sharper.` : "That's the lot for now."}
          </p>
          <p className="text-slate">Each rating counts for Discover, the planner and Group taste straight away.</p>
          <div className="flex flex-wrap gap-2">
            <Link href="/discover?view=you" className={buttonClass("primary")}>
              See your picks
            </Link>
            <button
              type="button"
              className={buttonClass("secondary")}
              disabled={finding}
              onClick={() => startFinding(() => router.refresh())}
            >
              {finding ? "Finding more…" : "Ask me more"}
            </button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-meeple-red">{error}</p>}
      <p className="hidden text-xs text-slate sm:block">Keys: 1–4 for a face, H for haven&apos;t played, S to skip, Z to undo.</p>
    </div>
  );
}
