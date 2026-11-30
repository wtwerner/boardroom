import type { Metadata } from "next";
import { Suspense } from "react";
import { ArrowUpRight } from "lucide-react";
import { notFound } from "next/navigation";
import { DEMO, DISCORD_BOT, DISCORD_SIGN_IN, SETTINGS } from "@/config";
import { Panel, Skeleton } from "@/components/ui";
import { hasInteractions, listGuildChannels, listGuildRoles } from "@/lib/discord";
import { SETUP_DOCS } from "@/lib/site-setup";
import { DiscordForm } from "../group-forms";
import { AdminsOnly, DemoReadOnly, groupSettingsViewer } from "../shared";

export const metadata: Metadata = { title: "Discord · Group settings" };

export default function DiscordSettingsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Discord />
    </Suspense>
  );
}

async function Discord() {
  const { canManage, admins } = await groupSettingsViewer();
  if (!canManage) return <AdminsOnly admins={admins} />;
  // Only a site with Discord mentions it
  if (!DISCORD_BOT && !DISCORD_SIGN_IN) notFound();
  if (!DISCORD_BOT) return <NotConnected />;
  const [channels, roles] = await Promise.all([listGuildChannels(), listGuildRoles()]);

  return (
    <div className="space-y-8">
      <DemoReadOnly />
      {!channels.length && (
        <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
          <strong>The bot can&apos;t see the server&apos;s channels</strong>, so these take ids instead. Check the bot is in the server and can view its channels,
          then come back to pick from a list.
        </p>
      )}
      <DiscordForm settings={SETTINGS} discord={{ channels, roles, interactions: hasInteractions() }} readOnly={DEMO} />
    </div>
  );
}

/** For a group that signs in with Discord but has no bot in its server: what the bot would do, and where the steps are */
function NotConnected() {
  return (
    <Panel className="space-y-3 p-4 text-sm">
      <h2 className="font-wide text-lg">The bot isn&apos;t in the server</h2>
      <p className="text-slate">People sign in with Discord, but without the bot in the group&apos;s server nothing&apos;s posted there. With it, the site:</p>
      <ul className="list-disc space-y-1 pl-5 text-slate">
        <li>posts each event with buttons to answer, and pings people before it starts</li>
        <li>posts the night&apos;s plays, and reads plays people write there by hand</li>
        <li>keeps a member role in step with who&apos;s a member here</li>
      </ul>
      <p className="text-slate">The server&apos;s owner adds the bot from the same Discord application, and you add its token and the server&apos;s id to the site&apos;s environment variables and redeploy.</p>
      <a
        href={SETUP_DOCS.replace("#readme", "#adding-discord")}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-0.5 font-medium text-accent underline-offset-4 hover:underline"
      >
        How to add it <ArrowUpRight className="size-3.5" aria-hidden />
      </a>
    </Panel>
  );
}
