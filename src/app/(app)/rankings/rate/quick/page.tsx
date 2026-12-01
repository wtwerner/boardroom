import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader, Skeleton, TextLink } from "@/components/ui";
import { getQuickRateQueue } from "@/lib/recommend";
import { requireUser } from "@/lib/session";
import { QuickRate } from "./quick-rate";

export const metadata: Metadata = { title: "Quick rate" };

export default function QuickRatePage() {
  return (
    <>
      <PageHeader title="Quick rate">
        <TextLink href="/rankings/rate" className="text-sm">
          All your ratings
        </TextLink>
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-[28rem] max-w-md" />}>
        <Queue />
      </Suspense>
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
