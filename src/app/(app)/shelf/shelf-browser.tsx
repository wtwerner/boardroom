"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Fragment, type ReactNode, useDeferredValue, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Bookmark, Check, ChevronDown, LayoutGrid, List, Search, Share2, SlidersHorizontal, X } from "lucide-react";
import clsx from "clsx";
import type { MeepleColor, Night, Sentiment } from "@/db/enums";
import { Empty, Face, Faces, GameCover, bestAt, buttonClass, formatDate, playerRange, playtime } from "@/components/ui";
import type { ShelfGame } from "@/lib/queries";
import { formatBggRating } from "@/lib/bgg-ratings";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { deleteShelfFilter, saveShelfFilter } from "@/app/actions";
import {
  type Allowed,
  EMPTY_FILTER,
  MAX_SEARCH,
  MAX_TAGS,
  type Fit,
  MINE,
  MINE_LABEL,
  type Mine,
  type Played,
  type ShelfFilter,
  type Sort,
  WEIGHT_RANGE,
  activeCount,
  allowedFilter,
  applyFilter,
  defaultSort,
  describeFilter,
  expandPeople,
  filterChips,
  filterGames,
  filterQuery,
  freeName,
  formatWeight,
  groupFor,
  ownedByAny,
  parseFilter,
  playerCount,
  shelfTags,
  sortFits,
} from "@/lib/shelf-filter";

type Member = { id: string; name: string; image: string | null; color: MeepleColor | null };
/** A group of people that can be picked as one: the core group, the casual night's regulars */
type Group = { token: string; label: string; ownerIds: string[] };
type Saved = { id: number; name: string; query: string };

const subscribeToNothing = () => () => {};
function readSavedView(): "grid" | "list" {
  try {
    return localStorage.getItem("shelf-view") === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

const SENTIMENT_SCORE: Record<Sentiment, number> = { love: 2, like: 1, meh: -1, nope: -2 };
const PLAYER_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const LENGTHS = [30, 45, 60, 90, 120, 180];
const RATINGS = [6, 6.5, 7, 7.5, 8];
const FIT_LABEL: Record<Fit, { label: string; hint: string }> = {
  plays: { label: "Plays it", hint: "In its box's player range" },
  good: { label: "Recommended", hint: "BGG's voters don't advise against that count" },
  best: { label: "Best", hint: "BGG's voters call it best at that count" },
  only: { label: "Only", hint: "Plays exactly that many, no more and no fewer" },
};
const SORT_LABEL: Record<Sort, string> = {
  best: "Best for who's playing",
  name: "A–Z",
  must: "Must play first",
  loved: "Group's favorites",
  plays: "Most played",
  recent: "Played lately",
  stale: "Longest since played",
  rating: "BGG rating",
  weight: "Heaviest",
  light: "Lightest",
  short: "Shortest",
  bet: "Best bets",
  added: "New to the shelf",
};
/** Over the games in the order for who's playing that only someone else owns */
const OTHERS_HEADING = "Nobody playing owns these";
/** A preset list with the current value in it, for a value that came in a link */
const withValue = (list: number[], v: number | null) => (v === null || list.includes(v) ? list : [...list, v].sort((a, b) => a - b));
const shortMinutes = (m: number) => (m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);

/** A choice that's on or off, as a button: players, length, rating. `implied` is on without being picked: the count who's playing makes. */
const chipClass = (on: boolean, empty = false, implied = false) =>
  clsx(
    "tabular rounded-lg border px-2.5 py-1.5 text-sm transition-colors",
    on ? "border-felt bg-felt font-semibold text-felt-ink" : implied ? "border-dashed border-felt bg-felt-soft font-semibold" : "border-line bg-card hover:border-ink/40",
    !on && !implied && empty && "text-slate/60",
  );

export function ShelfBrowser({
  games,
  onBga: onBgaIds,
  members,
  myId,
  allowed,
  saved,
  shame,
  chanceLabel,
  groups,
  playedOptions,
  nightNames,
  linkIds,
  showBgg,
  newOnShelf,
  taste,
}: {
  games: ShelfGame[];
  /** Games that can be played on Board Game Arena */
  onBga: number[];
  members: Member[];
  myId: string;
  /** What this person can pick, so a link or a saved search naming anything else drops it */
  allowed: Allowed;
  /** This person's saved searches */
  saved: Saved[];
  /** The shelf of shame, best bets first, with the group's number for each (as GUESS_SHOWN shows it) */
  shame: { id: number; chance: number | null }[];
  /** What that number is: "chance it beats their average", "chance they'll love it" */
  chanceLabel: string;
  /** Groups that can be picked as one, beside people: the casual night's regulars, and for members the core group */
  groups: Group[];
  /** Where it's been played, as this person can see the nights */
  playedOptions: { value: Played; label: string }[];
  /** The nights' names mid-sentence, for saying what the search is; a night this person can't see is blank */
  nightNames: Record<Night, string>;
  /** Owners whose names open their People page */
  linkIds: string[];
  /** The group shows people's own BGG ratings beside their faces (SHOW_BGG_RATINGS) */
  showBgg: boolean;
  /** Games new on the shelf (new-on-shelf.ts), with the day each joined it */
  newOnShelf: { id: number; date: string }[];
  /** How each person would take each game, by game and then user id, as [chance, the number shown, how sure]: for the order that suits who's playing */
  taste: Record<number, Record<string, [number, number, number]>>;
}) {
  const fromQuery = (q: string) => allowedFilter(parseFilter(new URLSearchParams(q)), allowed);
  const params = useSearchParams().toString();
  // The address as it is: coming back to the page can bring back an older render than the address
  const [f, setF] = useState<ShelfFilter>(() => fromQuery(typeof window === "undefined" ? params : window.location.search));
  // Navigating here again (Shelf in the menu, a link) is a new search. The router also passes on
  // the addresses this page writes itself, in order and possibly a step behind someone typing:
  // those aren't news, and each one that comes back clears it and the ones before it.
  const [written, setWritten] = useState<string[]>([]);
  const [seenParams, setSeenParams] = useState(params);
  if (params !== seenParams) {
    setSeenParams(params);
    const echo = written.indexOf(params);
    if (echo >= 0) setWritten(written.slice(echo + 1));
    else {
      setWritten([]);
      const next = fromQuery(params);
      if (filterQuery(next) !== filterQuery(f)) setF(next);
    }
  }
  // The address is the search, so it can be shared as it stands; replacing it adds no history to go back through
  const show = (next: ShelfFilter) => {
    const q = filterQuery(next);
    setF(next);
    setWritten((w) => [...w, new URLSearchParams(q).toString()]);
    window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
  };
  // An address from a link or a navigation, written the way this page writes it, without what this person can't pick
  useEffect(() => {
    const q = filterQuery(f);
    if (window.location.search.replace(/^\?/, "") !== q) window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
  }, [f]);
  const update = (patch: Partial<ShelfFilter>) => {
    const next = { ...f, ...patch };
    // An order left as it came keeps up with the filter (picking who's playing puts what suits them first), and one that no longer means anything goes back to it
    if (patch.sort === undefined && (f.sort === defaultSort(f) || !sortFits(f.sort, next))) next.sort = defaultSort(next);
    show(next);
  };

  const shameRank = useMemo(() => new Map(shame.map((g, i) => [g.id, i])), [shame]);
  const chanceOf = useMemo(() => new Map(shame.map((g) => [g.id, g.chance])), [shame]);
  const tasteMap = useMemo(
    () => new Map(Object.entries(taste).map(([id, each]) => [Number(id), Object.fromEntries(Object.entries(each).map(([u, [chance, shown, known]]) => [u, { chance, shown, known }]))])),
    [taste],
  );
  const onBga = useMemo(() => new Set(onBgaIds), [onBgaIds]);
  const groupIds = useMemo(() => Object.fromEntries(groups.map((g) => [g.token, g.ownerIds])), [groups]);
  // The server always renders covers; a remembered "list" choice applies once loaded
  const savedView = useSyncExternalStore(subscribeToNothing, readSavedView, () => "grid" as const);
  const [chosenView, setChosenView] = useState<"grid" | "list" | null>(null);
  const view = chosenView ?? savedView;
  const chooseView = (v: "grid" | "list") => {
    setChosenView(v);
    try {
      localStorage.setItem("shelf-view", v);
    } catch {
      // Remembering the view is a nicety; private windows can refuse it
    }
  };
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const linkable = useMemo(() => new Set(linkIds), [linkIds]);
  const addedOn = useMemo(() => new Map(newOnShelf.map((n) => [n.id, n.date])), [newOnShelf]);
  const anyDated = useMemo(() => games.some((g) => g.added), [games]);
  const names = useMemo(
    () => new Map<string, string>([...members.map((m) => [m.id, m.id === myId ? "me" : m.name] as const), ...groups.map((g) => [g.token, g.label] as const)]),
    [members, groups, myId],
  );

  const typed = useDeferredValue(f.q);
  const filter = useMemo(() => ({ ...f, q: typed }), [f, typed]);
  const ctx = useMemo(() => ({ myId, groups: groupIds, onBga, shameRank, taste: tasteMap }), [myId, groupIds, onBga, shameRank, tasteMap]);
  const shown = useMemo(() => applyFilter(games, filter, ctx), [games, filter, ctx]);
  // How many games each choice would leave, worked out once per search (and after typing pauses), to dim the ones that leave none
  const counts = useMemo(() => {
    const left = (patch: Partial<ShelfFilter>) => filterGames(games, { ...filter, ...patch }, ctx).length;
    const each = (list: number[], key: "players" | "time" | "rating") => new Map(list.map((v) => [v, left({ [key]: v })]));
    return { players: each(withValue(PLAYER_COUNTS, playerCount(filter, groupIds)), "players"), time: each(withValue(LENGTHS, filter.time), "time"), rating: each(withValue(RATINGS, filter.rating), "rating") };
  }, [games, filter, ctx, groupIds]);
  // How many the people picked as playing make, when no count is picked
  const impliedPlayers = f.players === null ? playerCount(f, groupIds) : null;
  // Who's playing, for whose faces to show; nobody picked (or a group with nobody in it) shows everyone's
  const playing = useMemo(() => {
    const ids = expandPeople(f.with, groupIds);
    return ids.size ? ids : null;
  }, [f.with, groupIds]);
  // The number beside each game: the group's for who's playing in their order, or on the shelf of shame its best-bets number
  // In their order, the games they own come first: where the ones only someone else owns start
  const othersFrom = f.sort === "best" && playing ? shown.findIndex((g) => !ownedByAny(g, playing)) : -1;
  const numbers = useMemo(() => {
    if (f.sort === "best" && playing) return new Map(shown.map((g) => [g.id, groupFor(g.id, playing, tasteMap)?.shown ?? null]));
    return f.shame ? chanceOf : null;
  }, [f.sort, f.shame, playing, shown, tasteMap, chanceOf]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const chips = filterChips(f, names, nightNames);
  const count = activeCount(f);

  const sheet = useRef<HTMLDialogElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  // "/" jumps to the search, as on most sites with one
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || target.closest("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      searchBox.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const panel = (
    <FilterPanel
      f={f}
      update={update}
      counts={counts}
      impliedPlayers={impliedPlayers}
      games={games}
      members={members}
      groups={groups}
      myId={myId}
      playedOptions={playedOptions}
      hasShame={shame.length > 0}
      hasBga={onBga.size > 0}
    />
  );

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-8">
      <aside aria-label="Filters" className="hidden lg:block">
        <div className="flex items-baseline justify-between pb-1">
          <h2 className="font-wide text-base">Filters</h2>
          {count > 0 && (
            <button type="button" onClick={() => show({ ...EMPTY_FILTER, q: f.q, sort: sortFits(f.sort, EMPTY_FILTER) ? f.sort : "name" })} className="text-sm text-slate underline-offset-4 hover:text-ink hover:underline">
              Clear all
            </button>
          )}
        </div>
        {panel}
      </aside>

      {/* Phones and tablets: the same filters in a sheet from the bottom */}
      <dialog
        ref={sheet}
        aria-labelledby="shelf-filters-title"
        onClose={() => setSheetOpen(false)}
        onClick={(e) => e.target === e.currentTarget && sheet.current?.close()}
        className="mx-0 mt-auto mb-0 flex max-h-[88dvh] w-full max-w-none flex-col rounded-t-2xl border-t border-ink/70 bg-table p-0 text-ink shadow-token transition-transform duration-200 backdrop:bg-ink/40 not-open:hidden starting:open:translate-y-full lg:hidden"
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="shelf-filters-title" className="font-wide text-base">Filters</h2>
          <button type="button" aria-label="Close" onClick={() => sheet.current?.close()} className="rounded-lg p-1.5 text-slate hover:bg-felt-soft hover:text-ink">
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4">{sheetOpen && panel}</div>
        <div className="flex items-center gap-3 border-t border-line px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" disabled={count === 0} onClick={() => show({ ...EMPTY_FILTER, q: f.q, sort: sortFits(f.sort, EMPTY_FILTER) ? f.sort : "name" })} className={buttonClass("ghost")}>
            Clear all
          </button>
          <button type="button" autoFocus onClick={() => sheet.current?.close()} className={buttonClass("primary", "flex-1")}>
            Show {shown.length} {shown.length === 1 ? "game" : "games"}
          </button>
        </div>
      </dialog>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-0 basis-full sm:flex-1 sm:basis-auto">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
            <input
              ref={searchBox}
              type="search"
              value={f.q}
              onChange={(e) => update({ q: e.target.value })}
              maxLength={MAX_SEARCH}
              placeholder={`Search ${games.length} games`}
              aria-label="Search games"
              aria-keyshortcuts="/"
              className="w-full rounded-lg border border-line bg-card py-2 pr-3 pl-9 text-sm"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setSheetOpen(true);
              sheet.current?.showModal();
            }}
            className={clsx("flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm lg:hidden", count ? "border-felt bg-felt-soft font-semibold" : "border-line bg-card")}
          >
            <SlidersHorizontal className="size-4" />
            Filters
            {count > 0 && <span className="tabular rounded-full bg-felt px-1.5 text-xs text-felt-ink">{count}</span>}
          </button>
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-slate sm:flex-none">
            <span className="hidden sm:inline">Sort</span>
            <select aria-label="Sort" className="w-full min-w-0 rounded-lg border border-line bg-card px-2.5 py-2 text-sm text-ink" value={f.sort} onChange={(e) => update({ sort: e.target.value as Sort })}>
              {(Object.keys(SORT_LABEL) as Sort[])
                .filter((s) => sortFits(s, f) && (s !== "added" || anyDated || f.sort === "added"))
                .map((s) => (
                  <option key={s} value={s}>{s === "loved" && f.with.length ? "Their favorites" : SORT_LABEL[s]}</option>
                ))}
            </select>
          </label>
          <div className="flex items-center gap-2 sm:ml-auto">
            <ShareButton />
            <div role="group" aria-label="View" className="flex rounded-lg border border-line bg-card p-0.5">
              {([["grid", LayoutGrid, "Covers"], ["list", List, "List with details"]] as const).map(([v, Icon, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  aria-label={label}
                  title={label}
                  onClick={() => chooseView(v)}
                  className={clsx("rounded-md p-1.5", view === v ? "bg-felt text-felt-ink" : "text-slate hover:text-ink")}
                >
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          </div>
        </div>

        <SavedSearches
          saved={saved}
          current={filterQuery(f)}
          description={describeFilter(f, names, nightNames)}
          onApply={(q) => show(fromQuery(q))}
        />

        <div className="mt-3 mb-4 flex flex-wrap items-center gap-1.5" role="status">
          <span className="mr-1 text-sm font-semibold">
            {shown.length} {shown.length === 1 ? "game" : "games"}
          </span>
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => update(c.clear)}
              aria-label={`Remove filter: ${c.label}`}
              className="flex max-w-full items-center gap-1 rounded-full bg-felt-soft py-0.5 pr-1.5 pl-2.5 text-xs font-medium hover:bg-felt hover:text-felt-ink"
            >
              <span className="truncate">{c.label}</span>
              <X className="size-3.5 shrink-0" />
            </button>
          ))}
          {chips.length > 1 && (
            <button type="button" onClick={() => show({ ...EMPTY_FILTER, q: f.q, sort: sortFits(f.sort, EMPTY_FILTER) ? f.sort : "name" })} className="px-1 text-xs text-slate underline-offset-4 hover:text-ink hover:underline">
              Clear all
            </button>
          )}
        </div>
        {f.shame && (
          <p className="-mt-2 mb-4 max-w-2xl text-sm text-slate">
            Owned, never played together, and likely to go down well: the percentage is how likely the group is to enjoy it, as Discover works it out. Legacy games, games for 2 at
            most and ones the group turned down are left out.
          </p>
        )}

        {shown.length === 0 ? (
          <Empty>
            Nothing on the shelf matches all of that.{" "}
            {chips.length > 0 && (
              <button type="button" onClick={() => update(chips.at(-1)!.clear)} className="font-medium text-accent underline-offset-4 hover:underline">
                Drop “{chips.at(-1)!.label}”
              </button>
            )}
          </Empty>
        ) : view === "grid" ? (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 xl:grid-cols-4">
            {shown.map((g, i) => {
              const sentiments = playing ? g.sentiments.filter((s) => playing.has(s.userId)) : g.sentiments;
              const mustPlay = playing ? g.mustPlay.filter((id) => playing.has(id)) : g.mustPlay;
              const mustNames = mustPlay.map((id) => memberById.get(id)?.name).filter(Boolean).join(", ");
              return (
                <Fragment key={g.id}>
                {i === othersFrom && <li className="col-span-full -mb-2 border-t border-line pt-3 text-sm font-semibold text-slate">{OTHERS_HEADING}</li>}
                <li>
                  <Link href={`/games/${g.id}`} className="group block">
                    <div className="relative">
                      <GameCover src={g.thumbnail} image={g.image} name={g.name} size="fluid" sizes="(min-width: 1280px) 16vw, (min-width: 640px) 30vw, 45vw" />
                      {addedOn.has(g.id) && <NewTag date={addedOn.get(g.id)!} className="absolute top-1.5 right-1.5 shadow-sm" />}
                      {mustPlay.length > 0 && (
                        <span title={`Must play: ${mustNames}`} className="tabular absolute top-1.5 left-1.5 rounded-full border border-line bg-card/95 px-2 py-0.5 text-xs font-semibold text-ink shadow-sm">
                          <span aria-hidden>🔥 {mustPlay.length}</span>
                          <span className="sr-only">Must play for {mustNames}</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-start justify-between gap-2">
                      <span className="line-clamp-2 text-sm font-semibold group-hover:underline">{g.name}</span>
                      <span className="pt-0.5">
                        <Owners people={g.ownerIds.flatMap((id) => memberById.get(id) ?? [])} />
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate">
                      {[playerRange(g.minPlayers, g.maxPlayers), bestAt(g.bestPlayers), playtime(g.minPlaytime, g.maxPlaytime)].filter(Boolean).join(", ")}
                    </div>
                    <div className="tabular mt-0.5 text-xs text-slate">
                      {[g.weight ? `Weight ${formatWeight(g.weight)}` : null, g.plays ? `${g.plays}× played` : "Unplayed"].filter(Boolean).join(" · ")}
                    </div>
                    {numbers?.get(g.id) != null && (
                      <div className="tabular mt-1 text-xs font-semibold text-accent">{Math.round(numbers.get(g.id)! * 100)}% {chanceLabel}</div>
                    )}
                    {sentiments.length > 0 && (
                      <div className="mt-1 flex gap-1 text-sm leading-none">
                        <GroupFaces sentiments={sentiments} memberById={memberById} showBgg={showBgg} />
                      </div>
                    )}
                  </Link>
                </li>
                </Fragment>
              );
            })}
          </ul>
        ) : (
          <ShelfTable games={shown} memberById={memberById} chances={numbers} chanceLabel={chanceLabel} linkable={linkable} showBgg={showBgg} playing={playing} addedOn={addedOn} othersFrom={othersFrom} />
        )}
      </div>
    </div>
  );
}

/**
 * Every filter, in sections: the sidebar on a wide screen, the sheet on a phone. The sections
 * people reach for most start open, and so does any section that's on.
 */
function FilterPanel({
  f,
  update,
  counts,
  impliedPlayers,
  games,
  members,
  groups,
  myId,
  playedOptions,
  hasShame,
  hasBga,
}: {
  f: ShelfFilter;
  update: (patch: Partial<ShelfFilter>) => void;
  /** How many games each player count, time and rating would leave */
  counts: Record<"players" | "time" | "rating", Map<number, number>>;
  /** The count who's playing makes, when no count is picked */
  impliedPlayers: number | null;
  games: ShelfGame[];
  members: Member[];
  groups: Group[];
  myId: string;
  playedOptions: { value: Played; label: string }[];
  hasShame: boolean;
  hasBga: boolean;
}) {
  const tags = useMemo(() => shelfTags(games), [games]);
  return (
    <div className="divide-y divide-line">
      <Facet title="Players" on={f.players !== null} open>
        <div className="grid grid-cols-5 gap-1.5">
          {withValue(PLAYER_COUNTS, f.players ?? impliedPlayers).map((n) => {
            const left = counts.players.get(n) ?? 0;
            return (
              <button
                key={n}
                type="button"
                aria-pressed={f.players === n}
                title={`${left} ${left === 1 ? "game" : "games"}${impliedPlayers === n ? ", counting who's playing" : ""}`}
                onClick={() => update({ players: f.players === n ? null : n })}
                className={chipClass(f.players === n, left === 0, impliedPlayers === n)}
              >
                {n}
              </button>
            );
          })}
        </div>
        <div role="radiogroup" aria-label="How well it plays at that count" className="mt-2 grid grid-cols-[1.1fr_1.6fr_0.8fr_0.8fr] rounded-lg border border-line bg-card p-0.5 text-xs">
          {(Object.keys(FIT_LABEL) as Fit[]).map((fit) => (
            <button
              key={fit}
              type="button"
              role="radio"
              aria-checked={f.fit === fit}
              title={FIT_LABEL[fit].hint}
              onClick={() => update({ fit })}
              className={clsx("rounded-md px-1 py-1.5", f.fit === fit ? "bg-felt font-semibold text-felt-ink" : "text-slate hover:text-ink")}
            >
              {FIT_LABEL[fit].label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-slate">{FIT_LABEL[f.fit].hint}.</p>
        {impliedPlayers !== null && (
          <p className="mt-1 text-xs text-slate">
            Counting the {impliedPlayers} picked under Playing with. Pick a count if others are joining.
          </p>
        )}
      </Facet>

      <Facet title="Time" on={f.time !== null} open>
        <div className="grid grid-cols-3 gap-1.5">
          {withValue(LENGTHS, f.time).map((m) => (
            <button key={m} type="button" aria-pressed={f.time === m} onClick={() => update({ time: f.time === m ? null : m })} className={chipClass(f.time === m, counts.time.get(m) === 0)}>
              {shortMinutes(m)}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-slate">At most, by the longest time on its box.</p>
      </Facet>

      <Facet title="Weight" on={f.weightMin !== null || f.weightMax !== null} open>
        <WeightRange min={f.weightMin} max={f.weightMax} onChange={(weightMin, weightMax) => update({ weightMin, weightMax })} />
      </Facet>

      <Facet title="Playing with" on={f.with.length > 0} open>
        <p className="mb-2 text-xs text-slate">
          Only games for that many. Their own games come first, then others&apos;, each in order of what they&apos;d enjoy most together. Their faces are shown and their
          votes counted.
        </p>
        <PeopleList people={members} groups={groups} myId={myId} value={f.with} onChange={(w) => update({ with: w })} />
      </Facet>

      <Facet title="Whose games" on={f.owners.length > 0}>
        <PeopleList people={members} groups={groups} myId={myId} value={f.owners} onChange={(owners) => update({ owners })} />
      </Facet>

      <Facet title="Played" on={f.played !== null}>
        <Radios name="played" options={[{ value: null, label: "Played or not" }, ...playedOptions]} value={f.played} onChange={(played) => update({ played })} />
      </Facet>

      <Facet title="You" on={f.mine !== null}>
        <Radios name="mine" options={[{ value: null, label: "Anything" }, ...MINE.map((m) => ({ value: m, label: MINE_LABEL[m] }))]} value={f.mine} onChange={(mine: Mine | null) => update({ mine })} />
      </Facet>

      <Facet title="Votes" on={f.mustPlay || f.wanted || f.noNopes || f.shame || f.bga}>
        <div className="space-y-2 text-sm">
          <Toggle checked={f.mustPlay} onChange={(mustPlay) => update({ mustPlay })} hint="On a 🔥 must-play, the few games each person wants most">
            {f.with.length ? "One of them must play it" : "Someone must play it"}
          </Toggle>
          <Toggle checked={f.wanted} onChange={(wanted) => update({ wanted })} hint="On a want-to-play or must-play">
            {f.with.length ? "One of them wants to play it" : "Someone wants to play it"}
          </Toggle>
          <Toggle checked={f.noNopes} onChange={(noNopes) => update({ noNopes })} hint={`Nobody${f.with.length ? " playing" : ""} marked it ${SENTIMENT_LABEL.nope.label}`}>
            {f.with.length ? "None of them turned it down" : "Nobody turned it down"}
          </Toggle>
          {hasShame && (
            <Toggle checked={f.shame} onChange={(shame) => update({ shame })} hint="Owned, never played, and likely to go down well">
              Shelf of shame
            </Toggle>
          )}
          {hasBga && (
            <Toggle checked={f.bga} onChange={(bga) => update({ bga })} hint="Can be played on Board Game Arena">
              On BGA
            </Toggle>
          )}
        </div>
      </Facet>

      <Facet title="BGG rating" on={f.rating !== null}>
        <div className="flex flex-wrap gap-1.5">
          {withValue(RATINGS, f.rating).map((r) => (
            <button key={r} type="button" aria-pressed={f.rating === r} onClick={() => update({ rating: f.rating === r ? null : r })} className={chipClass(f.rating === r, counts.rating.get(r) === 0)}>
              {r}+
            </button>
          ))}
        </div>
      </Facet>

      <Facet title="Categories and mechanics" on={f.tags.length > 0}>
        <TagList tags={tags} value={f.tags} onChange={(t) => update({ tags: t })} />
      </Facet>
    </div>
  );
}

/** A section of the filters that folds away, marked when it's on */
function Facet({ title, on, open = false, children }: { title: string; on: boolean; open?: boolean; children: ReactNode }) {
  // Open to start with when it's one people use most or it's on; after that it's theirs to fold
  const [startOpen] = useState(open || on);
  return (
    <details open={startOpen} className="group py-3">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {title}
          {on && <span className="size-2 rounded-full bg-accent" role="img" aria-label="on" />}
        </span>
        <ChevronDown className="size-4 text-slate transition-transform group-open:rotate-180" />
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

function Toggle({ checked, onChange, hint, children }: { checked: boolean; onChange: (v: boolean) => void; hint?: string; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <input type="checkbox" className="mt-1 accent-felt" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {children}
        {hint && <span className="block text-xs text-slate">{hint}</span>}
      </span>
    </label>
  );
}

function Radios<T extends string>({ name, options, value, onChange }: { name: string; options: { value: T | null; label: string }[]; value: T | null; onChange: (v: T | null) => void }) {
  // The sidebar and the phone's sheet can both be on the page: each needs a group of its own
  const group = `${name}-${useId()}`;
  return (
    <div className="space-y-1.5 text-sm">
      {options.map((o) => (
        <label key={o.value ?? ""} className="flex cursor-pointer items-center gap-2">
          <input type="radio" className="accent-felt" name={group} checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

/**
 * BGG weight as a span on one track, 1 (light) to 5 (heavy), in tenths: no ranking list's split,
 * just where on BGG's scale. A handle at either end leaves that end open.
 */
function WeightRange({ min, max, onChange }: { min: number | null; max: number | null; onChange: (min: number | null, max: number | null) => void }) {
  const [lo, hi] = WEIGHT_RANGE;
  const a = min ?? lo;
  const b = max ?? hi;
  const pct = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const set = (x: number, y: number) => onChange(x <= lo ? null : x, y >= hi ? null : y);
  return (
    <div>
      <div className="tabular mb-2 flex justify-between text-sm">
        <span>{min === null && max === null ? "Any weight" : `${formatWeight(a)} to ${formatWeight(b)}`}</span>
      </div>
      <div className="range-pair relative h-6">
        <div className="absolute inset-x-2.5 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line">
          <div className="absolute inset-y-0 rounded-full bg-felt" style={{ left: `${pct(a)}%`, right: `${100 - pct(b)}%` }} />
        </div>
        <input
          type="range"
          aria-label="Lightest"
          aria-valuetext={formatWeight(a)}
          min={lo}
          max={hi}
          step={0.1}
          value={a}
          onChange={(e) => set(Math.min(Number(e.target.value), b), b)}
          // Near the heavy end the light handle goes on top, so two handles together can be pulled apart
          className={a > hi - 0.5 ? "z-10" : undefined}
        />
        <input type="range" aria-label="Heaviest" aria-valuetext={formatWeight(b)} min={lo} max={hi} step={0.1} value={b} onChange={(e) => set(a, Math.max(Number(e.target.value), a))} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-slate">
        <span>Light</span>
        <span>Heavy</span>
      </div>
    </div>
  );
}

/** People to tick, groups first; a long list shows the first few until it's opened up */
function PeopleList({ people, groups, myId, value, onChange }: { people: Member[]; groups: Group[]; myId: string; value: string[]; onChange: (v: string[]) => void }) {
  const [all, setAll] = useState(false);
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((v) => v !== id));
  // Me first, then whoever's ticked, then everyone else as listed
  const ordered = [...people.filter((p) => p.id === myId), ...people.filter((p) => p.id !== myId && value.includes(p.id)), ...people.filter((p) => p.id !== myId && !value.includes(p.id))];
  const FEW = 6;
  const listed = all ? ordered : ordered.slice(0, FEW);
  const row = "flex cursor-pointer items-center gap-2 rounded-md py-1 text-sm";
  return (
    <div>
      {groups.map((g) => (
        <label key={g.token} className={row}>
          <input type="checkbox" className="accent-felt" checked={value.includes(g.token)} onChange={(e) => toggle(g.token, e.target.checked)} />
          <span className="flex-1 truncate">{g.label}</span>
          <span className="tabular text-xs text-slate">{g.ownerIds.length}</span>
        </label>
      ))}
      {groups.length > 0 && <hr className="my-1.5 border-line" />}
      {listed.map((p) => (
        <label key={p.id} className={row}>
          <input type="checkbox" className="accent-felt" checked={value.includes(p.id)} onChange={(e) => toggle(p.id, e.target.checked)} />
          <Face src={p.image} name={p.name} color={p.color} />
          <span className="truncate">{p.id === myId ? `${p.name} (me)` : p.name}</span>
        </label>
      ))}
      {ordered.length > FEW && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1 text-xs font-medium text-accent underline-offset-4 hover:underline">
          {all ? "Show fewer" : `Show all ${ordered.length}`}
        </button>
      )}
    </div>
  );
}

/** BGG's categories and mechanics on the shelf, to tick: a game has to have every one ticked */
function TagList({ tags, value, onChange }: { tags: ReturnType<typeof shelfTags>; value: string[]; onChange: (v: string[]) => void }) {
  const [find, setFind] = useState("");
  const [all, setAll] = useState(false);
  const q = find.trim().toLowerCase();
  const toggle = (t: string, on: boolean) => onChange(on ? [...value, t] : value.filter((v) => v !== t));
  const FEW = 6;
  const group = (label: string, list: { name: string; count: number }[]) => {
    const matching = list.filter((t) => !q || t.name.toLowerCase().includes(q));
    // What's ticked stays in view
    const listed = q || all ? matching : [...matching.filter((t) => value.includes(t.name)), ...matching.filter((t) => !value.includes(t.name)).slice(0, FEW)];
    if (listed.length === 0) return null;
    return (
      <fieldset className="mt-2">
        <legend className="text-xs font-medium text-slate">{label}</legend>
        {listed.map((t) => (
          <label key={t.name} className="flex cursor-pointer items-center gap-2 py-0.5 text-sm">
            <input
              type="checkbox"
              className="accent-felt"
              checked={value.includes(t.name)}
              // As many as a link keeps
              disabled={!value.includes(t.name) && value.length >= MAX_TAGS}
              onChange={(e) => toggle(t.name, e.target.checked)}
            />
            <span className="flex-1 truncate" title={t.name}>{t.name}</span>
            <span className="tabular text-xs text-slate">{t.count}</span>
          </label>
        ))}
      </fieldset>
    );
  };
  const more = tags.categories.length + tags.mechanics.length > FEW * 2;
  return (
    <div>
      <input
        type="search"
        value={find}
        onChange={(e) => setFind(e.target.value)}
        placeholder="Find one"
        aria-label="Find a category or mechanic"
        className="w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm"
      />
      {group("Categories", tags.categories)}
      {group("Mechanics", tags.mechanics)}
      {more && !q && (
        <button type="button" onClick={() => setAll(!all)} className="mt-1.5 text-xs font-medium text-accent underline-offset-4 hover:underline">
          {all ? "Show fewer" : "Show all"}
        </button>
      )}
    </div>
  );
}

/**
 * The address is the search as it stands, so sharing it opens the same shelf for someone else.
 * A phone's share sheet where there is one (to send it straight to a chat), copying elsewhere.
 */
function ShareButton() {
  const [said, setSaid] = useState<string | null>(null);
  const flash = (text: string) => {
    setSaid(text);
    setTimeout(() => setSaid(null), 2500);
  };
  return (
    <button
      type="button"
      onClick={async () => {
        const url = window.location.href;
        if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
          try {
            await navigator.share({ title: document.title, url });
            return;
          } catch (err) {
            // Closing the share sheet isn't a failure
            if (err instanceof DOMException && err.name === "AbortError") return;
          }
        }
        try {
          await navigator.clipboard.writeText(url);
          flash("Link copied");
        } catch {
          flash("Copy it from the address bar");
        }
      }}
      title="Share a link to this search"
      className="flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-2 text-sm"
    >
      {said === "Link copied" ? <Check className="size-4 text-felt" /> : <Share2 className="size-4" />}
      <span className={clsx(!said && "sr-only sm:not-sr-only")}>{said ?? "Share"}</span>
    </button>
  );
}

/** Someone's saved searches as one-tap chips, and saving the one on screen under a name */
function SavedSearches({ saved, current, description, onApply }: { saved: Saved[]; current: string; description: string; onApply: (query: string) => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [removed, setRemoved] = useState<number[]>([]);
  const shown = saved.filter((s) => !removed.includes(s.id));
  const matching = shown.find((s) => s.query === current);
  const save = () =>
    start(async () => {
      // A name typed replaces the search saved under it; one made up from the filters never does
      const typed = name.trim().replace(/\s+/g, " ");
      const res = await saveShelfFilter(
        typed ||
          freeName(
            description.slice(0, 40).trim() || "My search",
            shown.map((s) => s.name),
          ),
        current,
      );
      if (res.ok) {
        setNaming(false);
        setName("");
        setError(null);
      } else setError(res.error);
    });

  if (shown.length === 0 && !current) return null;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {shown.length > 0 && <span className="text-xs font-medium text-slate">Saved</span>}
      {shown.map((s) => (
        <span key={s.id} className={clsx("flex items-center rounded-full border text-sm", s === matching ? "border-felt bg-felt text-felt-ink" : "border-line bg-card")}>
          <button type="button" aria-pressed={s === matching} onClick={() => onApply(s.query)} className="max-w-56 truncate py-1 pr-1 pl-3" title={s.name}>
            {s.name}
          </button>
          <button
            type="button"
            aria-label={`Delete saved search ${s.name}`}
            title="Delete"
            onClick={() => {
              setRemoved([...removed, s.id]);
              start(async () => {
                const res = await deleteShelfFilter(s.id);
                if (!res.ok) setRemoved((r) => r.filter((id) => id !== s.id));
              });
            }}
            className="rounded-full p-1 pr-2 opacity-60 hover:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      {current && !matching && !naming && (
        <button type="button" onClick={() => setNaming(true)} className="flex items-center gap-1.5 rounded-full border border-dashed border-ink/30 px-3 py-1 text-sm text-slate hover:border-ink/60 hover:text-ink">
          <Bookmark className="size-3.5" />
          Save this search
        </button>
      )}
      {naming && (
        <form
          className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder={description.slice(0, 40) || "Name it"}
            aria-label="Name for this search"
            className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-sm sm:w-64 sm:flex-none"
          />
          <button type="submit" disabled={pending} className={buttonClass("primary", "px-3 py-1.5")}>
            Save
          </button>
          <button type="button" onClick={() => { setNaming(false); setError(null); }} className={buttonClass("ghost", "px-2 py-1.5")}>
            Cancel
          </button>
          {error && <span className="basis-full text-sm text-meeple-red" role="alert">{error}</span>}
        </form>
      )}
    </div>
  );
}

/**
 * How the group feels about a game: everyone's faces, most liked first, so they read as a tally.
 * Their own BGG ratings, when the group shows those, are in each face's hover: beside every face
 * they made the shelf too busy to scan (a game's page shows them in full).
 */
function GroupFaces({ sentiments, memberById, showBgg }: { sentiments: ShelfGame["sentiments"]; memberById: Map<string, Member>; showBgg: boolean }) {
  return [...sentiments]
    .sort((a, b) => SENTIMENT_SCORE[b.sentiment] - SENTIMENT_SCORE[a.sentiment])
    .map((s) => {
      const bgg = showBgg && s.bgg !== null ? formatBggRating(s.bgg) : null;
      return (
        <span key={s.userId} title={`${memberById.get(s.userId)?.name}: ${SENTIMENT_LABEL[s.sentiment].label}${bgg ? `, ${bgg} on BGG` : ""}`}>
          {SENTIMENT_LABEL[s.sentiment].emoji}
        </span>
      );
    });
}

function ShelfTable({
  games,
  memberById,
  chances,
  chanceLabel,
  linkable,
  showBgg,
  playing,
  addedOn,
  othersFrom,
}: {
  games: ShelfGame[];
  memberById: Map<string, Member>;
  chances: Map<number, number | null> | null;
  chanceLabel: string;
  linkable: Set<string>;
  showBgg: boolean;
  /** Who's playing, whose say is shown; null for everyone's */
  playing: Set<string> | null;
  /** The day each game new on the shelf joined it */
  addedOn: Map<number, string>;
  /** Where the games nobody playing owns start, to head them; -1 for nowhere */
  othersFrom: number;
}) {
  const th = "px-2 py-2 text-left text-xs font-medium text-slate";
  const none = <span className="text-slate/60">–</span>;
  const counts = (id: string) => !playing || playing.has(id);
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-card">
      <table className="w-full min-w-[48rem] text-sm">
        <thead className="border-b border-line">
          <tr>
            <th className={clsx(th, "pl-3")}>Game</th>
            <th className={th}>Players</th>
            <th className={th}>Time</th>
            <th className={clsx(th, "text-right")} title="BGG weight, 1 (light) to 5 (heavy)">Weight</th>
            <th className={clsx(th, "text-right")} title="BGG's average rating">BGG</th>
            <th className={clsx(th, "pl-4")}>Last played</th>
            <th className={th}>Owners</th>
            <th className={clsx(th, "pr-3")} title={playing ? "What the people playing think and want to play" : "What everyone thinks and wants to play"}>
              Votes
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {games.map((g, i) => {
            const owners = g.ownerIds.flatMap((id) => memberById.get(id) ?? []);
            const chance = chances?.get(g.id);
            const mustPlay = g.mustPlay.filter(counts);
            const wantToPlay = g.wantToPlay.filter(counts);
            return (
              <Fragment key={g.id}>
              {i === othersFrom && (
                <tr>
                  <th colSpan={8} scope="rowgroup" className="bg-table px-3 py-2 text-left text-xs font-semibold text-slate">
                    {OTHERS_HEADING}
                  </th>
                </tr>
              )}
              <tr className="hover:bg-felt-soft/50">
                <td className="py-1.5 pr-2 pl-3">
                  <Link href={`/games/${g.id}`} className="flex items-center gap-2.5 hover:underline">
                    <GameCover src={g.thumbnail} name={g.name} size="sm" />
                    <span className="min-w-0">
                      <span className="block max-w-72 truncate font-medium" title={g.name}>{g.name}</span>
                      {(g.year || addedOn.has(g.id)) && (
                        <span className="flex items-center gap-1.5 text-xs text-slate">
                          {g.year && <span className="tabular">{g.year}</span>}
                          {addedOn.has(g.id) && <NewTag date={addedOn.get(g.id)!} />}
                        </span>
                      )}
                    </span>
                  </Link>
                </td>
                <td className="tabular px-2 whitespace-nowrap">
                  {playerRange(g.minPlayers, g.maxPlayers) ?? none}
                  {g.bestPlayers?.length ? <span className="text-xs text-slate"> · {bestAt(g.bestPlayers)}</span> : null}
                </td>
                <td className="tabular px-2 whitespace-nowrap">{playtime(g.minPlaytime, g.maxPlaytime) ?? none}</td>
                <td className="tabular px-2 text-right">{g.weight ? g.weight.toFixed(1) : none}</td>
                <td className="tabular px-2 text-right">{g.bggRating ? g.bggRating.toFixed(1) : none}</td>
                <td className="tabular py-1.5 pr-2 pl-4 whitespace-nowrap">
                  {g.lastPlayed ? (
                    <>
                      {formatDate(g.lastPlayed, { month: "short", year: "numeric" })}
                      <span className="text-xs text-slate"> · {g.plays}×</span>
                    </>
                  ) : (
                    <span className="text-slate/60">never</span>
                  )}
                  {chance != null && <span className="block text-xs font-semibold text-accent">{Math.round(chance * 100)}% {chanceLabel}</span>}
                </td>
                <td className="px-2">
                  <span className="flex gap-1">
                    {owners.map((p) =>
                      linkable.has(p.id) ? (
                        <Link key={p.id} href={`/people/${p.id}`} title={p.name} aria-label={p.name} className="rounded-full hover:ring-2 hover:ring-felt">
                          <Face src={p.image} name={p.name} color={p.color} className="block" />
                        </Link>
                      ) : (
                        <span key={p.id} role="img" title={p.name} aria-label={p.name}>
                          <Face src={p.image} name={p.name} color={p.color} className="block" />
                        </span>
                      ),
                    )}
                  </span>
                </td>
                <td className="pr-3 pl-2 whitespace-nowrap">
                  <GroupFaces sentiments={g.sentiments.filter((s) => counts(s.userId))} memberById={memberById} showBgg={showBgg} />
                  {mustPlay.length > 0 && (
                    <span className="ml-1.5 text-xs" title={`Must play: ${mustPlay.map((id) => memberById.get(id)?.name).join(", ")}`}>
                      🔥{mustPlay.length}
                    </span>
                  )}
                  {wantToPlay.length > 0 && (
                    <span className="ml-1.5 text-xs text-slate" title={`Want to play: ${wantToPlay.map((id) => memberById.get(id)?.name).join(", ")}`}>
                      +{wantToPlay.length} want
                    </span>
                  )}
                </td>
              </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** A game new on the shelf, saying when it joined when pointed at */
function NewTag({ date, className }: { date: string; className?: string }) {
  const on = formatDate(date, { month: "short", day: "numeric" });
  return (
    <span title={`New to the shelf ${on}`} className={clsx("rounded-full bg-accent px-1.5 py-px text-xs font-semibold text-card", className)}>
      New<span className="sr-only"> to the shelf {on}</span>
    </span>
  );
}

/** Who owns a game, on its card: their faces, three at most */
function Owners({ people }: { people: Member[] }) {
  return <Faces people={people} max={3} label={`Owned by ${people.map((p) => p.name).join(", ")}`} />;
}
