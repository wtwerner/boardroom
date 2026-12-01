import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { getNewToRank } from "@/lib/queries";
import { RankingTabs } from "./tabs";

/** The tabs, with how many games you've played are waiting for your ranking on Yours */
export function RankingTabsWithCount({ current }: { current: "group" | "mine" | "rate" }) {
  return (
    <Suspense fallback={<RankingTabs current={current} />}>
      <Counted current={current} />
    </Suspense>
  );
}

async function Counted({ current }: { current: "group" | "mine" | "rate" }) {
  const me = await requireUser();
  const waiting = (await getNewToRank(me.id, me.playerId)).length;
  return <RankingTabs current={current} waiting={waiting} />;
}
