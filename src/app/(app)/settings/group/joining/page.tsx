import type { Metadata } from "next";
import { Suspense } from "react";
import { DEMO, DISCORD_SIGN_IN, SETTINGS } from "@/config";
import { Skeleton, TextLink } from "@/components/ui";
import { JoiningForm } from "../group-forms";
import { AdminsOnly, DemoReadOnly, groupSettingsViewer } from "../shared";

export const metadata: Metadata = { title: "Joining · Group settings" };

export default function JoiningSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <Joining />
    </Suspense>
  );
}

async function Joining() {
  const { canManage, admins } = await groupSettingsViewer();
  if (!canManage) return <AdminsOnly admins={admins} />;
  return (
    <div className="space-y-8">
      <DemoReadOnly />
      <p className="text-sm text-slate">
        How people get onto the site. To make an invite link, or to move someone up, down or off the site, go to{" "}
        <TextLink href="/settings/access">People and access</TextLink>.
      </p>
      <JoiningForm settings={SETTINGS} discordSignIn={DISCORD_SIGN_IN} readOnly={DEMO} />
    </div>
  );
}
