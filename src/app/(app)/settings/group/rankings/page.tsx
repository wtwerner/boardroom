import type { Metadata } from "next";
import { Suspense } from "react";
import { DEMO, SETTINGS } from "@/config";
import { Skeleton } from "@/components/ui";
import { getWeighedGames } from "@/lib/queries";
import { TIER_LABEL } from "@/lib/tier";
import { RankingsForm } from "../group-forms";
import { AdminsOnly, DemoReadOnly, groupSettingsViewer } from "../shared";

export const metadata: Metadata = { title: "Rankings · Group settings" };

export default function RankingsSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <Rankings />
    </Suspense>
  );
}

async function Rankings() {
  const { canManage, admins } = await groupSettingsViewer();
  if (!canManage) return <AdminsOnly admins={admins} />;
  return (
    <div className="space-y-8">
      <DemoReadOnly />
      <RankingsForm settings={SETTINGS} games={await getWeighedGames()} lists={TIER_LABEL} readOnly={DEMO} />
    </div>
  );
}
