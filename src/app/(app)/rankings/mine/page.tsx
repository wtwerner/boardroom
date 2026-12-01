import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { getGroupRanking, getMyRanking, getRankingPool } from "@/lib/queries";
import { HEAVY_WEIGHT, TIER_LABEL } from "@/lib/tier";
import { CASUAL_NIGHT } from "@/config";
import { TIERS } from "@/db/enums";
import { MyRankings } from "../ranking-editor";
import { tierHref, tierParam } from "../tabs";
import { TasteLede } from "../uses";

export const metadata: Metadata = { title: "Your ranking" };

export default function MyRankingPage(props: PageProps<"/rankings/mine">) {
  return (
    <>
      <PageHeader title="Your ranking" back={{ href: "/rankings", label: "Rankings" }} lede={<TasteLede kind="rank" />} />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Mine searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/**
 * Your own lists, heavy and light: every game you've played, best first, new ones placed by a few
 * "this or that?" questions, and where the group puts each one beside it
 */
async function Mine({ searchParams }: { searchParams: PageProps<"/rankings/mine">["searchParams"] }) {
  const me = await requireUser();
  const first = tierParam((await searchParams).tier);
  const night = me.access === "member" ? "core" : "casual";
  const lists = await Promise.all(
    TIERS.map(async (tier) => {
      const [mine, group] = await Promise.all([getMyRanking(me.id, tier), getGroupRanking(tier, undefined, night)]);
      const games = await getRankingPool(me.id, me.playerId, mine, tier);
      return {
        tier,
        label: TIER_LABEL[tier],
        caption: tier === "heavy" ? `BGG weight ${HEAVY_WEIGHT} and up${CASUAL_NIGHT ? ", at any kind of event" : ""}` : `Under BGG weight ${HEAVY_WEIGHT}`,
        games,
        initial: mine,
        groupRank: Object.fromEntries(group.map((r, i) => [r.gameId, i + 1])),
        replay: games.length >= 2 ? tierHref("/rankings/replay", tier) : null,
      };
    }),
  );

  return (
    <div className="space-y-8">
      <p className="max-w-2xl text-sm text-slate">
        Drag a game to move it.{me.access === "member" && " To move one to the other list, open its page."}
      </p>
      <MyRankings lists={lists} first={first} />
    </div>
  );
}
