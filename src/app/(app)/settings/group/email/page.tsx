import type { Metadata } from "next";
import { Suspense } from "react";
import { AUTH_SECRET, DEMO, DISCORD_BOT, EMAIL, SITE_NAME } from "@/config";
import { Skeleton } from "@/components/ui";
import { mailServerForm } from "@/lib/mail-server";
import { readMailServer } from "@/lib/settings-store";
import { MailServerSettings } from "../mail-server-form";
import { AdminsOnly, DemoReadOnly, groupSettingsViewer } from "../shared";

export const metadata: Metadata = { title: "Email · Group settings" };

export default function EmailSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Email />
    </Suspense>
  );
}

async function Email() {
  const { canManage, admins } = await groupSettingsViewer();
  if (!canManage) return <AdminsOnly admins={admins} />;
  const mailServer = await readMailServer();
  return (
    <div className="space-y-8">
      <DemoReadOnly />
      <MailServerSettings
        saved={DEMO ? null : mailServerForm(mailServer, AUTH_SECRET)}
        sending={EMAIL?.source ?? null}
        siteName={SITE_NAME}
        discord={DISCORD_BOT}
        readOnly={DEMO}
      />
    </div>
  );
}
