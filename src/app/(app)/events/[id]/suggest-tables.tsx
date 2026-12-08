"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import clsx from "clsx";
import { Sparkles } from "lucide-react";
import type { MeepleColor, Night } from "@/db/enums";
import type { NightOpinion } from "@/lib/night";
import { splitTables, tableChoices } from "@/lib/split-tables";
import { type ActionResult, addSuggestedTables } from "@/app/actions";
import { SheetButton } from "@/components/sheet";
import { Face, GameCover, buttonClass } from "@/components/ui";
import { type Game, ReasonChips } from "../game-picker";

/** Someone going who isn't at a table yet: a member by account, or a guest without one */
export type Unseated = { playerId: number; userId: string | null; name: string };

export type SuggestProps = {
  nightId: number;
  night: Night;
  nightName: string;
  members: { id: string; name: string; color: MeepleColor | null; image?: string | null }[];
  games: Game[];
  opinions: NightOpinion[];
  rankings: Record<string, number[]>[];
  taste: Parameters<typeof splitTables>[0]["taste"];
  bggRatings: Record<number, Record<string, number>>;
  bggPlays: Record<number, Record<string, number>>;
  today: string;
  unseated: Unseated[];
  /** A member, who can add them and sit everyone there */
  canAdd: boolean;
};

/**
 * Tables for everyone going who isn't at one yet, each with a game the planner picks for the
 * people there (split-tables.ts), as many tables as asked for. A member adds them and sits
 * everyone at theirs; anyone can look.
 */
export function SuggestTables({ className, ...props }: SuggestProps & { className?: string }) {
  return (
    <SheetButton
      title="Suggested tables"
      wide
      className={className}
      label={
        <>
          <Sparkles className="size-4" aria-hidden /> Suggest tables
        </>
      }
    >
      <Suggestion {...props} />
    </SheetButton>
  );
}

function Suggestion(props: SuggestProps) {
  const members = useMemo(() => props.unseated.flatMap((u) => (u.userId ? [u.userId] : [])), [props.unseated]);
  const guests = useMemo(() => props.unseated.filter((u) => !u.userId), [props.unseated]);
  const { choices, start } = tableChoices(props.unseated.length);
  const [k, setK] = useState(start ?? 2);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, run] = useTransition();
  const names = useMemo(() => Object.fromEntries(props.members.map((m) => [m.id, m.name])), [props.members]);
  const people = useMemo(() => new Map(props.members.map((m) => [m.id, m])), [props.members]);

  const tables = useMemo(
    () =>
      splitTables(
        {
          games: props.games,
          opinions: props.opinions,
          rankings: props.rankings,
          taste: props.taste,
          bggRatings: props.bggRatings,
          bggPlays: props.bggPlays,
          names,
          // A day of tables has the time; the casual night keeps to its lighter games
          minutes: null,
          maxWeight: props.night === "casual" ? 2.5 : null,
          ownedByPresentOnly: true,
          night: props.night,
          nightName: props.nightName,
          today: props.today,
        },
        members,
        guests.length,
        k,
      ),
    [k, props.games, props.opinions, props.rankings, props.taste, props.bggRatings, props.bggPlays, names, members, guests.length, props.night, props.nightName, props.today],
  );

  // Guests fill each table's spare seats in turn
  const seats = useMemo(() => {
    const byAccount = new Map(props.unseated.flatMap((u) => (u.userId ? [[u.userId, u] as const] : [])));
    const firstGuest = (tables ?? []).map((_, i, all) => all.slice(0, i).reduce((sum, t) => sum + t.others, 0));
    return (tables ?? []).map((t, i) => {
      const who = [...t.members.map((id) => byAccount.get(id)!), ...guests.slice(firstGuest[i], firstGuest[i] + t.others)];
      const game = props.games.find((x) => x.id === t.gameId)!;
      // Whoever there owns it brings it and runs it
      const host = who.find((u) => u.userId && game.ownerIds.includes(u.userId)) ?? null;
      return { ...t, game, who, host };
    });
  }, [tables, props.unseated, props.games, guests]);

  if (!choices.length) return <p className="text-sm text-slate">There aren&apos;t enough people going who aren&apos;t at a table to split up.</p>;

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">
          Tables for the {props.unseated.length} people going who aren&apos;t at one yet
        </legend>
        <div className="flex flex-wrap gap-1.5">
          {choices.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n === k}
              onClick={() => setK(n)}
              className={clsx("rounded-full border px-3 py-1.5 text-sm", n === k ? "border-ink/80 bg-felt text-felt-ink shadow-token" : "border-line bg-card")}
            >
              {n} tables
            </button>
          ))}
        </div>
      </fieldset>

      {tables === null ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-slate">
          The shelf doesn&apos;t have {k} different games that fit, owned by someone who&apos;d be at the table. Try fewer tables.
        </p>
      ) : (
        <ol className="space-y-2">
          {seats.map((t) => (
            <li key={t.gameId} className="rounded-xl border border-line bg-card p-3">
              <div className="flex gap-3">
                <GameCover src={t.game.thumbnail} name={t.game.name} size="md" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="font-semibold">
                    <Link href={`/games/${t.gameId}`} className="hover:underline">
                      {t.game.name}
                    </Link>
                  </p>
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                    {t.who.map((u) => {
                      const m = u.userId ? people.get(u.userId) : undefined;
                      return (
                        <li key={u.playerId} className="flex items-center gap-1.5">
                          <Face src={m?.image ?? null} name={u.name} color={m?.color ?? null} className="size-5" />
                          {u.name}
                          {t.host?.playerId === u.playerId && <span className="text-slate">(brings it)</span>}
                        </li>
                      );
                    })}
                  </ul>
                  <ReasonChips reasons={t.reasons.filter((r) => r.taste || r.tone === "good").slice(0, 3)} />
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}

      {result && !result.ok && (
        <p role="alert" className="text-sm text-meeple-red">
          {result.error}
        </p>
      )}
      {props.canAdd ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-slate">Everyone sits at their table, and can move after.</span>
          <button
            type="button"
            disabled={pending || tables === null}
            onClick={(e) => {
              const dialog = (e.currentTarget as HTMLElement).closest("dialog");
              run(async () => {
                const res = await addSuggestedTables(
                  props.nightId,
                  seats.map((t) => ({ gameId: t.gameId, playerIds: t.who.map((u) => u.playerId), hostId: t.host?.playerId ?? null })),
                );
                setResult(res);
                if (res.ok) dialog?.close();
              });
            }}
            className={buttonClass("primary")}
          >
            Add these tables
          </button>
        </div>
      ) : (
        <p className="text-right text-sm text-slate">A member can add these, sitting everyone at theirs.</p>
      )}
    </div>
  );
}
