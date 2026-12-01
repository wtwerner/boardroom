import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import clsx from "clsx";
import { ListOrdered } from "lucide-react";
import { Empty, Face, GameCover, PageHeader, Panel, Skeleton, TextLink, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getGroupRanking, getMembers, getNewToRank, getNightRankingLists } from "@/lib/queries";
import { NightSwitch, nightParam } from "@/components/night-switch";
import { inSentence } from "@/lib/text";
import { listNames } from "@/lib/discord-components";
import { rankShare } from "@/lib/ranking";
import { HEAVY_WEIGHT, TIER_LABEL } from "@/lib/tier";
import { CASUAL_NIGHT, NIGHT_NAMES } from "@/config";
import { TierSwitch, tierHref, tierParam } from "./tabs";
import { RankingTabsWithCount } from "./tabs-count";

export const metadata: Metadata = { title: "Rankings" };

export default function GroupRankingsPage(props: PageProps<"/rankings">) {
  return (
    <>
      <PageHeader title="Rankings">
        <RankingTabsWithCount current="group" />
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <GroupList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/** The medal colors for the top three, and plain for the rest */
const PLACE = ["bg-meeple-yellow text-ink", "bg-slate/25 text-ink", "bg-meeple-brown/35 text-ink"];

/**
 * The group's list for one weight of game and one kind of night: every game anyone's ranked, by
 * how much of each person's list it beats. Each person's column is shaded by how high they put
 * it, so where the group agrees and where it splits shows at a glance.
 */
async function GroupList({ searchParams }: { searchParams: PageProps<"/rankings">["searchParams"] }) {
  const me = await requireUser();
  const params = await searchParams;
  const tier = tierParam(params.tier);
  // Each kind of night has its own group list, from the people who come to it. A casual account
  // only has theirs: the core group's list isn't there for them, and neither is the switch
  const member = me.access === "member";
  const night = !member ? "casual" : CASUAL_NIGHT ? (nightParam(params.night) ?? "core") : "core";
  const [lists, group, members, toRank] = await Promise.all([getNightRankingLists(tier, night), getGroupRanking(tier, undefined, night), getMembers(night), getNewToRank(me.id, me.playerId)]);
  // Who's in the list, you first
  const voters = members.filter((m) => lists[m.id]?.length).sort((a, b) => Number(b.id === me.id) - Number(a.id === me.id));
  const waiting = toRank.filter((g) => g.tier === tier);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <TierSwitch current={tier} path="/rankings" night={night} />
          <span className="text-sm text-slate">{tier === "heavy" ? `BGG weight ${HEAVY_WEIGHT} and up` : `Under BGG weight ${HEAVY_WEIGHT}`}</span>
        </div>
        {CASUAL_NIGHT && member && <NightSwitch current={night} href={(n) => tierHref("/rankings", tier, n)} />}
      </div>

      {waiting.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-meeple-yellow/70 bg-meeple-yellow/10 px-4 py-3">
          <ListOrdered className="size-5 shrink-0 text-ink" aria-hidden />
          <p className="min-w-0 flex-1 basis-48 text-sm">
            <strong className="font-semibold">You&apos;ve played {waiting.length === 1 ? "a game" : `${waiting.length} games`} that aren&apos;t in your list yet:</strong>{" "}
            {listNames(waiting.slice(0, 3).map((g) => g.name))}
            {waiting.length > 3 && ` and ${waiting.length - 3} more`}.
          </p>
          <Link href={tierHref("/rankings/mine", tier)} className={buttonClass("primary", "py-1.5")}>
            Rank {waiting.length === 1 ? "it" : "them"}
          </Link>
        </div>
      )}

      {night === "casual" && member && <p className="text-sm text-slate">Everyone who&apos;s played at the {inSentence(NIGHT_NAMES.casual)} in the last year.</p>}

      {group.length === 0 ? (
        <Empty>
          {night === "casual"
            ? `Once people who come to the ${inSentence(NIGHT_NAMES.casual)} rank games, its list shows up here.`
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
                      <span className="max-w-14 truncate">{v.id === me.id ? "You" : v.name}</span>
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
                const mine = r.positions[me.id];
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
      {group.length > 0 && (
        <p className="max-w-2xl text-sm text-slate">
          <strong className="font-semibold text-ink">Beats</strong> is how much of each person&apos;s list a game is ranked above, on average. A game few people have ranked is pulled
          toward 50%. <TextLink href="/about#rankings">How it works</TextLink>
        </p>
      )}
    </div>
  );
}
