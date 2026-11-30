import type { Metadata } from "next";
import { Suspense } from "react";
import { ArrowUpRight } from "lucide-react";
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
  if (!DISCORD_BOT) return <NotConnected signIn={DISCORD_SIGN_IN} />;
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

/** For a group without Discord: what connecting it would do, and where the steps are */
function NotConnected({ signIn }: { signIn: boolean }) {
  return (
    <Panel className="space-y-3 p-4 text-sm">
      <h2 className="font-wide text-lg">Discord isn&apos;t connected</h2>
      <p className="text-slate">
        {signIn
          ? "People can sign in with Discord, but the site has no bot in the group's server yet, so nothing's posted there."
          : "The site works without it. If the group talks on Discord, connecting it lets people sign in with Discord, and:"}
      </p>
      <ul className="list-disc space-y-1 pl-5 text-slate">
        <li>posts each event with buttons to answer, and pings people before it starts</li>
        <li>posts the night&apos;s plays, and reads plays people write there by hand</li>
        <li>keeps a member role in step with who&apos;s a member here</li>
      </ul>
      <p className="text-slate">
        You make a Discord application yourself, the server&apos;s owner adds its bot, and you add a few environment variables and redeploy. People who sign in with a
        password now keep it.
      </p>
      <a
        href={SETUP_DOCS.replace("#readme", "#adding-discord")}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-0.5 font-medium text-accent underline-offset-4 hover:underline"
      >
        How to connect it <ArrowUpRight className="size-3.5" aria-hidden />
      </a>
    </Panel>
  );
}
