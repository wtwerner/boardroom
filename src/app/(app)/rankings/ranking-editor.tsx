"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState, useTransition } from "react";
import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, X } from "lucide-react";
import clsx from "clsx";
import { saveRanking } from "@/app/actions";
import { GameCover, TextLink, buttonClass } from "@/components/ui";
import type { Tier } from "@/db/enums";
import { CLEAR_BGG_GAP, type Placement, type Placing, answer, compareIndex, settleClearCalls, startPlacement } from "@/lib/ranking";

type Game = { id: number; name: string; thumbnail: string | null; image: string | null; plays: number; bggRating: number | null };

/**
 * Your ranking of every game you've played with the group. New games are placed
 * with a few "which would you rather play?" questions (a binary search through the
 * list); drag to fine-tune. Your own BGG ratings can answer the clear calls, once you say so.
 */
export function RankingEditor({
  tier,
  games,
  initial,
  groupRank = {},
  replay = null,
  active = true,
  onActivate,
  onEmpty,
}: {
  tier: Tier;
  games: Game[];
  initial: number[];
  /** Where the group's list puts each game, to show beside yours */
  groupRank?: Record<number, number>;
  /** Ranking it all again from scratch, once there's enough to rank */
  replay?: string | null;
  /** This list asks its questions now; another list's turn otherwise (MyRankings) */
  active?: boolean;
  /** Asks for this list's turn */
  onActivate?: () => void;
  /** Its last new game is placed */
  onEmpty?: () => void;
}) {
  const byId = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const [{ ids, queue, placement }, setPlacing] = useState<Placing>(() => {
    const ids = initial.filter((id) => byId.has(id));
    // Most-played first: the games you know best are the easiest to place
    return { ids, queue: games.filter((g) => !initial.includes(g.id)).map((g) => g.id), placement: startPlacement(ids.length) };
  });
  const [useBgg, setUseBgg] = useState(false);
  const [settled, setSettled] = useState(0);
  const [saving, start] = useTransition();
  const rating = (id: number) => byId.get(id)?.bggRating;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const save = (list: number[]) => start(() => saveRanking(tier, list));

  /** Where things go next, after BGG ratings answer what they can (when on); the list is saved whenever it changes. */
  const advance = (next: Placing, bgg = useBgg) => {
    const s = bgg ? settleClearCalls(next, rating) : { ...next, answered: 0 };
    if (s.ids !== ids) save(s.ids);
    setPlacing({ ids: s.ids, queue: s.queue, placement: s.placement });
    if (s.answered) setSettled((n) => n + s.answered);
  };

  const placing = queue.length ? byId.get(queue[0]) : undefined;
  const mid = compareIndex(placement);

  /** Moves the placement on; once its spot is found the game is inserted and the next one starts. */
  const step = (next: Placement) => {
    if (compareIndex(next) !== null || !placing) return advance({ ids, queue, placement: next });
    const list = [...ids.slice(0, next.lo), placing.id, ...ids.slice(next.lo)];
    advance({ ids: list, queue: queue.slice(1), placement: startPlacement(list.length) });
  };

  // Starting from nothing: the first question is between two of your own games
  const seeding = ids.length === 0 && queue.length > 0;
  const rival = seeding ? byId.get(queue[1]) : mid !== null ? byId.get(ids[mid]) : undefined;
  const choose = (prefersNew: boolean | "same") => {
    if (!seeding) return step(answer(placement, prefersNew));
    const [a, b] = queue;
    const first = b === undefined ? [a] : prefersNew === false ? [b, a] : [a, b];
    advance({ ids: first, queue: queue.slice(first.length), placement: startPlacement(first.length) });
  };

  const skip = () => advance({ ids, queue: [...queue.slice(1), queue[0]], placement: startPlacement(ids.length) });

  // Not through advance: a game you just took out shouldn't be put straight back by its BGG rating
  const remove = (id: number) => {
    const list = ids.filter((x) => x !== id);
    save(list);
    // Back in the queue, so it can be placed again
    setPlacing({ ids: list, queue: byId.get(id)?.plays ? [...queue, id] : queue, placement: startPlacement(list.length) });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const list = arrayMove(ids, ids.indexOf(Number(active.id)), ids.indexOf(Number(over.id)));
    save(list);
    setPlacing({ ids: list, queue, placement });
  };

  const turnOnBgg = () => {
    setUseBgg(true);
    advance({ ids, queue, placement }, true);
  };
  // Worth offering when a game waiting has a BGG rating, and the list or the queue has another to compare it with
  const bggCanHelp = !useBgg && queue.some((id) => rating(id) != null) && [...ids, ...queue].filter((id) => rating(id) != null).length >= 2;

  const asking = active && placing && (seeding || mid !== null);
  // Once this list's new games are all placed, the next list can take its turn
  const left = queue.length;
  useEffect(() => {
    if (left === 0) onEmpty?.();
  }, [left, onEmpty]);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-3 lg:sticky lg:top-6">
        {asking ? (
          <section aria-labelledby={`place-title-${tier}`} className="rounded-xl border border-ink/70 bg-card p-4 shadow-token sm:p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id={`place-title-${tier}`} className="font-wide text-lg">
                Which would you rather play?
              </h2>
              <span className="tabular shrink-0 text-sm text-slate">{queue.length} to place</span>
            </div>
            <p className="mt-1 text-sm text-slate">
              {rival ? (
                <>
                  Placing <strong className="font-semibold text-ink">{placing.name}</strong>. A few of these and it slots into your list.
                </>
              ) : (
                "Tap it to start your ranking."
              )}
            </p>
            <div className="relative mt-4 grid grid-cols-2 gap-3">
              {[placing, rival].filter((g) => g !== undefined).map((g, i) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => choose(i === 0)}
                  className="group rounded-xl border border-line p-2 text-left transition hover:border-ink/60 hover:shadow-token active:translate-y-0.5"
                >
                  <GameCover src={g.thumbnail} image={g.image} name={g.name} size="fluid" sizes="(min-width: 1024px) 20vw, 45vw" />
                  <span className="mt-2 line-clamp-2 block font-semibold group-hover:underline">{g.name}</span>
                  <span className="block text-sm text-slate">{i === 0 || seeding ? `played ${g.plays}×` : `your #${mid! + 1}`}</span>
                </button>
              ))}
              {rival && (
                <span aria-hidden className="font-display absolute top-[38%] left-1/2 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-ink/70 bg-card text-sm shadow-token">
                  or
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => choose("same")} className={buttonClass("secondary", "py-1.5")}>
                About the same
              </button>
              <button type="button" onClick={skip} className={buttonClass("ghost", "py-1.5")}>
                Skip for now
              </button>
            </div>
            {bggCanHelp && (
              <button type="button" onClick={turnOnBgg} className="mt-3 text-sm font-medium text-accent underline-offset-4 hover:underline">
                Let my BGG ratings answer the clear ones
              </button>
            )}
            {useBgg && (
              <p className="mt-3 text-sm text-slate">
                Games {CLEAR_BGG_GAP} or more points apart in your BGG ratings are placed without asking.{" "}
                <button type="button" onClick={() => setUseBgg(false)} className="text-accent underline-offset-4 hover:underline">
                  Ask me every one
                </button>
              </p>
            )}
          </section>
        ) : placing ? (
          <section className="rounded-xl border border-dashed border-line bg-card p-4 text-sm sm:p-5">
            <h2 className="font-semibold">
              {queue.length} new to place here after the other list
            </h2>
            <p className="mt-1 text-slate">Each question compares two games from the same list, so these wait their turn.</p>
            {onActivate && (
              <button type="button" onClick={onActivate} className={buttonClass("secondary", "mt-3 py-1.5")}>
                Place them now
              </button>
            )}
          </section>
        ) : (
          ids.length > 0 && (
            <section className="rounded-xl border border-line bg-card p-4 text-sm sm:p-5">
              <h2 className="font-semibold">Everything&apos;s placed</h2>
              <p className="mt-1 text-slate">Every one you&apos;ve played with the group is in this list. Drag to fine-tune it, or take one out with its ×.</p>
              {replay && (
                <p className="mt-3">
                  Tastes moved on? <TextLink href={replay}>Replay this or that</TextLink> ranks them all again from scratch, and nothing changes until you save.
                </p>
              )}
            </section>
          )
        )}
        {settled > 0 && (
          <p className="text-sm text-slate" role="status">
            Your BGG ratings answered {settled === 1 ? "1 question" : `${settled} questions`}. Drag anything that landed wrong.
          </p>
        )}
      </div>

      <section aria-labelledby={`your-list-${tier}`} className="min-w-0">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h3 id={`your-list-${tier}`} className="text-sm font-semibold text-slate">
            Your list
          </h3>
          <span className="text-sm text-slate" role="status">
            {saving ? "Saving…" : ids.length ? "Saved" : ""}
          </span>
        </div>
        {ids.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-slate">
            {asking ? "Answer the question and your list starts here." : "Games you play with the group show up here to rank."}
          </p>
        ) : (
          <DndContext id={`ranking-${tier}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <ol className="space-y-1.5" aria-label="Your ranking">
                {ids.map((id, i) => (
                  <Fragment key={id}>
                    {i === 10 && (
                      <li aria-hidden className="flex items-center gap-2 py-1 text-xs text-slate">
                        <span className="h-px flex-1 bg-line" /> Your top 10 is above <span className="h-px flex-1 bg-line" />
                      </li>
                    )}
                    <RankedItem game={byId.get(id)!} position={i + 1} group={groupRank[id]} onRemove={() => remove(id)} />
                  </Fragment>
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        )}
      </section>
    </div>
  );
}

function RankedItem({ game, position, group, onRemove }: { game: Game; position: number; group: number | undefined; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: game.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={clsx(
        "flex items-center gap-3 rounded-lg border bg-card py-1.5 pr-2 pl-1",
        isDragging ? "relative z-10 border-ink/80 shadow-token" : "border-line",
      )}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded p-1 text-slate active:cursor-grabbing"
        aria-label={`Move ${game.name}, currently #${position}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <span className="font-display tabular w-7 text-right text-lg text-accent">{position}</span>
      <GameCover src={game.thumbnail} name={game.name} size="sm" />
      <span className="min-w-0 flex-1">
        <Link href={`/games/${game.id}`} className="block truncate font-medium hover:underline">
          {game.name}
        </Link>
        {/* Phones: under the name, which needs the width */}
        {group !== undefined && <span className="tabular block text-xs text-slate sm:hidden">Group&apos;s #{group}</span>}
      </span>
      {group !== undefined && (
        <span className="tabular shrink-0 rounded-full bg-felt-soft px-2 py-0.5 text-xs text-slate max-sm:hidden" title={`The group's list has it at #${group}`}>
          Group&apos;s #{group}
        </span>
      )}
      <button type="button" onClick={onRemove} aria-label={`Take ${game.name} out of your ranking`} className="rounded p-1.5 text-slate hover:text-meeple-red">
        <X className="size-4" />
      </button>
    </li>
  );
}

type List = { tier: Tier; label: string; caption: string; games: Game[]; initial: number[]; groupRank: Record<number, number>; replay: string | null };

/**
 * Both of your lists on one page, heavy and light. Only one asks its "this or that?" questions at
 * a time: the one you came for (`first`), then the other once it's done; either can take its turn.
 */
export function MyRankings({ lists, first }: { lists: List[]; first: Tier }) {
  const waiting = (l: List) => l.games.some((g) => !l.initial.includes(g.id));
  const [active, setActive] = useState<Tier | null>(() => lists.find((l) => l.tier === first && waiting(l))?.tier ?? lists.find(waiting)?.tier ?? null);
  const next = useCallback(
    (done: Tier) => setActive((now) => (now === done ? (lists.find((l) => l.tier !== done && waiting(l))?.tier ?? null) : now)),
    // The lists are fixed for the page; only the turn moves
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return (
    <div className="space-y-12">
      {lists.map((l) => (
        <section key={l.tier} id={l.tier} aria-labelledby={`${l.tier}-title`} className="scroll-mt-6">
          <div className="mb-4 flex flex-wrap items-baseline gap-x-3">
            <h2 id={`${l.tier}-title`} className="font-display text-2xl">
              {l.label}
            </h2>
            <span className="text-sm text-slate">{l.caption}</span>
          </div>
          <RankingEditor
            tier={l.tier}
            games={l.games}
            initial={l.initial}
            groupRank={l.groupRank}
            replay={l.replay}
            active={active === l.tier}
            onActivate={() => setActive(l.tier)}
            onEmpty={() => next(l.tier)}
          />
        </section>
      ))}
    </div>
  );
}
