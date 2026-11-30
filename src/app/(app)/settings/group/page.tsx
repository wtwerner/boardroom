import type { Metadata } from "next";
import { Suspense } from "react";
import { DEMO, DISCORD_BOT, SETTINGS } from "@/config";
import { Panel, Skeleton } from "@/components/ui";
import { getSiteSetup } from "@/lib/site-setup-store";
import { AdminList, GeneralForm } from "./group-forms";
import { AdminsOnly, DemoReadOnly, groupSettingsViewer } from "./shared";
import { SiteChecklist } from "./site-checklist";

export const metadata: Metadata = { title: "Group settings" };

export default function GeneralSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <General />
    </Suspense>
  );
}

async function General() {
  const { me, canManage, members, admins } = await groupSettingsViewer();
  if (!canManage) return <AdminsOnly admins={admins} />;
  const setup = DEMO ? null : await getSiteSetup();

  return (
    <div className="space-y-10">
      <DemoReadOnly />
      {setup && <SiteChecklist steps={setup.steps} progress={setup.progress} />}
      {!admins.length && (
        <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
          <strong>No one is an admin yet</strong>, so any member can change these settings. Make yourself an admin below so only admins can.
        </p>
      )}

      <GeneralForm
        settings={SETTINGS}
        timeZones={["UTC", ...Intl.supportedValuesOf("timeZone").filter((tz) => tz !== "UTC")]}
        discord={DISCORD_BOT}
        readOnly={DEMO}
      />

      <section id="admins" className="scroll-mt-6">
        <h2 className="font-wide text-lg">Admins</h2>
        <p className="mt-1 text-sm text-slate">Admins can change Group settings, invite people, and make other members admins.</p>
        <Panel className="mt-3 p-4">
          <AdminList members={members} meId={me.id} readOnly={DEMO} />
        </Panel>
      </section>
    </div>
  );
}
