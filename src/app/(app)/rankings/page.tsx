import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import clsx from "clsx";
import { Check, ListOrdered, Smile } from "lucide-react";
import { Empty, Face, GameCover, PageHeader, Panel, ProgressBar, Skeleton, TextLink, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getGroupRanking, getMembers, getMyRanking, getNewToRank, getNightRankingLists, getRateableGames } from "@/lib/queries";
import { NightSwitch, nightParam } from "@/components/night-switch";
import { inSentence } from "@/lib/text";
import { rankShare } from "@/lib/ranking";
import { HEAVY_WEIGHT, TIER_LABEL } from "@/lib/tier";
import { CASUAL_NIGHT, NIGHT_NAMES } from "@/config";
import { TIERS, type Night, type Tier } from "@/db/enums";
import { tierHref } from "./tabs";

export const metadata: Metadata = { title: "Rankings" };

export default function RankingsPage(props: PageProps<"/rankings">) {
  return (
    <>
      <PageHeader title="Rankings" />
      <div className="space-y-10">
        <Suspense fallback={<Skeleton className="h-28" />}>
          <YourPart />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-96" />}>
          <GroupLists searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}

/**
 * What's yours to do, in plain words: a face for each game you've played (Rate games), and your
 * favorites in order (Your ranking). Each says how far along you are; once both are done it's a line.
 */
async function YourPart() {
  const me = await requireUser();
  const [{ played }, toRank, heavy, light] = await Promise.all([
    getRateableGames(me.id, me.playerId, me.access === "member" ? "core" : "casual"),
    getNewToRank(me.id, me.playerId),
    getMyRanking(me.id, "heavy"),
    getMyRanking(me.id, "light"),
  ]);
  const rated = played.filter((g) => g.sentiment).length;
  const ranked = heavy.length + light.length;
  const caughtUp = rated === played.length && toRank.length === 0 && ranked > 0;

  if (caughtUp) {
    return (
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <Check className="size-4 text-accent" strokeWidth={3} aria-hidden /> You&apos;ve rated and ranked every game you&apos;ve played.
        </span>
        <TextLink href="/rankings/rate">Rate games</TextLink>
        <TextLink href="/rankings/mine">Your ranking</TextLink>
      </p>
    );
  }
  return (
    <section aria-labelledby="your-part">
      <h2 id="your-part" className="font-wide mb-3 text-lg">
        Your part
      </h2>
      <Panel className="divide-y divide-line">
        <Step
          icon={Smile}
          title="Rate what you've played"
          detail="A face for each game: 😍 🙂 😐 🙁. It's how the planner and Discover know what you like."
          done={rated}
          total={played.length}
          unit="rated"
          action={
            <Link href="/rankings/rate" className={buttonClass(rated < played.length ? "primary" : "secondary", "py-1.5")}>
              Rate games
            </Link>
          }
        />
        <Step
          icon={ListOrdered}
          title="Put your favorites in order"
          detail={`A few "this or that?" questions place each game in your list. Your lists make up the group's below.`}
          done={ranked}
          total={ranked + toRank.length}
          unit="placed"
          action={
            <Link href={toRank.length ? tierHref("/rankings/mine", toRank[0].tier) : "/rankings/mine"} className={buttonClass(toRank.length ? "primary" : "secondary", "py-1.5")}>
              {toRank.length ? `Rank ${toRank.length} new` : "Your ranking"}
            </Link>
          }
        />
      </Panel>
    </section>
  );
}

function Step({ icon: Icon, title, detail, done, total, unit, action }: { icon: typeof Smile; title: string; detail: string; done: number; total: number; unit: string; action: ReactNode }) {
  return (
    <div className="flex gap-4 px-4 py-3.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-felt-soft text-accent" aria-hidden>
        <Icon className="size-4.5" />
      </span>
      <div className="min-w-0 flex-1 gap-4 sm:flex sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">{title}</span>
            {/* Phones: the count beside the title, for the bar's room */}
            {total > 0 && (
              <span className="tabular shrink-0 text-sm text-slate sm:hidden">
                {done} of {total} {unit}
              </span>
            )}
          </p>
          <p className="text-sm text-slate">{detail}</p>
        </div>
        {total > 0 && (
          <span className="flex w-40 shrink-0 items-center gap-2 max-sm:hidden">
            <ProgressBar done={done} total={total} label={`${done} of ${total} ${unit}`} className="h-1.5" />
            <span className="tabular shrink-0 text-sm text-slate">
              {done}/{total}
            </span>
          </span>
        )}
        <div className="mt-2.5 shrink-0 sm:mt-0">{action}</div>
      </div>
    </div>
  );
}

/** The medal colors for the top three */
const PLACE = ["bg-meeple-yellow text-ink", "bg-slate/25 text-ink", "bg-meeple-brown/35 text-ink"];

/**
 * The group's lists, heavy and light games one under the other, for one kind of night's people.
 * Each person's column is shaded by how high they put a game, so agreement and splits show.
 */
async function GroupLists({ searchParams }: { searchParams: PageProps<"/rankings">["searchParams"] }) {
  const me = await requireUser();
  // Each kind of night has its own group lists, from the people who come to it. A casual account
  // only has theirs: the core group's isn't there for them, and neither is the switch
  const member = me.access === "member";
  const night: Night = !member ? "casual" : CASUAL_NIGHT ? (nightParam((await searchParams).night) ?? "core") : "core";
  const [members, ...tiers] = await Promise.all([
    getMembers(night),
    ...TIERS.map(async (tier) => ({ tier, lists: await getNightRankingLists(tier, night), group: await getGroupRanking(tier, undefined, night) })),
  ]);

  return (
    <section aria-labelledby="group-lists" className="space-y-8">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="group-lists" className="font-wide text-lg">
            The group&apos;s favorites
          </h2>
          {CASUAL_NIGHT && member && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate">Whose lists count</span>
              <NightSwitch current={night} href={(n) => (n === "casual" ? "/rankings?night=casual" : "/rankings")} />
            </div>
          )}
        </div>
        <p className="text-sm text-slate">
          {night === "casual"
            ? `Everyone who's played at the ${inSentence(NIGHT_NAMES.casual)} in the last year, so you can see what that room likes.`
            : "Every member's list, combined."}{" "}
          Heavy and light games are ranked separately, so a party game never has to beat a long strategy game.
        </p>
      </div>
      {tiers.map(({ tier, lists, group }) => (
        <GroupTable key={tier} tier={tier} lists={lists} group={group} members={members} meId={me.id} night={night} />
      ))}
      <p className="max-w-2xl text-sm text-slate">
        <strong className="font-semibold text-ink">Beats</strong> is how much of each person&apos;s list a game is ranked above, on average. A game few people have ranked is pulled
        toward 50%. <TextLink href="/about#rankings">How it works</TextLink>
      </p>
    </section>
  );
}

function GroupTable({
  tier,
  lists,
  group,
  members,
  meId,
  night,
}: {
  tier: Tier;
  lists: Record<string, number[]>;
  group: Awaited<ReturnType<typeof getGroupRanking>>;
  members: Awaited<ReturnType<typeof getMembers>>;
  meId: string;
  night: Night;
}) {
  // Who's in this list, you first
  const voters = members.filter((m) => lists[m.id]?.length).sort((a, b) => Number(b.id === meId) - Number(a.id === meId));
  return (
    <section id={tier} aria-labelledby={`${tier}-title`} className="scroll-mt-6">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h3 id={`${tier}-title`} className="font-display text-2xl">
          {TIER_LABEL[tier]}
        </h3>
        <span className="text-sm text-slate">{tier === "heavy" ? `BGG weight ${HEAVY_WEIGHT} and up` : `Under BGG weight ${HEAVY_WEIGHT}`}</span>
      </div>
      {group.length === 0 ? (
        <Empty>
          {night === "casual"
            ? `Once people who come to the ${inSentence(NIGHT_NAMES.casual)} rank their ${inSentence(TIER_LABEL[tier])}, the list shows up here.`
            : `Once people rank their ${inSentence(TIER_LABEL[tier])}, the group's list shows up here.`}{" "}
          <TextLink href={tierHref("/rankings/mine", tier)}>Rank yours</TextLink>
        </Empty>
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-slate">
                <th className="w-12 py-2.5 pl-4 font-medium">#</th>
                <th className="py-2.5 pr-2 font-medium">Game</th>
                {voters.map((v) => (
                  <th key={v.id} className="hidden w-14 px-1 py-2 text-center font-medium md:table-cell">
                    <span className="inline-flex flex-col items-center gap-1" title={v.name}>
                      <Face src={v.image} name={v.name} color={v.color} className="size-6" />
                      <span className="max-w-14 truncate">{v.id === meId ? "You" : v.name}</span>
                    </span>
                  </th>
                ))}
                <th className="w-28 py-2.5 pr-4 pl-2 text-right font-medium" title="On average, the share of the other games in each person's list it's ranked above">
                  Beats
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {group.map((r, i) => {
                const ranked = voters.filter((v) => r.positions[v.id] !== undefined);
                const mine = r.positions[meId];
                return (
                  <tr key={r.gameId} className="hover:bg-felt-soft/30">
                    <td className="py-2.5 pl-4">
                      <span className={clsx("font-display tabular grid size-7 place-items-center rounded-full text-base", PLACE[i] ?? "text-accent")}>{i + 1}</span>
                    </td>
                    <td className="py-2.5 pr-2">
                      <Link href={`/games/${r.gameId}`} className="group flex items-center gap-3">
                        <GameCover src={r.game.thumbnail} name={r.game.name} size="sm" className={clsx(i >= 3 && "size-9!")} />
                        <span className="min-w-0">
                          <span className="block font-medium group-hover:underline">{r.game.name}</span>
                          {/* Phones have no room for everyone's column: yours, and how many ranked it */}
                          <span className="block text-xs text-slate md:hidden">
                            {[mine !== undefined && `Your #${mine + 1}`, `ranked by ${ranked.length} of ${voters.length}`].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                      </Link>
                    </td>
                    {voters.map((v) => {
                      const p = r.positions[v.id];
                      const share = p === undefined ? null : rankShare(p, lists[v.id].length);
                      return (
                        <td key={v.id} className="hidden px-1 py-1.5 text-center md:table-cell">
                          {p !== undefined && (
                            <span
                              title={`${v.name}: #${p + 1} of ${lists[v.id].length}`}
                              className="tabular mx-auto grid h-8 w-10 place-items-center rounded-md text-sm"
                              // Darker the higher they put it in their own list
                              style={{ background: `color-mix(in oklab, var(--night-core) ${Math.round(6 + share! * 44)}%, transparent)` }}
                            >
                              {p + 1}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td
                      className="py-2.5 pr-4 pl-2 text-right"
                      title={voters.flatMap((v) => (r.positions[v.id] !== undefined ? [`${v.name} #${r.positions[v.id] + 1}`] : [])).join(", ")}
                    >
                      <span className="tabular font-semibold">{r.points}%</span>
                      <span className="mt-1 ml-auto block h-1.5 w-20 overflow-hidden rounded-full bg-line" aria-hidden>
                        <span className="block h-full rounded-full bg-felt" style={{ width: `${r.points}%` }} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}
    </section>
  );
}
