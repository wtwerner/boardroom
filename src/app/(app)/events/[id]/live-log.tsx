"use client";

import { useDeferredValue, useState, useTransition } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowDown, ArrowUp, Plus, Search } from "lucide-react";
import type { MeepleColor, Night, Outcome, Sentiment } from "@/db/enums";
import { type ActionResult, endNight, logPlay, movePlay } from "@/app/actions";
import { BggMatches } from "@/components/bgg-search";
import { Face, GameCover, buttonClass } from "@/components/ui";
import { RateFaces } from "@/components/rate-faces";
import { WhoWon } from "@/components/who-won";
import { DeletePlayButton } from "../delete-play-button";
import { type Guest, type PlayerOption, WhoPlayed } from "../log-play-form";
import { EditPlayButton, PlayEditorProvider } from "../play-editor";
import { withYear } from "@/lib/text";

export type LoggedPlay = {
  id: number;
  /** The table it was played at, for an event with tables */
  tableId: number | null;
  gameId: number | null;
  name: string;
  thumbnail: string | null;
  playedOn: string;
  location: string | null;
  notes: string | null;
  source: "discord" | "manual";
  sourceRef: string | null;
  /** Who logged it on the site, if anyone: a casual account changes only its own */
  createdBy: string | null;
  /** How it ended, when the group tracks who won */
  outcome: Outcome | null;
  players: { playerId: number; name: string; color: MeepleColor | null; won: boolean }[];
};

/** A table to log for: what it's called here, its game, and who's sitting at it */
export type LogTable = {
  id: number;
  /** Its game, or whose it is: "Brass: Birmingham", "Sam's table" */
  label: string;
  /** Where a play was, in a sentence: "At the Brass: Birmingham table" */
  at: string;
  gameId: number | null;
  playerIds: number[];
};

/** How many of the shelf's games show as someone types, before BGG's */
const SHOWN = 6;

/**
 * What was played on a night, logged as it's played: tap a game's box when it's on the table and
 * it's logged at once, for whoever's playing, at the end of the night's list (and its log post in
 * Discord). Everyone with the page open sees it, since the page refreshes when a night's plays
 * change. The order can be fixed with the arrows, a game's players with its pencil, and anyone
 * who played a game says how it was with a face. A group that tracks who won says so under each game.
 */
export function LiveLog({
  nightId,
  night,
  playedOn,
  location,
  plays,
  planned,
  games,
  players,
  seated: firstSeated,
  canPost,
  nightNames,
  postLabel,
  canEnd,
  demo,
  collapsed,
  limited = false,
  meId,
  myPlayerId,
  myFaces,
  canSearchBgg = false,
  tables = [],
  startTable = null,
  trackWins = false,
}: {
  nightId: number;
  night: Night;
  playedOn: string;
  location: string | null;
  plays: LoggedPlay[];
  /** The games planned or brought that aren't logged yet, to tap, with where each stands ("Locked in", "Sam's bringing it") */
  planned: { id: number; name: string; thumbnail: string | null; note: string | null }[];
  games: { id: number; name: string; year: number | null }[];
  players: PlayerOption[];
  /** Who's playing to start with: the last game's table, or who said they were going */
  seated: number[];
  canPost: Partial<Record<Night, boolean>>;
  nightNames: Record<Night, string>;
  /** Where its log post goes, for the checkbox */
  postLabel: string;
  /** It's on, with something logged: it can be ended */
  canEnd: boolean;
  /** On the demo, which everyone shares, the night can't be ended */
  demo: boolean;
  /** Over and logged: logging more is tucked away */
  collapsed: boolean;
  /** A casual account logs and reorders, and edits or deletes only the plays it logged */
  limited?: boolean;
  meId: string;
  /** So the games I played ask how they were */
  myPlayerId: number | null;
  /** My face for each game played, by game */
  myFaces: Record<number, Sentiment | null>;
  /** BGG can be searched (there's an API token), for a game someone brought that isn't listed */
  canSearchBgg?: boolean;
  /** The event's tables, to log what each played; none for an event planned as one table */
  tables?: LogTable[];
  /** The table logging starts at: mine that's on now */
  startTable?: number | null;
  /** The group says who won each game (TRACK_WINS) */
  trackWins?: boolean;
}) {
  const [tableId, setTableId] = useState<number | null>(startTable);
  const [seated, setSeated] = useState<Set<number>>(() => new Set(firstSeated));
  const [guests, setGuests] = useState<Guest[]>([]);
  const [post, setPost] = useState(true);
  const [status, setStatus] = useState<ActionResult | null>(null);
  const [logging, setLogging] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState("");
  const [pending, start] = useTransition();
  const table = new Set(plays.flatMap((p) => p.players.map((s) => s.playerId)));
  const playing = seated.size + guests.length;

  const q = useDeferredValue(query.trim().toLowerCase());
  const plannedIds = new Set(planned.map((g) => g.id));
  const matches = q ? games.filter((g) => !plannedIds.has(g.id) && g.name.toLowerCase().includes(q)).slice(0, SHOWN) : [];

  const atTable = tables.find((t) => t.id === tableId);
  // Its game first among the ones to tap
  const tiles = atTable?.gameId ? [...planned].sort((a, b) => Number(b.id === atTable.gameId) - Number(a.id === atTable.gameId)) : planned;
  const pickTable = (t: LogTable | undefined) => {
    setTableId(t?.id ?? null);
    if (t) setSeated(new Set(t.playerIds));
    setGuests([]);
  };

  const log = (gameId: number) => {
    if (playing === 0) return setStatus({ ok: false, error: "Pick who's playing first." });
    const form = new FormData();
    if (atTable) form.set("table", String(atTable.id));
    form.append("game", String(gameId));
    form.set("playedOn", playedOn);
    form.set("night", night);
    for (const id of seated) form.append("players", String(id));
    for (const g of guests) form.append(g.isNew ? "newGuests" : "guests", g.name);
    if (location) form.set("location", location);
    if (post && canPost[night]) form.set("postToDiscord", "on");
    // The night's list shows what's logged already, so there's no need to check Discord first
    form.set("allowDuplicate", "1");
    setLogging((s) => new Set([...s, gameId]));
    setQuery("");
    start(async () => {
      const res = await logPlay(null, form);
      setStatus(res);
      // Someone new is a player now: seat them as one, so the next game doesn't make them again
      if (res.ok && res.playerIds?.length) {
        setSeated((s) => new Set([...s, ...res.playerIds!]));
        setGuests((gs) => gs.filter((g) => !g.isNew));
      }
      setLogging((s) => new Set([...s].filter((id) => id !== gameId)));
    });
  };

  const ticking = (
    <div className="space-y-5">
      <div>
        <h3 className="font-wide text-base">{plays.length ? "What are you playing next?" : "What are you playing?"}</h3>
        <p className="text-sm text-slate">Tap it when it starts. It&apos;s logged right away, and everyone sees it here.</p>
      </div>

      {tables.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Which table?</legend>
          <div className="flex flex-wrap gap-1.5">
            {tables.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={t.id === tableId}
                onClick={() => pickTable(t)}
                className={clsx("rounded-full border px-3 py-1.5 text-sm", t.id === tableId ? "border-ink/80 bg-felt text-felt-ink shadow-token" : "border-line bg-card")}
              >
                {t.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {tiles.length > 0 && (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {tiles.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                disabled={logging.has(g.id)}
                onClick={() => log(g.id)}
                aria-label={`Log ${g.name}`}
                className="group relative block w-full text-left"
              >
                <span className="relative block transition-transform group-active:scale-95">
                  <GameCover src={g.thumbnail} name={g.name} size="fluid" sizes="(min-width: 1024px) 12vw, 30vw" className={clsx(logging.has(g.id) && "opacity-50")} />
                  <span className="absolute right-1.5 bottom-1.5 grid size-7 place-items-center rounded-full bg-felt text-felt-ink shadow-token" aria-hidden>
                    <Plus className={clsx("size-4", logging.has(g.id) && "animate-spin")} strokeWidth={2.5} />
                  </span>
                </span>
                <span className="mt-1.5 block truncate text-sm font-semibold">{logging.has(g.id) ? "Logging…" : g.name}</span>
                {g.note && <span className="block truncate text-xs text-slate">{g.note}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-3">
        <label className="relative block">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={planned.length ? "Something else? Search the shelf" : "Search the shelf"}
            aria-label="Search for the game"
            className="w-full rounded-lg border border-line bg-table py-2.5 pr-3 pl-9 text-base sm:text-sm"
          />
        </label>
        {matches.length > 0 && (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {matches.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => log(g.id)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-felt-soft">
                  <Plus className="size-4 text-accent" aria-hidden />
                  <span className="flex-1 font-medium">{withYear(g)}</span>
                  <span className="text-xs text-slate">Log it</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {q && matches.length === 0 && !canSearchBgg && <p className="text-sm text-slate">Nothing on the shelf by that name.</p>}
        {canSearchBgg && <BggMatches query={query} onPick={(g) => log(g.id)} shownAbove={new Set(matches.map((g) => g.id))} pickLabel="Log it" />}
      </div>

      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">
          Who&apos;s playing <span className="font-normal text-slate">· {playing}</span>
        </legend>
        <WhoPlayed players={players} seated={seated} onSeated={setSeated} guests={guests} onGuests={setGuests} />
      </fieldset>

      {canPost[night] && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={post} onChange={(e) => setPost(e.target.checked)} className="size-4 accent-[var(--felt)]" />
          {postLabel}
        </label>
      )}

      {status && (
        <p role="status" className={status.ok ? "text-sm text-slate" : "text-sm text-meeple-red"}>
          {status.ok ? status.message : status.error}
        </p>
      )}

      {canEnd && demo && (
        <p className="border-t border-line pt-4 text-sm text-slate">On your own group&apos;s site, &ldquo;That&apos;s everything&rdquo; ends the event here. It stays on in the demo for the next person.</p>
      )}
      {canEnd && !demo && (
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <button type="button" disabled={pending} onClick={() => start(async () => setStatus(await endNight(nightId)))} className={buttonClass("secondary")}>
            That&apos;s everything
          </button>
          <span className="text-sm text-slate">Ends it now, rather than 12 hours after it started.</span>
        </div>
      )}
    </div>
  );

  return (
    <PlayEditorProvider games={games} players={players} canPost={canPost} nightNames={nightNames} canSearchBgg={canSearchBgg} trackWins={trackWins}>
      {plays.length > 0 && (
        <ol className="mb-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
          {plays.map((p, i) => {
            const mine = myPlayerId !== null && p.players.some((s) => s.playerId === myPlayerId);
            // Where it was played, when that isn't the table's own game
            const at = tables.length > 1 ? tables.find((t) => t.id === p.tableId && t.gameId !== p.gameId) : undefined;
            return (
              <li key={p.id} className="group flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
                <span className="flex min-w-0 flex-1 basis-56 items-center gap-3">
                  <span className="w-4 shrink-0 text-center text-sm text-slate tabular-nums">{i + 1}</span>
                  <GameCover src={p.thumbnail} name={p.name} size={collapsed ? "md" : "sm"} />
                  <span className="min-w-0 flex-1">
                    {p.gameId ? (
                      <Link href={`/games/${p.gameId}`} className="block truncate font-semibold hover:underline">
                        {p.name}
                      </Link>
                    ) : (
                      <span className="block truncate font-semibold">{p.name}</span>
                    )}
                    {at && <span className="block truncate text-xs text-slate">{at.at}</span>}
                    {/* Its players, when they aren't everyone who played that day */}
                    {p.players.length !== table.size ? (
                      <span className="mt-1 flex items-center gap-1.5 text-sm text-slate" title={p.players.map((s) => s.name).join(", ")}>
                        <span className="flex -space-x-1">
                          {p.players.map((s) => (
                            <Face key={s.playerId} src={null} name={s.name} color={s.color} className="size-5 ring-2 ring-card" />
                          ))}
                        </span>
                        <span className="truncate">{p.players.map((s) => s.name).join(", ")}</span>
                      </span>
                    ) : (
                      <span className="block text-sm text-slate">Everyone</span>
                    )}
                    {trackWins && (
                      <WhoWon
                        playId={p.id}
                        game={p.name}
                        seats={p.players.map((s) => ({ key: String(s.playerId), name: s.name, color: s.color }))}
                        result={{ outcome: p.outcome, winners: p.players.filter((s) => s.won).map((s) => String(s.playerId)) }}
                        canChange
                      />
                    )}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:justify-between max-sm:pl-7">
                  {mine && p.gameId ? <RateFaces gameId={p.gameId} name={p.name} sentiment={myFaces[p.gameId] ?? null} /> : <span />}
                  <span className="flex items-center">
                    {plays.length > 1 && (
                      <>
                        <MoveButton label={`Move ${p.name} up`} disabled={i === 0} onClick={() => start(async () => void (await movePlay(p.id, -1)))}>
                          <ArrowUp className="size-4" />
                        </MoveButton>
                        <MoveButton label={`Move ${p.name} down`} disabled={i === plays.length - 1} onClick={() => start(async () => void (await movePlay(p.id, 1)))}>
                          <ArrowDown className="size-4" />
                        </MoveButton>
                      </>
                    )}
                    {(!limited || p.createdBy === meId) && (
                      <>
                        <EditPlayButton
                          play={{
                            playId: p.id,
                            name: p.name,
                            gameId: p.gameId,
                            playedOn: p.playedOn,
                            location: p.location,
                            notes: p.notes,
                            playerIds: p.players.map((s) => s.playerId),
                            outcome: p.outcome,
                            winnerIds: p.players.filter((s) => s.won).map((s) => s.playerId),
                            night,
                            discord: p.source === "manual" ? (p.sourceRef ? "app-post" : "none") : "hand-post",
                          }}
                        />
                        <DeletePlayButton id={p.id} name={p.name} postedByApp={p.source === "manual" && Boolean(p.sourceRef)} />
                      </>
                    )}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {collapsed ? (
        <details id="log" className="group/log scroll-mt-6 rounded-xl border border-line bg-card">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold marker:hidden">
            <span className="group-open/log:hidden">+ Log another game from this day</span>
            <span className="hidden group-open/log:inline">Log another game from this day</span>
          </summary>
          <div className="border-t border-line p-4">{ticking}</div>
        </details>
      ) : (
        <div id="log" className="scroll-mt-6 rounded-xl border border-line bg-card p-4 sm:p-5">
          {ticking}
        </div>
      )}
    </PlayEditorProvider>
  );
}

function MoveButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="rounded-md p-1.5 text-slate hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}
