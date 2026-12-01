import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton, TextLink } from "@/components/ui";
import { getQuickRateQueue } from "@/lib/recommend";
import { requireUser } from "@/lib/session";
import { RankingTabsWithCount } from "../../tabs-count";
import { QuickRate } from "./quick-rate";

export const metadata: Metadata = { title: "Quick rate" };

export default function QuickRatePage() {
  return (
    <>
      <PageHeader title="Rankings">
        <RankingTabsWithCount current="rate" />
      </PageHeader>
      <div className="max-w-md space-y-4">
        <div className="space-y-1">
          <p className="text-sm">
            <TextLink href="/rankings/rate">← Rate games</TextLink>
          </p>
          <h2 className="font-wide text-xl">Quick rate</h2>
          <p className="text-sm text-slate">Games you may have played, anywhere. The ones that would sharpen your picks most come first.</p>
        </div>
        <Suspense fallback={<Skeleton className="h-[28rem]" />}>
          <Queue />
        </Suspense>
      </div>
    </>
  );
}

/** A card at a time: the games whose answers would sharpen this person's picks the most */
async function Queue() {
  const me = await requireUser();
  const games = await getQuickRateQueue(me.id, me.access === "member" ? "core" : "casual");
  // A fresh queue (Ask me more) starts a fresh round
  return <QuickRate key={games.map((g) => g.id).join()} games={games} />;
}
