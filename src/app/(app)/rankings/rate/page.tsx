import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { NIGHT_NAMES } from "@/config";
import { inSentence } from "@/lib/text";
import { MUST_PLAY_LIMIT, SENTIMENTS } from "@/db/enums";
import { formatBggRating } from "@/lib/bgg-ratings";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { PageHeader, ProgressBar, Skeleton, formatDate } from "@/components/ui";
import { Sparkles, Zap } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getMustPlayLeft, getRateableGames } from "@/lib/queries";
import { RateBrowser, type RateRow } from "./rate-browser";

export const metadata: Metadata = { title: "Rate games" };

export default function RatePage() {
  return (
    <>
      <PageHeader title="Rate games" back={{ href: "/rankings", label: "Rankings" }} />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Rate />
      </Suspense>
    </>
  );
}


async function Rate() {
  const me = await requireUser();
  // A casual account's shelf is what can come to their night: everyone's collections
  const member = me.access === "member";
  const [{ played, unplayed }, mustPlayLeft] = await Promise.all([getRateableGames(me.id, me.playerId, member ? "core" : "casual"), getMustPlayLeft(me.id)]);
  // Unrated first so a return visit starts where you left off
  const byUnrated = <T extends { sentiment: unknown }>(a: T, b: T) => Number(Boolean(a.sentiment)) - Number(Boolean(b.sentiment));
  const suggestions = [...played, ...unplayed].flatMap((g) => g.suggested ?? []);
  // "4 😍, 9 🙂, 2 😐": what taking them all would do
  const summary = SENTIMENTS.flatMap((s) => {
    const n = suggestions.filter((x) => x === s).length;
    return n ? [`${n} ${SENTIMENT_LABEL[s].emoji}`] : [];
  }).join(", ");
  const onBgg = (g: { bggRating: number | null }) => (g.bggRating !== null ? `, ${formatBggRating(g.bggRating)} on BGG` : "");

  // The games you've played are the ones that count, as Rankings says; the shelf is extra
  const total = played.length;
  const done = played.filter((g) => g.sentiment).length;
  const shelfDone = unplayed.filter((g) => g.sentiment).length;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start">
      {/* Wide screens: how far along you are and the faster ways to rate, beside the list; phones: above it */}
      <aside className="space-y-3 lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">Games you&apos;ve played</span>
            <span className="tabular text-sm text-slate">
              {done} of {total}
            </span>
          </p>
          <ProgressBar done={done} total={total} label={`${done} of ${total} rated`} className="mt-2" />
          {unplayed.length > 0 && (
            <p className="tabular mt-1.5 text-sm text-slate">
              And {shelfDone} of {unplayed.length} on the shelf you haven&apos;t played
            </p>
          )}
          <p className="mt-3 text-sm text-slate">
            A face for each game you&apos;ve played, {member ? "for the group's picks and Discover" : `to help pick what to play at the ${inSentence(NIGHT_NAMES.casual)}`}.
          </p>
          <p className="mt-2 text-sm text-slate" title="One comes back each time you play its game">
            🔥 <strong className="font-semibold text-ink">Must play</strong> is for the few you most want on the table:{" "}
            <span className="tabular">
              {mustPlayLeft} of {MUST_PLAY_LIMIT}
            </span>{" "}
            left.
          </p>
        </div>
        <Link href="/rankings/rate/quick" className="group flex items-start gap-3 rounded-xl border border-line bg-card p-4 hover:border-ink/40">
          <Zap className="mt-0.5 size-5 shrink-0 text-meeple-yellow" aria-hidden />
          <span className="text-sm">
            <strong className="block font-semibold group-hover:underline">Quick rate</strong>
            <span className="text-slate">Games you may have played elsewhere, one at a time, the ones that sharpen your picks most first.</span>
          </span>
        </Link>
        {suggestions.length > 0 && (
          <Link href="/rankings/rate/bgg" className="group flex items-start gap-3 rounded-xl border border-dashed border-ink/50 bg-card p-4 hover:border-ink">
            <Sparkles className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
            <span className="text-sm">
              <strong className="block font-semibold group-hover:underline">
                Your BGG ratings suggest {suggestions.length === 1 ? "1 face" : `${suggestions.length} faces`}
              </strong>
              <span className="text-slate">{summary}. Check them in one list, change or skip any, then rate them together.</span>
            </span>
          </Link>
        )}
      </aside>

      <div className="min-w-0 lg:col-start-1 lg:row-start-1">
        <RateBrowser
          mustPlayLeft={mustPlayLeft}
          sections={[
            {
              title: "Games you've played",
              rows: [...played].sort(byUnrated).map((g) => row(g, `${g.plays}× with the group, last ${formatDate(g.lastPlayed!)}${onBgg(g)}`)),
              empty: member ? "Nothing logged with you in it yet. If you're in old plays under another name, claim them in Settings." : "Nothing logged with you in it yet.",
            },
            {
              title: member ? "On the shelf, not played by you" : "Games people own that you haven't played",
              rows: [...unplayed].sort(byUnrated).map((g) => row(g, `owned by ${g.owners}${onBgg(g)}`)),
              empty: member ? "You've played everything on the shelf." : "You've played everything people own.",
            },
          ]}
        />
      </div>
    </div>
  );
}

const row = (
  g: { id: number; name: string; thumbnail: string | null; sentiment: RateRow["sentiment"]; wantToPlay: boolean; mustPlay: boolean; suggested?: RateRow["suggested"] | null; bggRating: number | null },
  meta: string,
): RateRow => ({ id: g.id, name: g.name, thumbnail: g.thumbnail, meta, sentiment: g.sentiment, wantToPlay: g.wantToPlay, mustPlay: g.mustPlay, suggested: g.suggested ?? null, bggRating: g.bggRating });
