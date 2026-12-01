import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton, TextLink } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getGroupRanking, getMyRanking, getNewToRank, getRankingPool } from "@/lib/queries";
import { HEAVY_WEIGHT, TIER_LABEL } from "@/lib/tier";
import { CASUAL_NIGHT } from "@/config";
import { TIERS, type Tier } from "@/db/enums";
import { RankingEditor } from "../ranking-editor";
import { TierSwitch, tierHref, tierParam } from "../tabs";
import { RankingTabsWithCount } from "../tabs-count";

export const metadata: Metadata = { title: "Your ranking" };

export default function MyRankingPage(props: PageProps<"/rankings/mine">) {
  return (
    <>
      <PageHeader title="Rankings">
        <RankingTabsWithCount current="mine" />
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Mine searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/**
 * Your own list for one weight of game: every one you've played, best first, with the new ones
 * placed by a few "this or that?" questions, and where the group puts each one beside it
 */
async function Mine({ searchParams }: { searchParams: PageProps<"/rankings/mine">["searchParams"] }) {
  const me = await requireUser();
  const tier = tierParam((await searchParams).tier);
  const [mine, toRank, group] = await Promise.all([getMyRanking(me.id, tier), getNewToRank(me.id, me.playerId), getGroupRanking(tier, undefined, me.access === "member" ? "core" : "casual")]);
  const games = await getRankingPool(me.id, me.playerId, mine, tier);
  const waiting = Object.fromEntries(TIERS.map((t) => [t, toRank.filter((g) => g.tier === t).length])) as Record<Tier, number>;
  // Each list is ranked on its own, so finishing one is easy to mistake for finishing both
  const other = TIERS.find((t) => t !== tier)!;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <TierSwitch current={tier} path="/rankings/mine" waiting={waiting} />
        <span className="text-sm text-slate">
          {tier === "heavy" ? `BGG weight ${HEAVY_WEIGHT} and up${CASUAL_NIGHT ? ", at any kind of event" : ""}` : `Under BGG weight ${HEAVY_WEIGHT}`}
          {me.access === "member" && ". A game in the wrong list moves from its page."}
        </span>
      </div>
      {waiting[tier] === 0 && waiting[other] > 0 && (
        <p className="w-fit rounded-lg border border-meeple-yellow/70 bg-meeple-yellow/10 px-3 py-2 text-sm">
          Nothing new to place here, but {waiting[other] === 1 ? "a game you've played is" : `${waiting[other]} games you've played are`} waiting in{" "}
          <strong className="font-semibold">{TIER_LABEL[other]}</strong>. <TextLink href={tierHref("/rankings/mine", other)}>Rank {waiting[other] === 1 ? "it" : "them"} next</TextLink>
        </p>
      )}
      <RankingEditor
        key={tier}
        tier={tier}
        games={games}
        initial={mine}
        groupRank={Object.fromEntries(group.map((r, i) => [r.gameId, i + 1]))}
        replay={games.length >= 2 ? tierHref("/rankings/replay", tier) : null}
      />
    </div>
  );
}
