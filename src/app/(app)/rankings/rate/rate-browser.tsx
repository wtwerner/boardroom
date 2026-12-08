"use client";

import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { Search } from "lucide-react";
import clsx from "clsx";
import { SENTIMENTS, type Sentiment } from "@/db/enums";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { Empty, GameCover, Panel } from "@/components/ui";
import { OpinionControls } from "../../games/[id]/opinion-controls";

export type RateRow = {
  id: number;
  name: string;
  thumbnail: string | null;
  meta: string;
  sentiment: Sentiment | null;
  wantToPlay: boolean;
  mustPlay: boolean;
  suggested: Sentiment | null;
  bggRating: number | null;
};

/**
 * The games to rate, in sections, with a switch between what's left to rate and everything, and a
 * search. A game rated here stays in "To rate" until the page is opened again, so it doesn't jump
 * out from under the tap.
 */
export function RateBrowser({ sections, mustPlayLeft }: { sections: { title: string; rows: RateRow[]; empty: string }[]; mustPlayLeft: number }) {
  const all = sections.flatMap((s) => s.rows);
  const unrated = all.filter((r) => !r.sentiment).length;
  const [view, setView] = useState<"todo" | "all">(unrated ? "todo" : "all");
  const [query, setQuery] = useState("");
  const q = useDeferredValue(query.trim().toLowerCase());
  // Fixed when the page opened: rating a game doesn't hide it straight away
  const [todo] = useState(() => new Set(all.filter((r) => !r.sentiment).map((r) => r.id)));
  const keep = (r: RateRow) => (view === "all" || todo.has(r.id)) && (!q || r.name.toLowerCase().includes(q));
  const tab = (active: boolean) => clsx("rounded-md px-3 py-1.5 text-sm font-medium", active ? "bg-card text-ink shadow-token" : "text-slate hover:text-ink");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Which games" className="flex gap-1 rounded-lg border border-line bg-table p-1">
          <button type="button" role="tab" aria-selected={view === "todo"} onClick={() => setView("todo")} className={tab(view === "todo")}>
            To rate <span className="tabular text-xs text-slate">{todo.size}</span>
          </button>
          <button type="button" role="tab" aria-selected={view === "all"} onClick={() => setView("all")} className={tab(view === "all")}>
            All <span className="tabular text-xs text-slate">{all.length}</span>
          </button>
        </div>
        <label className="relative min-w-48 flex-1 sm:max-w-xs">
          <span className="sr-only">Find a game</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a game"
            className="w-full rounded-lg border border-line bg-card py-2 pr-3 pl-9 text-sm"
          />
        </label>
      </div>
      {/* What the faces and votes mean, once, rather than a label on every row */}
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate" aria-hidden>
        {SENTIMENTS.map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className="text-base">{SENTIMENT_LABEL[s].emoji}</span>
            {SENTIMENT_LABEL[s].label}
          </span>
        ))}
        <span>
          <strong className="font-medium text-ink">Want</strong>: you&apos;d play it soon
        </span>
        <span>🔥 Must play</span>
      </p>
      {sections.map((s) => {
        const rows = s.rows.filter(keep);
        if (!rows.length && (q || view === "todo")) return null;
        return (
          <section key={s.title} className="space-y-3">
            <h2 className="font-wide text-lg">{s.title}</h2>
            {rows.length ? (
              <Panel className="divide-y divide-line">
                {rows.map((g) => (
                  <div key={g.id} className="flex flex-col gap-2 p-3 [content-visibility:auto] [contain-intrinsic-size:auto_4rem] sm:flex-row sm:items-center">
                    <Link href={`/games/${g.id}`} className="flex min-w-0 flex-1 items-center gap-3 hover:underline">
                      <GameCover src={g.thumbnail} name={g.name} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{g.name}</span>
                        <span className="block truncate text-sm text-slate">{g.meta}</span>
                      </span>
                    </Link>
                    <OpinionControls
                      compact
                      gameId={g.id}
                      sentiment={g.sentiment}
                      wantToPlay={g.wantToPlay}
                      mustPlay={g.mustPlay}
                      mustPlayLeft={g.mustPlay ? mustPlayLeft + 1 : mustPlayLeft}
                      suggested={g.suggested}
                      bggRating={g.bggRating}
                    />
                  </div>
                ))}
              </Panel>
            ) : (
              <Empty>{s.empty}</Empty>
            )}
          </section>
        );
      })}
      {view === "todo" && todo.size === 0 && <Empty>Everything here is rated. Switch to All to change any.</Empty>}
      {q && !all.some((r) => r.name.toLowerCase().includes(q)) && <Empty>No game here matches &ldquo;{query}&rdquo;.</Empty>}
    </div>
  );
}
