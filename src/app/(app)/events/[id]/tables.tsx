"use client";

import Link from "next/link";
import { type ReactNode, useRef, useState, useTransition } from "react";
import clsx from "clsx";
import { Check, Crown, Pencil, Plus, Trash2 } from "lucide-react";
import type { MeepleColor } from "@/db/enums";
import type { EventTable } from "@/lib/events";
import { type ActionResult, addTable, hostTable, leaveTable, removeTable, sitAtTable, updateTable } from "@/app/actions";
import type { BggPick } from "@/components/bgg-search";
import { ActionMenu } from "@/components/menu";
import { Sheet, SheetButton } from "@/components/sheet";
import { Face, GameCover, buttonClass, playerRange, playtime } from "@/components/ui";
import { GameField } from "../game-field";
import { andList } from "@/lib/text";

export type TableView = EventTable & {
  /** Its start ("4:00 PM") when the event's tables don't all start with it */
  timeLabel: string | null;
  /** The tables I'm at that sitting here would take me from, by name */
  leaves: string[];
  /** I can change it or take it away: I run it or added it, or I'm a member */
  canChange: boolean;
  /** Who sitting there has played its game most, when they could teach it */
  knows: { name: string; plays: number } | null;
  /** Who sitting there has never played it */
  newTo: string[];
  /** It starts before I get there, or after I've gone, by the times I gave */
  misses: "before" | "after" | null;
};

type Person = { image: string | null; color: MeepleColor | null };
type PickerGame = { id: number; name: string; year: number | null };

/** What adding or changing a table needs from the page */
export type TableFormProps = {
  nightId: number;
  games: PickerGame[];
  canSearchBgg: boolean;
  /** The event's start ("19:00"), the time a table starts unless it's given another */
  eventTime: string;
};

/**
 * An event's tables, in the order they're on: what each is playing, when, who's hosting it, and
 * who's sitting there, with a button to sit down (or wait for a seat, or move from a table on at the
 * same time). Only an event with tables shows this; one without is planned as one table.
 */
export function Tables({
  tables,
  myPlayerId,
  people,
  canAdd,
  form,
  suggest,
}: {
  tables: TableView[];
  myPlayerId: number | null;
  /** Faces, by player */
  people: Record<number, Person>;
  /** I'm going (or a member), so I can add one */
  canAdd: boolean;
  form: TableFormProps;
  /** Suggested tables for the people not at one yet */
  suggest?: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <ol className="space-y-2">
        {tables.map((t) => (
          <TableRow key={t.id} t={t} myPlayerId={myPlayerId} people={people} form={form} />
        ))}
      </ol>
      {(canAdd || suggest) && (
        <div className="flex flex-wrap gap-2">
          {canAdd && <AddTable form={form} className={buttonClass("secondary")} />}
          {suggest}
        </div>
      )}
    </div>
  );
}

/** The button that opens the form for a new table, with a game already picked when it's given one */
export function AddTable({ form, game, label = "Add a table", className }: { form: TableFormProps; game?: PickerGame; label?: ReactNode; className?: string }) {
  return (
    <SheetButton
      title={game ? `Add a table for ${game.name}` : "Add a table"}
      className={className}
      label={
        <>
          <Plus className="size-4" aria-hidden /> {label}
        </>
      }
    >
      <TableForm form={form} initial={game ? { gameId: String(game.id), startTime: null, seats: null, note: null } : undefined} />
    </SheetButton>
  );
}

function TableRow({ t, myPlayerId, people, form }: { t: TableView; myPlayerId: number | null; people: Record<number, Person>; form: TableFormProps }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const edit = useRef<HTMLDialogElement>(null);
  const [editing, setEditing] = useState(false);
  const run = (act: () => Promise<ActionResult>) =>
    start(async () => {
      setResult(null);
      const res = await act();
      if (!res.ok) setResult(res);
    });

  const seatedAt = t.seated.findIndex((s) => s.playerId === myPlayerId);
  const waitingAt = t.waiting.findIndex((s) => s.playerId === myPlayerId);
  const here = seatedAt >= 0;
  const waiting = waitingAt >= 0;
  const full = t.seats !== null && t.seated.length >= t.seats;
  const open = t.seats === null ? null : Math.max(0, t.seats - t.seated.length);
  const g = t.game;
  const name = g?.name ?? "Game to be decided";
  // On before I get there or after I've gone: greyed out, though I can still sit down (I might come early)
  const away = t.misses && !here && !waiting ? (t.misses === "before" ? "Before you arrive" : "After you leave") : null;

  const status = [
    t.needed > 0 ? `Needs ${t.needed} more to start` : open === null ? `${t.seated.length} sitting` : open === 0 ? "Full" : `${open} ${open === 1 ? "seat" : "seats"} open`,
    t.waiting.length > 0 && `${t.waiting.length} waiting`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <li className={clsx("rounded-xl border p-3 sm:p-4", here ? "border-ink/70 bg-card shadow-token" : away ? "border-dashed border-line bg-card/50" : "border-line bg-card")}>
      <div className={clsx("flex gap-3", away && "opacity-55 grayscale")}>
        {g ? (
          <Link href={`/games/${g.id}`} className="shrink-0" aria-label={g.name}>
            <GameCover src={g.thumbnail} name={g.name} size="md" />
          </Link>
        ) : (
          <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-md border border-dashed border-line font-wide text-2xl text-slate">
            ?
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              {(t.timeLabel || away) && (
                <p className="text-xs font-semibold tracking-wide text-slate tabular">
                  <span className="uppercase">{t.timeLabel}</span>
                  {t.timeLabel && away && " · "}
                  {away}
                </p>
              )}
              <h3 className="font-semibold">{g ? <Link href={`/games/${g.id}`} className="hover:underline">{name}</Link> : <span className="text-slate">{name}</span>}</h3>
            </div>
            <ActionMenu
              label={`More for ${name}`}
              className="-mt-1 size-8 shrink-0"
              items={[
                t.canChange && {
                  label: "Edit table",
                  icon: Pencil,
                  onSelect: () => {
                    setEditing(true);
                    edit.current?.showModal();
                  },
                },
                here &&
                  t.hostId === null && {
                    label: "Host this table",
                    icon: Crown,
                    onSelect: () => run(() => hostTable(t.id)),
                  },
                t.canChange && {
                  label: "Take the table away",
                  icon: Trash2,
                  danger: true,
                  onSelect: () => {
                    if (confirm(`Take the ${g ? `${g.name} ` : ""}table away? Everyone sitting there is unseated. Anything played there stays logged.`)) run(() => removeTable(t.id));
                  },
                },
              ]}
            />
          </div>
          <p className="text-sm text-slate">
            {[g && playerRange(g.minPlayers, g.maxPlayers), g && playtime(g.minPlaytime, g.maxPlaytime), t.hostName ? `Hosted by ${t.hostName}` : "No host yet"].filter(Boolean).join(" · ")}
          </p>
          {t.note && <p className="text-sm">{t.note}</p>}
          {g && t.seated.length > 0 && <Knowhow t={t} />}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className={clsx("flex min-w-0 items-center gap-2.5", away && "opacity-55 grayscale")}>
          <Seats t={t} people={people} />
          <span className={clsx("text-sm", t.needed > 0 ? "font-medium text-accent" : "text-slate")}>{status}</span>
        </div>
        <div className="flex items-center gap-2">
          {here ? (
            <>
              <span className="inline-flex items-center gap-1 text-sm font-medium">
                <Check className="size-4" strokeWidth={3} aria-hidden /> You&apos;re here
              </span>
              <button type="button" disabled={pending} onClick={() => run(() => leaveTable(t.id))} className={buttonClass("ghost", "px-2.5 py-1.5")}>
                Leave
              </button>
            </>
          ) : waiting && !full ? (
            // A seat's open, but I'm at a table on at the same time
            <span className="flex flex-col items-start gap-1 sm:items-end">
              <button type="button" disabled={pending} onClick={() => run(() => sitAtTable(t.id))} className={buttonClass("primary", "px-3 py-1.5")}>
                Move here
              </button>
              <span className="text-xs text-slate">A seat&apos;s open. You&apos;d leave {t.leaves.join(" and ") || "your table"}</span>
            </span>
          ) : waiting ? (
            <>
              <span className="text-sm font-medium">{waitingAt === 0 ? "You're next for a seat" : `You're ${ordinal(waitingAt + 1)} in line`}</span>
              <button type="button" disabled={pending} onClick={() => run(() => leaveTable(t.id))} className={buttonClass("ghost", "px-2.5 py-1.5")}>
                Stop waiting
              </button>
            </>
          ) : (
            <span className="flex flex-col items-start gap-1 sm:items-end">
              <button type="button" disabled={pending} onClick={() => run(() => sitAtTable(t.id))} className={buttonClass(full || away ? "secondary" : "primary", "px-3 py-1.5")}>
                {full ? "Wait for a seat" : t.leaves.length ? "Move here" : "Sit here"}
              </button>
              {t.leaves.length > 0 && <span className="text-xs text-slate">You&apos;d leave {t.leaves.join(" and ")}</span>}
            </span>
          )}
        </div>
      </div>
      {result && !result.ok && (
        <p role="alert" className="mt-2 text-sm text-meeple-red">
          {result.error}
        </p>
      )}
      <Sheet ref={edit} title="Edit table" titleId={`table-${t.id}-edit`} onClose={() => setEditing(false)}>
        {editing && (
          <TableForm
            form={form}
            tableId={t.id}
            initial={{ gameId: g ? String(g.id) : "", startTime: t.startTime, seats: t.seatsGiven, note: t.note }}
            gameMax={g?.maxPlayers ?? null}
            onDone={() => edit.current?.close()}
          />
        )}
      </Sheet>
    </li>
  );
}

/** Who can teach it, and whose first time it is, so a newcomer can pick a table where someone knows the game */
function Knowhow({ t }: { t: TableView }) {
  const firstTime = t.newTo.length ? `First time for ${andList(t.newTo)}` : null;
  if (t.knows) return <p className="text-sm text-slate">{[`${t.knows.name} knows it (${t.knows.plays} plays)`, firstTime].filter(Boolean).join(" · ")}</p>;
  if (t.newTo.length === t.seated.length) return <p className="text-sm text-slate">Nobody here has played it yet</p>;
  return firstTime && <p className="text-sm text-slate">{firstTime}</p>;
}

/** Who's sitting, then a ring for each seat still open (a few, then a count) */
function Seats({ t, people }: { t: TableView; people: Record<number, Person> }) {
  const open = t.seats === null ? 0 : Math.max(0, t.seats - t.seated.length);
  const rings = Math.min(open, 6);
  const names = t.seated.map((s) => s.name);
  return (
    <span className="flex shrink-0 items-center gap-1" role="img" aria-label={names.length ? `Sitting: ${names.join(", ")}` : "Nobody's sitting yet"} title={names.join(", ")}>
      {t.seated.map((s) => (
        <Face key={s.playerId} src={people[s.playerId]?.image ?? null} name={s.name} color={people[s.playerId]?.color ?? s.color} className="size-6" />
      ))}
      {Array.from({ length: rings }, (_, i) => (
        <span key={i} className="size-6 rounded-full border-[1.5px] border-dashed border-slate/50" />
      ))}
    </span>
  );
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

type Draft = { gameId: string; startTime: string | null; seats: number | null; note: string | null };

/**
 * A table's game, start and seats. The game can wait, for a table that decides once it's sitting.
 * Its start is the event's unless it's changed, and then it stays at that time if the event moves.
 * Seats default to the game's most players.
 */
function TableForm({
  form,
  tableId,
  initial,
  gameMax = null,
  onDone,
}: {
  form: TableFormProps;
  tableId?: number;
  initial?: Draft;
  /** The game's most players, as the seats' default */
  gameMax?: number | null;
  onDone?: () => void;
}) {
  const [gameId, setGameId] = useState(initial?.gameId ?? "");
  const [picked, setPicked] = useState<BggPick | undefined>();
  const [time, setTime] = useState(initial?.startTime ?? form.eventTime);
  const [seats, setSeats] = useState(initial?.seats ? String(initial.seats) : "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, start] = useTransition();
  // The game picked now has its own most players, which the page doesn't know until it's saved
  const defaultSeats = gameId === initial?.gameId ? gameMax : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = {
      gameId: gameId ? Number(gameId) : null,
      // The event's time is "with the event", so it moves with it
      startTime: time && time !== form.eventTime ? time : null,
      seats: seats ? Number(seats) : null,
      note: note.trim() || null,
    };
    start(async () => {
      const res = tableId ? await updateTable(tableId, input) : await addTable(form.nightId, input);
      setResult(res);
      if (res.ok) {
        onDone?.();
        // A SheetButton's form closes with its dialog
        (e.target as HTMLElement).closest("dialog")?.close();
      }
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <span className="block text-sm font-medium">Game</span>
        <GameField
          games={form.games}
          gameId={gameId}
          picked={picked}
          onChange={(next) => {
            setGameId(next.gameId);
            setPicked(next.picked);
          }}
          index={0}
          label="Game"
          canSearchBgg={form.canSearchBgg}
        />
        {!gameId && <p className="text-xs text-slate">Leave it empty to decide at the table.</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Starts</span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-full rounded-lg border border-line bg-table px-3 py-2 text-base sm:text-sm" />
        </label>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium">Seats</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            value={seats}
            onChange={(e) => setSeats(e.target.value)}
            placeholder={defaultSeats ? String(defaultSeats) : gameId ? "The game's most" : "No limit"}
            className="w-full rounded-lg border border-line bg-table px-3 py-2 text-base sm:text-sm"
          />
        </label>
      </div>
      <label className="block space-y-1.5">
        <span className="block text-sm font-medium">
          Note <span className="font-normal text-slate">(optional)</span>
        </span>
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={80}
          placeholder="Teaching it, new players welcome"
          className="w-full rounded-lg border border-line bg-table px-3 py-2 text-base sm:text-sm"
        />
      </label>
      {result && !result.ok && (
        <p role="alert" className="text-sm text-meeple-red">
          {result.error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="submit" disabled={pending} className={buttonClass("primary")}>
          {tableId ? "Save" : "Add table"}
        </button>
      </div>
    </form>
  );
}
