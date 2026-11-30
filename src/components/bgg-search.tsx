"use client";

import { useState, useTransition } from "react";
import { findBggGames } from "@/app/actions";
import { buttonClass } from "@/components/ui";
import { withYear } from "@/lib/text";

/** A game picked from BGG. A pasted link gives only the id: the name comes from BGG when it's saved. */
export type BggPick = { id: number; name: string | null; year: number | null };

/** A BGG game link → its id. Not a bare number: plenty of games are named for one (1830, 7 Wonders). */
export function linkedBggId(text: string) {
  const id = /boardgamegeek\.com\/\w+\/(\d+)/.exec(text)?.[1];
  return id ? Number(id) : null;
}

/**
 * A game that isn't in a list (someone brought it, or nobody here has played it): find it on BGG
 * by name, or paste its link, and tap the right one. With `query` it searches what's typed in a
 * search box already on the page, from a button under it, rather than having a box of its own.
 */
export function BggSearch({
  onPick,
  query,
  initialQuery = "",
  placeholder = "Not listed? Find it on BGG",
  label = "Find a game on BGG",
}: {
  onPick: (game: BggPick) => void;
  query?: string;
  initialQuery?: string;
  placeholder?: string;
  label?: string;
}) {
  const [own, setOwn] = useState(initialQuery);
  const text = (query ?? own).trim();
  const [found, setFound] = useState<{ for: string; hits: { id: number; name: string; year: number | null }[]; error?: string } | null>(null);
  const [searching, start] = useTransition();

  const pick = (game: BggPick) => {
    onPick(game);
    setFound(null);
    if (query === undefined) setOwn("");
  };
  const find = () => {
    const linked = linkedBggId(text);
    if (linked) return pick({ id: linked, name: null, year: null });
    if (text.length < 2) return;
    start(async () => {
      const res = await findBggGames(text);
      setFound(res.ok ? { for: text, hits: res.hits } : { for: text, hits: [], error: res.error });
    });
  };
  // What was found is for what was typed then: typing something else hides it
  const shown = found?.for === text ? found : null;

  return (
    <div className="space-y-2">
      {query === undefined ? (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            enterKeyHint="search"
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            // Enter searches, and doesn't submit a form this sits in
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                find();
              }
            }}
            placeholder={placeholder}
            aria-label={label}
            className="min-w-0 max-w-full flex-1 rounded-lg border border-line bg-table px-3 py-2 text-base sm:max-w-xs sm:text-sm"
          />
          <button type="button" onClick={find} disabled={searching || text.length < 2} className={buttonClass("secondary")}>
            {searching ? "Looking…" : "Find"}
          </button>
        </div>
      ) : (
        text.length >= 2 &&
        !shown && (
          <button type="button" onClick={find} disabled={searching} className="text-sm font-medium text-accent underline-offset-4 hover:underline">
            {searching ? "Looking on BGG…" : `Look on BGG for “${text}”`}
          </button>
        )
      )}
      {shown &&
        !searching &&
        (shown.hits.length ? (
          <div className="flex flex-wrap gap-1.5" aria-label="BGG matches">
            {shown.hits.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => pick(g)}
                className="rounded-xl border border-line bg-table px-3 py-2 text-left text-sm shadow-token hover:border-ink/70"
              >
                + {withYear(g)}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate">{shown.error ?? "Nothing on BGG by that name."}</p>
        ))}
    </div>
  );
}
