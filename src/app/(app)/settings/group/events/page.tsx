import type { Metadata } from "next";
import { Suspense } from "react";
import { DEMO, DISCORD_BOT, SETTINGS } from "@/config";
import { Skeleton } from "@/components/ui";
import { postsNights } from "@/lib/discord";
import { emailReady } from "@/lib/email";
import { localDate } from "@/lib/nights";
import { getSiteFacts } from "@/lib/site-setup-store";
import { siteSteps } from "@/lib/site-setup";
import { EventsForm } from "../group-forms";
import { AdminsOnly, DemoReadOnly, groupSettingsViewer } from "../shared";

export const metadata: Metadata = { title: "Events · Group settings" };

export default function EventsSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Events />
    </Suspense>
  );
}

async function Events() {
  const { canManage, admins } = await groupSettingsViewer();
  if (!canManage) return <AdminsOnly admins={admins} />;
  const tick = DEMO ? null : siteSteps(await getSiteFacts()).find((s) => s.key === "tick")!;
  const how = postsNights("core") ? "with a reply on the event's post in Discord" : emailReady() ? "by email" : "by email, once email is set up";

  return (
    <div className="space-y-8">
      <DemoReadOnly />
      <EventsForm
        settings={SETTINGS}
        sampleDate={localDate(new Date())}
        reminder={{ how, warning: tick && !tick.done ? tick.detail : null, href: tick?.href ?? "" }}
        discord={DISCORD_BOT}
        readOnly={DEMO}
      />
    </div>
  );
}
