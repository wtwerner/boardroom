import { type ReactNode, Suspense } from "react";
import { asc, eq } from "drizzle-orm";
import { ArrowUpRight } from "lucide-react";
import { AUTH_SECRET, DEMO, DISCORD_BOT, DISCORD_SIGN_IN, EMAIL, SETTINGS, SITE_NAME } from "@/config";
import { db, schema } from "@/db";
import { Panel, Section, Skeleton, TextLink } from "@/components/ui";
import { hasInteractions, listGuildChannels, listGuildRoles, postsNights } from "@/lib/discord";
import { emailReady } from "@/lib/email";
import { mailServerForm } from "@/lib/mail-server";
import { localDate } from "@/lib/nights";
import { getWeighedGames } from "@/lib/queries";
import { canManageGroup, requireUser } from "@/lib/session";
import { readMailServer } from "@/lib/settings-store";
import { SETUP_DOCS, siteProgress, siteSteps } from "@/lib/site-setup";
import { getSiteFacts } from "@/lib/site-setup-store";
import { TIER_LABEL } from "@/lib/tier";
import { AdminList, DiscordForm, EventsForm, GeneralForm, JoiningForm, RankingsForm } from "./group-forms";
import { MailServerSettings } from "./mail-server-form";
import { SiteChecklist } from "./site-checklist";

/** Group settings' sections, in the order they're on Settings and in its list */
export function groupSections() {
  return [
    { id: "general", label: "General" },
    { id: "events", label: "Events" },
    { id: "joining", label: "Joining" },
    { id: "rankings", label: "Rankings" },
    { id: "mail-server", label: "Email" },
    // Only a site with Discord mentions it
    ...(DISCORD_BOT || DISCORD_SIGN_IN ? [{ id: "discord", label: "Discord" }] : []),
    { id: "admins", label: "Admins" },
  ];
}

/** What a section shows while it loads. Settings' list waits for these to go before it stops keeping a linked section in view */
export function Loading({ className = "h-40" }: { className?: string }) {
  return (
    <div data-settings-loading>
      <Skeleton className={className} />
    </div>
  );
}

/** One section: its heading, and its content streaming in on its own */
function Part({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <Section id={id} title={title} level={3} className="scroll-mt-20 lg:scroll-mt-6">
      {intro && <p className="-mt-1 mb-3 text-sm text-slate">{intro}</p>}
      <Suspense fallback={<Loading />}>{children}</Suspense>
    </Section>
  );
}

/** Admins only (or every member, while nobody is one). The page shows these to them, and they check again */
async function mayManage() {
  const me = await requireUser();
  return me.access === "member" && (await canManageGroup());
}

/** Everything an admin sets for the group, each part saved on its own */
export async function GroupSettings({ meId }: { meId: string }) {
  if (!(await mayManage())) return null;
  const titles = Object.fromEntries(groupSections().map((s) => [s.id, s.label]));
  return (
    <>
      <Part id="general" title={titles.general}>
        <GeneralForm settings={SETTINGS} timeZones={["UTC", ...Intl.supportedValuesOf("timeZone").filter((tz) => tz !== "UTC")]} discord={DISCORD_BOT} readOnly={DEMO} />
      </Part>
      <Part id="events" title={titles.events}>
        <Events />
      </Part>
      <Part id="joining" title={titles.joining} intro={<>To make an invite link or change someone&apos;s access, see <TextLink href="#people">People and access</TextLink> below.</>}>
        <JoiningForm settings={SETTINGS} discordSignIn={DISCORD_SIGN_IN} readOnly={DEMO} />
      </Part>
      <Part id="rankings" title={titles.rankings}>
        <Rankings />
      </Part>
      <Part id="mail-server" title={titles["mail-server"]}>
        <Email />
      </Part>
      {titles.discord && (
        <Part id="discord" title={titles.discord}>
          <Discord />
        </Part>
      )}
      <Part id="admins" title={titles.admins} intro="Admins can change Group settings, invite people, and make other members admins.">
        <Admins meId={meId} />
      </Part>
    </>
  );
}

/** The checklist for getting a new site running, above the group's settings until it's done */
export async function SetupChecklist() {
  if (DEMO || !(await mayManage())) return null;
  const steps = siteSteps(await getSiteFacts());
  return (
    <div id="setup" className="scroll-mt-20 lg:scroll-mt-6">
      <SiteChecklist steps={steps} progress={siteProgress(steps)} />
    </div>
  );
}

async function Events() {
  const tick = DEMO ? null : siteSteps(await getSiteFacts()).find((s) => s.key === "tick")!;
  const how = postsNights("core") ? "with a reply on the event's post in Discord" : emailReady() ? "by email" : "by email, once email is set up";
  return (
    <EventsForm
      settings={SETTINGS}
      sampleDate={localDate(new Date())}
      reminder={{ how, warning: tick && !tick.done ? tick.detail : null, href: tick?.href ?? "" }}
      discord={DISCORD_BOT}
      readOnly={DEMO}
    />
  );
}

async function Rankings() {
  return <RankingsForm settings={SETTINGS} games={await getWeighedGames()} lists={TIER_LABEL} readOnly={DEMO} />;
}

async function Email() {
  const mailServer = await readMailServer();
  return (
    <MailServerSettings saved={DEMO ? null : mailServerForm(mailServer, AUTH_SECRET)} sending={EMAIL?.source ?? null} siteName={SITE_NAME} discord={DISCORD_BOT} readOnly={DEMO} />
  );
}

async function Discord() {
  if (!DISCORD_BOT) return <NoBot />;
  const [channels, roles] = await Promise.all([listGuildChannels(), listGuildRoles()]);
  return (
    <div className="space-y-4">
      {!channels.length && (
        <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
          <strong>The bot can&apos;t see the server&apos;s channels</strong>, so these take ids instead. Check the bot is in the server and can view its channels, then
          come back to pick from a list.
        </p>
      )}
      <DiscordForm settings={SETTINGS} discord={{ channels, roles, interactions: hasInteractions() }} readOnly={DEMO} />
    </div>
  );
}

/** For a group that signs in with Discord but has no bot in its server: what the bot would do, and where the steps are */
function NoBot() {
  return (
    <Panel className="space-y-3 p-4 text-sm">
      <p className="font-medium">The bot isn&apos;t in the server</p>
      <p className="text-slate">People sign in with Discord, but without the bot in the group&apos;s server nothing&apos;s posted there. With it, the site:</p>
      <ul className="list-disc space-y-1 pl-5 text-slate">
        <li>posts each event with buttons to answer, and pings people before it starts</li>
        <li>posts the night&apos;s plays, and reads plays people write there by hand</li>
        <li>keeps a member role in step with who&apos;s a member here</li>
      </ul>
      <p className="text-slate">
        The server&apos;s owner adds the bot from the same Discord application, and you add its token and the server&apos;s id to the site&apos;s environment variables
        and redeploy.
      </p>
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

async function Admins({ meId }: { meId: string }) {
  const members = await db
    .select({ id: schema.user.id, name: schema.user.name, isAdmin: schema.user.isAdmin })
    .from(schema.user)
    .where(eq(schema.user.access, "member"))
    .orderBy(asc(schema.user.name));
  return (
    <Panel className="p-4">
      <AdminList members={members} meId={meId} readOnly={DEMO} />
    </Panel>
  );
}
