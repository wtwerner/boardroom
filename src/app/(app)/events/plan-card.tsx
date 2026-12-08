"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { Check, Lock, Unlock } from "lucide-react";
import clsx from "clsx";
import type { MeepleColor } from "@/db/enums";
import { choosePlan, setPrepped } from "@/app/actions";
import { PrepLinks } from "@/components/prep-links";
import { Face, GameCover, buttonClass, playerRange, playtime } from "@/components/ui";
import type { PlannedGame } from "@/lib/events";

type Member = { id: string; name: string; color: MeepleColor | null; image?: string | null };

/**
 * A core night's locked-in game: what to read or watch beforehand, and who's done their prep.
 * lockLinks (a demo) shows the links without adding or removing any.
 */
export function PrepCard({ plan, members, meId, lockLinks }: { plan: PlannedGame; members: Member[]; meId: string; lockLinks: boolean }) {
  const g = plan.game;
  const [ready, setReady] = useOptimistic(plan.readyUserIds, (_ids, next: string[]) => next);
  const [pending, start] = useTransition();
  const iAmReady = ready.includes(meId);
  const done = members.filter((m) => ready.includes(m.id)).length;
  return (
    <article className="overflow-hidden rounded-xl border border-ink/70 bg-card shadow-token">
      <div className="flex gap-4 p-4 sm:gap-5">
        <Link href={`/games/${g.id}`} tabIndex={-1} aria-hidden className="shrink-0">
          <GameCover src={g.thumbnail} name={g.name} size="lg" className="max-sm:size-20" />
        </Link>
        <div className="min-w-0 flex-1 space-y-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-felt px-2 py-0.5 text-xs font-semibold text-felt-ink">
            <Lock className="size-3" aria-hidden /> Locked in
          </span>
          <Link href={`/games/${g.id}`} className="block font-display text-2xl leading-tight hover:underline">
            {g.name}
          </Link>
          <p className="text-sm text-slate">
            {[playerRange(g.minPlayers, g.maxPlayers), playtime(g.minPlaytime, g.maxPlaytime), g.weight ? `weight ${g.weight.toFixed(1)}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {members.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 text-sm">
              <span className="flex -space-x-1.5" aria-hidden>
                {members.map((m) => (
                  <span key={m.id} title={`${m.name}: ${ready.includes(m.id) ? "ready" : "not yet"}`}>
                    <Face src={m.image ?? null} name={m.name} color={m.color} className={clsx("size-6 ring-2 ring-card", !ready.includes(m.id) && "opacity-30 grayscale")} />
                  </span>
                ))}
              </span>
              <span className="tabular">
                {done} of {members.length} ready
              </span>
              <span className="sr-only">Ready: {members.filter((m) => ready.includes(m.id)).map((m) => m.name).join(", ") || "nobody yet"}</span>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-line px-4 py-3">
        <h3 className="mb-1.5 text-sm font-semibold">Rules and how-to-play videos</h3>
        <PrepLinks game={g} links={plan.links} lockLinks={lockLinks} />
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-table/60 px-4 py-3">
        <button
          type="button"
          aria-pressed={iAmReady}
          disabled={pending}
          onClick={() =>
            start(async () => {
              setReady(iAmReady ? ready.filter((id) => id !== meId) : [...ready, meId]);
              await setPrepped(plan.id, !iAmReady);
            })
          }
          className={buttonClass(iAmReady ? "primary" : "secondary")}
        >
          {iAmReady ? (
            <>
              <Check className="size-4" strokeWidth={3} /> Ready to play
            </>
          ) : (
            "I'm ready to play"
          )}
        </button>
        <button type="button" onClick={() => start(() => choosePlan(plan.id, false))} className={buttonClass("ghost", "ml-auto px-2 py-1 text-sm")}>
          <Unlock className="size-3.5" /> Unlock
        </button>
      </div>
    </article>
  );
}
