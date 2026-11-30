"use client";

import { useEffect, useId, useState } from "react";
import clsx from "clsx";
import { Plus } from "lucide-react";
import { GameCover, buttonClass, playerRange } from "@/components/ui";
import type { BggCard } from "@/lib/bgg-search";

/** A game picked from BGG. A pasted link gives only the id: the name comes from BGG when it's saved. */
export type BggPick = { id: number; name: string | null; year: number | null };

/** A BGG game link → its id. Not a bare number: plenty of games are named for one (1830, 7 Wonders). */
export function linkedBggId(text: string) {
  const id = /boardgamegeek\.com\/\w+\/(\d+)/.exec(text)?.[1];
  return id ? Number(id) : null;
}

/** BGG is searched from this many letters (two only match a name exactly: Ra, Go) */
const MIN_LETTERS = 2;
/** How long typing pauses before BGG is asked: each search takes BGG a couple of seconds, so not every letter */
const PAUSE_MS = 350;
/** This tab's answers, so backspacing to something already searched shows it at once */
const answered = new Map<string, BggCard[]>();

/**
 * BGG's games for what's typed, as it's typed: asked once typing pauses, with a search that's no
 * longer wanted dropped. While a new one is on its way the last answer stays up (dimmed), so the
 * list doesn't jump around.
 */
function useBggCards(query: string, enabled: boolean) {
  const q = query.trim();
  const wanted = enabled && q.length >= MIN_LETTERS && !linkedBggId(q);
  const [found, setFound] = useState<{ for: string; cards: BggCard[]; error?: string } | null>(null);

  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    const known = answered.get(q);
    const timer = setTimeout(
      async () => {
        if (known) return setFound({ for: q, cards: known });
        try {
          const res = await fetch(`/api/bgg/search?q=${encodeURIComponent(q)}`, { signal: stop.signal });
          const body = (await res.json().catch(() => ({}))) as { cards?: BggCard[]; error?: string };
          if (!res.ok || !body.cards) throw new Error(body.error ?? "BGG didn't answer. Try again in a minute.");
          answered.set(q, body.cards);
          setFound({ for: q, cards: body.cards });
        } catch (err) {
          if (!stop.signal.aborted) setFound({ for: q, cards: [], error: err instanceof Error ? err.message : "BGG didn't answer. Try again in a minute." });
        }
      },
      known ? 0 : PAUSE_MS,
    );
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [q, wanted]);

  const current = wanted && found?.for === q ? found : null;
  // While searching, what the last search found, but only when it's the same search typed on
  // or trimmed back ("cat" → "catan"): another game's results could be tapped by mistake
  const related = (a: string, b: string) => a.toLowerCase().startsWith(b.toLowerCase()) || b.toLowerCase().startsWith(a.toLowerCase());
  const previous = wanted && found && !current && related(q, found.for) ? found.cards : [];
  return {
    q,
    enabled,
    wanted,
    searching: wanted && !current,
    cards: current?.cards ?? previous,
    error: current?.error,
  };
}

/** Enough to tell one edition from another: the year, the player count and how many people have rated it */
function CardBody({ card }: { card: BggCard }) {
  const facts = [
    card.year ?? "Year unknown",
    playerRange(card.minPlayers, card.maxPlayers),
    card.usersRated ? `${card.usersRated.toLocaleString("en-US")} ratings` : "No ratings yet",
  ];
  return (
    <>
      <GameCover src={card.thumbnail} name={card.name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{card.name}</span>
        <span className="block text-xs text-slate">{facts.filter(Boolean).join(" · ")}</span>
      </span>
    </>
  );
}

/** What the search is doing, read out as it changes */
function SearchStatus({
  q,
  enabled,
  searching,
  count,
  error,
  linked,
}: {
  q: string;
  /** Off until the box is used: a prefilled one hasn't searched yet, so it has nothing to say */
  enabled: boolean;
  searching: boolean;
  count: number;
  error?: string;
  linked: boolean;
}) {
  let text: string | null = null;
  let shown = true;
  if (!enabled) text = null;
  else if (linked) text = "A BGG link: tap it to use that game.";
  else if (q.length > 0 && q.length < MIN_LETTERS) text = "Keep typing…";
  else if (searching && count === 0) text = "Looking on BGG…";
  else if (error) text = error;
  else if (!searching && q.length >= MIN_LETTERS && count === 0) text = `Nothing on BGG called “${q}”. Try fewer words, or paste its BGG link.`;
  else if (!searching && count > 0) {
    text = `${count} ${count === 1 ? "game" : "games"} on BGG, most rated first.`;
    shown = false;
  }
  return (
    <p aria-live="polite" className={clsx(shown ? "text-sm text-slate" : "sr-only", error && "text-meeple-red")}>
      {text}
    </p>
  );
}

/**
 * A game that isn't in a list (someone brought it, or nobody here has played it): type its name and
 * BGG's games come up as you type, with the box art, year, players and rating count to pick the
 * right edition by. A pasted BGG link works too. A combobox (WAI-ARIA's list autocomplete): arrows
 * move through the games, Enter picks one, Escape clears. The list sits under the box rather than
 * floating over the page, so a tap on a phone always lands on it.
 */
export function BggSearch({
  onPick,
  initialQuery = "",
  placeholder = "Not listed? Find it on BGG",
  label = "Find a game on BGG",
}: {
  onPick: (game: BggPick) => void;
  /** Filled in to start with (a name posted in Discord): searched once the box is touched */
  initialQuery?: string;
  placeholder?: string;
  label?: string;
}) {
  const [text, setText] = useState(initialQuery);
  // Nothing's asked of BGG until someone uses the box, so a prefilled one doesn't search on load
  const [touched, setTouched] = useState(false);
  // The highlighted game, by id: results arriving under it can reorder, and Enter has to pick what was highlighted
  const [activeId, setActiveId] = useState<number | null>(null);
  const listId = useId();
  const linked = linkedBggId(text);
  const { q, enabled, searching, cards, error } = useBggCards(text, touched);
  const options: { pick: BggPick; card: BggCard | null }[] = linked
    ? [{ pick: { id: linked, name: null, year: null }, card: null }]
    : cards.map((c) => ({ pick: c, card: c }));
  const at = options.findIndex((o) => o.pick.id === activeId);
  const move = (by: number) => {
    const next = Math.max(-1, Math.min(options.length - 1, at + by));
    setActiveId(next >= 0 ? options[next].pick.id : null);
  };

  const pick = (game: BggPick) => {
    onPick(game);
    setText("");
    setActiveId(null);
  };

  return (
    <div className="space-y-2">
      <input
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-activedescendant={at >= 0 ? `${listId}-${at}` : undefined}
        enterKeyHint="search"
        autoComplete="off"
        value={text}
        onFocus={() => setTouched(true)}
        onChange={(e) => {
          setText(e.target.value);
          setTouched(true);
          setActiveId(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && options.length) {
            e.preventDefault();
            move(1);
          } else if (e.key === "ArrowUp" && options.length) {
            e.preventDefault();
            move(-1);
          } else if (e.key === "Enter") {
            // Never submits a form the box is in
            e.preventDefault();
            const chosen = at >= 0 ? options[at] : linked ? options[0] : null;
            if (chosen) pick(chosen.pick);
          } else if (e.key === "Escape" && text) {
            e.preventDefault();
            setText("");
            setActiveId(null);
          }
        }}
        placeholder={placeholder}
        aria-label={label}
        className="w-full max-w-md rounded-lg border border-line bg-table px-3 py-2 text-base sm:text-sm"
      />
      <SearchStatus q={q} enabled={enabled} searching={searching} count={cards.length} error={error} linked={Boolean(linked)} />
      <ul id={listId} role="listbox" aria-label="Games on BGG" className={clsx("max-w-md space-y-1.5 transition-opacity", searching && options.length && "opacity-60")}>
        {options.map((o, i) => (
          // The box keeps focus and handles the keys (aria-activedescendant); a tap picks
          <li
            key={o.pick.id}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === at}
            onClick={() => pick(o.pick)}
            onMouseEnter={() => setActiveId(o.pick.id)}
            className={clsx(
              "flex cursor-pointer items-center gap-3 rounded-xl border bg-card p-2 pr-3 text-sm",
              i === at ? "border-ink/70 bg-felt-soft" : "border-line",
            )}
          >
            {o.card ? <CardBody card={o.card} /> : <span className="flex-1 font-semibold">BGG game #{o.pick.id}</span>}
            <Plus className="size-4 shrink-0 text-slate" aria-hidden />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * BGG's games for a search box already on the page (the shelf search on an event), under that
 * box's own matches, as it's typed: for a game nobody here owns. `shownAbove` leaves out the games
 * that box is already showing; when that's all BGG found, this says nothing. A pasted BGG link is
 * offered as it is.
 */
export function BggMatches({ query, onPick, shownAbove, pickLabel }: { query: string; onPick: (game: BggPick) => void; shownAbove?: Set<number>; pickLabel: string }) {
  const { q, enabled, searching, cards, error } = useBggCards(query, true);
  const linked = linkedBggId(q);
  const rest = cards.filter((c) => !shownAbove?.has(c.id));
  if (!linked && q.length < MIN_LETTERS) return null;
  if (!linked && !searching && !error && cards.length > 0 && rest.length === 0) return null;
  const pickButton = (game: BggPick) => (
    <button type="button" onClick={() => onPick(game)} className={buttonClass("secondary", "shrink-0 px-2.5 py-1.5 text-xs")}>
      {pickLabel}
    </button>
  );
  return (
    <section aria-label="On BGG" className="space-y-2">
      <h3 className="text-xs font-semibold tracking-wide text-slate uppercase">Not on the shelf? On BGG</h3>
      <SearchStatus q={q} enabled={enabled} searching={searching} count={cards.length} error={error} linked={Boolean(linked)} />
      {linked ? (
        <ul>
          <li className="flex items-center gap-3 rounded-xl border border-line bg-card p-3 pr-2 text-sm">
            <span className="flex-1 font-semibold">BGG game #{linked}</span>
            {pickButton({ id: linked, name: null, year: null })}
          </li>
        </ul>
      ) : (
        rest.length > 0 && (
          <ul className={clsx("space-y-2 transition-opacity", searching && "opacity-60")}>
            {rest.map((c) => (
              <li key={c.id} className="flex items-center gap-3 rounded-xl border border-line bg-card p-3 pr-2 text-sm">
                <CardBody card={c} />
                {pickButton(c)}
              </li>
            ))}
          </ul>
        )
      )}
    </section>
  );
}
