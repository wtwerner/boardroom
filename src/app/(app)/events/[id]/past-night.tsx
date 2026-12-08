import type { ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import type { MeepleColor } from "@/db/enums";
import type { NightDetail } from "@/lib/events";
import { Empty, Face, GameCover, GameNames, Panel, Section, TextLink } from "@/components/ui";

type Member = { id: string; name: string; color: MeepleColor | null; image?: string | null; playerId?: number | null };

/**
 * A night that's happened: who came, what was played, and how that compares with the plan.
 * `log` logs its plays, open until something's logged (the morning-after DM links here).
 */
export function PastNight({ n, members, log }: { n: NightDetail; members: Member[]; log: ReactNode }) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const came = cameTo(n);
  const cameIds = new Set(came.map((s) => s.playerId));
  const noShows = n.going.filter((a) => !cameIds.has(a.playerId));
  const playedIds = new Set(n.plays.flatMap((p) => (p.gameId ? [p.gameId] : [])));
  const plan = planShown(n, playedIds);

  return (
    <>
      <Panel className="p-4">
        <h2 className="mb-2.5 text-sm font-semibold">
          Came <span className="font-normal text-slate">· {came.length}</span>
        </h2>
        {came.length ? (
          <ul className="flex flex-wrap gap-x-4 gap-y-2">
            {came.map((s) => {
              const m = members.find((x) => x.playerId === s.playerId);
              return (
                <li key={s.playerId} className="flex items-center gap-1.5 text-sm">
                  <Face src={m?.image ?? null} name={s.name} color={s.color} className="size-7" />
                  {s.name}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate">Nobody logged yet</p>
        )}
        {n.plays.length > 0 && noShows.length > 0 && <p className="mt-3 text-sm text-slate">Said they were going but not in the logs: {noShows.map((a) => a.name).join(", ")}</p>}
      </Panel>

      <PlayedSection n={n} log={log} />

      {n.tables.length > 0 ? (
        <Section title="Tables">
          <ul className="space-y-2">
            {n.tables.map((t) => {
              const played = t.game ? playedIds.has(t.game.id) : false;
              return (
                <li key={t.id} className="flex items-center gap-3 rounded-xl border border-line bg-card p-3">
                  {t.game ? <GameCover src={t.game.thumbnail} name={t.game.name} size="sm" /> : <span aria-hidden className="size-10 shrink-0 rounded-md border border-dashed border-line" />}
                  <span className="min-w-0 flex-1">
                    {t.game ? (
                      <Link href={`/games/${t.game.id}`} className="block font-semibold hover:underline">
                        {t.game.name}
                      </Link>
                    ) : (
                      <span className="block font-semibold">No game picked</span>
                    )}
                    <span className="block truncate text-xs text-slate">{[t.hostName && `Hosted by ${t.hostName}`, t.seated.map((s) => s.name).join(", ")].filter(Boolean).join(" · ")}</span>
                  </span>
                  {t.game && (
                    <span className={clsx("rounded-full px-2 py-0.5 text-xs font-medium", played ? "bg-meeple-green/15 text-ink" : "bg-line/60 text-slate")}>
                      {played ? "✓ Played" : "Not played"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
      ) : n.games.length > 0 && (
        <Section title={n.night === "core" ? "The plan" : "What was brought"}>
          <p className="mb-3 text-sm text-slate">{planSummary(n, playedIds)}</p>
          <ul className="space-y-2">
            {plan.shown.map((g) => {
              const played = playedIds.has(g.game.id);
              const detail =
                n.night === "core"
                  ? g.chosen
                    ? "Locked in"
                    : `Proposed · ${g.votes.length} ${g.votes.length === 1 ? "vote" : "votes"}`
                  : `${byId.get(g.bringerId ?? "")?.name ?? "Someone"} brought it`;
              return (
                <li key={g.id} className="flex items-center gap-3 rounded-xl border border-line bg-card p-3">
                  <GameCover src={g.game.thumbnail} name={g.game.name} size="sm" />
                  <span className="min-w-0 flex-1">
                    <Link href={`/games/${g.game.id}`} className="block font-semibold hover:underline">
                      {g.game.name}
                    </Link>
                    <span className="block text-xs text-slate">{detail}</span>
                  </span>
                  {/* A proposal was only an idea: it says it was played, never that it wasn't */}
                  {(played || n.night !== "core" || g.chosen) && (
                    <span className={clsx("rounded-full px-2 py-0.5 text-xs font-medium", played ? "bg-meeple-green/15 text-ink" : "bg-line/60 text-slate")}>
                      {played ? "✓ Played" : "Not played"}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {plan.alsoProposed.length > 0 && (
            <p className="mt-3 text-sm text-slate">
              Also proposed: <GameNames games={plan.alsoProposed.map((g) => g.game)} />
            </p>
          )}
        </Section>
      )}
    </>
  );
}

/**
 * What's been played on a night, logged with `log` (live-log.tsx): on its page once it starts, and
 * once it's over. Without one (a night with no date), what's logged is only listed.
 */
export function PlayedSection({ n, log, title = "What was played" }: { n: NightDetail; log: ReactNode; title?: string }) {
  return (
    <Section title={title}>
      {log ??
        (n.plays.length ? (
          <ul className="space-y-2">
            {n.plays.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-xl border border-line bg-card p-3">
                <GameCover src={p.thumbnail} name={p.name} size="sm" />
                {p.gameId ? (
                  <Link href={`/games/${p.gameId}`} className="min-w-0 flex-1 font-semibold hover:underline">
                    {p.name}
                  </Link>
                ) : (
                  <span className="min-w-0 flex-1 font-semibold">{p.name}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            Nothing logged for this event. <TextLink href="/events">Log it on Events</TextLink> and it shows up here.
          </Empty>
        ))}
    </Section>
  );
}

/** Everyone in the night's plays, once each */
function cameTo(n: NightDetail) {
  return [...new Map(n.plays.flatMap((p) => p.players).map((s) => [s.playerId, s])).values()];
}

/**
 * The games to list under the plan. Once a game night's game is locked in, it's the plan: the other
 * proposals were ideas nobody brought, so they're named in a line under it (unless one was played
 * after all). A casual night's are all games someone brought.
 */
function planShown(n: NightDetail, playedIds: Set<number>) {
  const sorted = [...n.games].sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.votes.length - a.votes.length);
  if (n.night !== "core" || !sorted.some((g) => g.chosen)) return { shown: sorted, alsoProposed: [] };
  const shown = sorted.filter((g) => g.chosen || playedIds.has(g.game.id));
  return { shown, alsoProposed: sorted.filter((g) => !shown.includes(g)) };
}

function planSummary(n: NightDetail, playedIds: Set<number>) {
  if (n.night === "core") {
    const chosen = n.games.find((g) => g.chosen);
    if (!chosen) return "Nothing was locked in.";
    const name = (
      <Link href={`/games/${chosen.game.id}`} className="text-ink hover:underline">
        {chosen.game.name}
      </Link>
    );
    return playedIds.has(chosen.game.id) ? <>{name} was locked in, and played.</> : <>{name} was locked in, but isn&apos;t in the logs.</>;
  }
  const played = n.games.filter((g) => playedIds.has(g.game.id)).length;
  return `${played} of the ${n.games.length} ${n.games.length === 1 ? "game" : "games"} brought ${played === 1 ? "was" : "were"} played.`;
}
