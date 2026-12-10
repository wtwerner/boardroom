import Link from "next/link";
import clsx from "clsx";
import { Check } from "lucide-react";
import { TIME_ZONE } from "@/config";
import type { DateAnswer, Night } from "@/db/enums";
import { type Verdict, topDates } from "@/lib/date-answers";
import { type PollDetail } from "@/lib/poll-store";
import { nightWhen } from "@/lib/nights";
import { andList } from "@/lib/text";
import { DateBadge, NightTitle } from "@/components/night-row";

/** A night still picking its date, as Home shows it: the dates on offer, how each stands, and mine */
export type Picking = {
  pollId: number;
  nightId: number;
  title: string;
  night: Night;
  location: string | null;
  /** Every date went by without one being set */
  closed: boolean;
  /** It wants my answer: I haven't given one, or a date was added since */
  waitingOnMe: boolean;
  /** How many of the people it waits on have answered, and the names of the rest */
  progress: { answered: number; of: number; waiting: string[] } | null;
  /** The day to decide by, written out, if whoever started it gave one */
  decideBy: string | null;
  min: number;
  /** The dates level at the top, when two or more are and none is ahead */
  level: number[];
  dates: { id: number; startsAt: string; yes: number; maybe: number; verdict: Verdict | null; mine: DateAnswer | null }[];
};

/** Home's view of a poll, for someone with this player (null without one) */
export function pickingView(
  poll: PollDetail,
  n: { id: number; title: string; night: Night; location: string | null },
  me: { playerId: number | null; userId: string },
  /** Ask someone it doesn't wait on (a casual account) too, until they've answered */
  askAnyone = false,
): Picking {
  const { playerId, userId } = me;
  const said = (list: { playerId: number; assumed?: boolean }[]) => playerId !== null && list.some((v) => v.playerId === playerId && !v.assumed);
  const onOffer = poll.dates.filter((d) => !d.past && !d.fellThrough);
  const top = topDates(onOffer, poll.min);
  const waitsOnMe = poll.members.some((m) => m.userId === userId);
  return {
    pollId: poll.id,
    nightId: n.id,
    title: n.title,
    night: n.night,
    location: n.location,
    closed: poll.closed,
    waitingOnMe: !poll.closed && (waitsOnMe ? poll.waiting.some((m) => m.userId === userId) : askAnyone && !poll.answered.some((a) => a.playerId === playerId)),
    progress: poll.members.length ? { answered: poll.members.length - poll.waiting.length, of: poll.members.length, waiting: poll.waiting.map((m) => m.name) } : null,
    decideBy: poll.decideBy ? nightWhen(poll.decideBy, TIME_ZONE).label : null,
    min: poll.min,
    level: top.length > 1 ? top.map((d) => d.id) : [],
    dates: onOffer.map((d) => ({
      id: d.id,
      startsAt: d.startsAt,
      yes: d.yes.length,
      maybe: d.maybe.length,
      verdict: d.verdict,
      mine: said(d.yes) ? "yes" : said(d.maybe) ? "maybe" : said(d.no) ? "no" : null,
    })),
  };
}

/** Where it stands, in a sentence: the date that's ahead, the ones level, or why there isn't one */
function standing(p: Picking) {
  if (p.closed) return { lead: null, text: "Every date's gone by. Suggest another on its page." };
  const label = (d: Picking["dates"][number]) => nightWhen(d.startsAt, TIME_ZONE).label;
  const can = (d: Picking["dates"][number]) => d.yes + d.maybe;
  const everyone = p.dates.find((d) => d.verdict === "everyone");
  if (everyone) return { lead: label(everyone), text: " works for everyone" };
  const best = p.dates.find((d) => d.verdict === "best");
  if (best) return { lead: label(best), text: ` is best so far, ${can(best)} can come` };
  const level = p.dates.filter((d) => p.level.includes(d.id));
  if (level.length > 1) return { lead: andList(level.map(label)), text: " are level" };
  if (p.dates.every((d) => can(d) === 0)) return { lead: null, text: "Nobody's answered yet." };
  return { lead: null, text: `No date has enough people yet (needs ${p.min}).` };
}

/**
 * The nights still picking a date, each with its dates as calendar pages: a bar under each for
 * who can come (if they have to, paler), a ring on the one that's ahead, and a check on the ones I
 * said work. The whole card opens the night's page, where the answering is.
 */
export function PickingDates({ polls }: { polls: Picking[] }) {
  return (
    <ul className="space-y-3">
      {polls.map((p) => (
        <li key={p.pollId}>
          <PickingCard p={p} />
        </li>
      ))}
    </ul>
  );
}

function PickingCard({ p }: { p: Picking }) {
  const { lead, text } = standing(p);
  // The bars are out of whoever it waits on, or more when more than that can come
  const most = Math.max(p.progress?.of ?? 0, ...p.dates.map((d) => d.yes + d.maybe), 1);
  const answeredAny = p.dates.some((d) => d.mine);
  const progress = p.progress && !p.closed ? (p.progress.waiting.length ? `${p.progress.answered} of ${p.progress.of} answered` : "Everyone's answered") : null;

  return (
    <Link
      href={`/events/${p.nightId}#poll-${p.pollId}`}
      className="block space-y-3 rounded-xl border border-line bg-card p-3 hover:border-ink/40 hover:bg-felt-soft/40 sm:p-4"
    >
      <span className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <span className="min-w-0 space-y-0.5">
          <NightTitle n={{ title: p.title, night: p.night, date: null }} />
          <span className="block text-sm text-slate">{["Date TBD", progress, p.decideBy && `decide by ${p.decideBy}`, p.location].filter(Boolean).join(" · ")}</span>
        </span>
        {p.waitingOnMe ? (
          <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-card">{answeredAny ? "New dates to answer" : "Say which dates work"}</span>
        ) : (
          answeredAny && (
            <span className="inline-flex items-center gap-1 py-1 text-xs whitespace-nowrap text-slate">
              <Check className="size-3.5" strokeWidth={2.5} aria-hidden /> You&apos;ve answered
            </span>
          )
        )}
      </span>

      {p.dates.length > 0 && (
        <ol className="flex flex-wrap gap-x-3 gap-y-3">
          {p.dates.map((d) => (
            <DateTile key={d.id} d={d} night={p.night} most={most} />
          ))}
        </ol>
      )}

      <span className={clsx("block text-sm", lead ? "text-ink" : "text-slate")}>
        {lead && <span className="font-semibold">{lead}</span>}
        {text}
        {lead && "."}
      </span>
    </Link>
  );
}

/** One date on offer: its calendar page, a bar for who can come, and whether I said it works */
function DateTile({ d, night, most }: { d: Picking["dates"][number]; night: Night; most: number }) {
  const when = nightWhen(d.startsAt, TIME_ZONE);
  const can = d.yes + d.maybe;
  const ahead = d.verdict === "best" || d.verdict === "everyone";
  const said = { yes: "You said it works", maybe: "You'd come if you have to", no: "You can't", none: "You haven't answered" }[d.mine ?? "none"];
  return (
    <li className="flex w-14 flex-col items-center gap-1.5" title={`${when.label}, ${when.time}`}>
      <span className={clsx("relative rounded-lg", ahead && "ring-2 ring-offset-2 ring-offset-card", d.verdict === "everyone" ? "ring-felt" : "ring-accent")}>
        <DateBadge iso={d.startsAt} night={night} weekday />
        {(d.mine === "yes" || d.mine === "maybe") && (
          <span
            aria-hidden
            className={clsx(
              "absolute -top-1.5 -right-1.5 grid size-4.5 place-items-center rounded-full ring-2 ring-card",
              d.mine === "yes" ? "bg-felt text-felt-ink" : "bg-card text-felt ring-felt/60",
            )}
          >
            <Check className="size-3" strokeWidth={3.5} />
          </span>
        )}
      </span>
      <span className="flex h-1.5 w-full overflow-hidden rounded-full bg-line" aria-hidden>
        <span className="bg-felt" style={{ width: `${(d.yes / most) * 100}%` }} />
        <span className="bg-felt/40" style={{ width: `${(d.maybe / most) * 100}%` }} />
      </span>
      <span className={clsx("tabular text-xs", ahead ? "font-semibold text-ink" : "text-slate")} aria-hidden>
        {can ? `${can} can` : "–"}
      </span>
      <span className="sr-only">
        {when.label}, {when.time}: {can ? `${can} can come${d.maybe ? `, ${d.maybe} only if they have to` : ""}` : "nobody yet"}
        {d.verdict === "everyone" ? ", everyone" : d.verdict === "best" ? ", best so far" : ""}. {said}.
      </span>
    </li>
  );
}
