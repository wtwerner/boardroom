import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { count, eq } from "drizzle-orm";
import { CASUAL_NIGHT, DEMO, DISCORD_BOT, DISCORD_SIGN_IN, NIGHT_NAMES, PASSWORD_SIGN_IN } from "@/config";
import { db, schema } from "@/db";
import { DemoNote, PageHeader, Panel, Section, Skeleton, buttonClass } from "@/components/ui";
import { previewCasual } from "@/app/actions";
import { inSentence } from "@/lib/text";
import { canManageGroup, requireUser } from "@/lib/session";
import { hasBggToken } from "@/lib/bgg";
import { getSiteSetup } from "@/lib/site-setup-store";
import { emailReady } from "@/lib/email";
import { isPlaceholderEmail } from "@/lib/join";
import { AddPassword, ConnectDiscord, ConnectError, ConfirmEmail, EmailForm, EmailUpdates, PasswordForm } from "./account-forms";
import { anyServerMemberCanSignIn, postsNights } from "@/lib/discord";
import { BgaForm, BggForm, CalendarSync, ColorPicker, CsvForm, RenamePlayerForm, SignOutButton } from "./settings-forms";
import { type NavGroup, SettingsNav } from "./settings-nav";
import { PeopleAndAccess } from "./access/people";
import { GroupSettings, Loading, SetupChecklist, groupSections } from "./group/sections";
import { Players } from "./players/section";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const me = await requireUser();
  // A casual account has their own things here: name, color, calendar and collection
  const member = me.access === "member";
  const [[owned], [bga], canManage, admins, myCalendar, [account], logins] = await Promise.all([
    db
      .select({ n: count() })
      .from(schema.collectionItem)
      .where(eq(schema.collectionItem.userId, me.id)),
    db
      .select({ username: schema.user.bgaUsername, premium: schema.user.bgaPremium })
      .from(schema.user)
      .where(eq(schema.user.id, me.id)),
    canManageGroup(),
    db.select({ name: schema.user.name }).from(schema.user).where(eq(schema.user.isAdmin, true)),
    me.playerId ? db.query.player.findFirst({ where: eq(schema.player.id, me.playerId), columns: { calendarToken: true } }) : null,
    db
      .select({ email: schema.user.email, verified: schema.user.emailVerified, updates: schema.user.emailUpdates, too: schema.user.emailToo, discordId: schema.user.discordId })
      .from(schema.user)
      .where(eq(schema.user.id, me.id)),
    db.select({ provider: schema.account.providerId }).from(schema.account).where(eq(schema.account.userId, me.id)),
  ]);
  const setup = canManage && member && !DEMO ? (await getSiteSetup()).progress : null;
  const hasPassword = logins.some((x) => x.provider === "credential");
  const hasDiscord = logins.some((x) => x.provider === "discord");
  const showAccount = !DEMO && Boolean(account) && (hasPassword || PASSWORD_SIGN_IN || (DISCORD_SIGN_IN && !hasDiscord) || emailReady());

  const nav: NavGroup[] = [
    {
      title: "Your settings",
      items: [
        { id: "you", label: me.playerId ? "Name and color" : "Color" },
        ...(showAccount ? [{ id: "email", label: "Sign-in and email" }] : []),
        ...(me.playerId ? [{ id: "calendar", label: "Calendar" }] : []),
        { id: "bgg", label: "BoardGameGeek" },
        { id: "bga", label: "Board Game Arena" },
      ],
    },
    ...(member
      ? [
          {
            title: "Group settings",
            items: [
              ...(setup && !setup.ready ? [{ id: "setup", label: "Get the site ready" }] : []),
              ...(canManage ? groupSections() : []),
              { id: "players", label: "Players" },
              ...(canManage ? [{ id: "people", label: "People and access" }] : []),
              ...(CASUAL_NIGHT ? [{ id: "preview", label: `${NIGHT_NAMES.casual} preview` }] : []),
            ],
          },
        ]
      : []),
  ];

  return (
    <div className="lg:grid lg:grid-cols-[11rem_minmax(0,42rem)] lg:gap-12">
      <SettingsNav groups={nav} />
      <div className="min-w-0 space-y-12">
        {member && anyServerMemberCanSignIn() && (
          <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
            <strong>Anyone in the Discord server can sign in here</strong>, and everyone who signs in can edit and delete plays. That&apos;s fine if the server is
            just your group. If it isn&apos;t, give the group a role and{" "}
            {canManage ? (
              <>
                choose it as the{" "}
                <a href="#discord" className="text-accent underline-offset-4 hover:underline">
                  member role
                </a>
                .
              </>
            ) : (
              "ask an admin to choose it as the member role."
            )}
          </p>
        )}
        {setup && !setup.ready && (
          <a
            href="#setup"
            className="flex items-center justify-between gap-3 rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm hover:border-meeple-yellow"
          >
            <span>
              <strong>Finish setting up the site.</strong> {setup.done} of {setup.total} steps done.
            </span>
            <span aria-hidden className="text-slate">
              ↓
            </span>
          </a>
        )}

        <section aria-labelledby="your-settings" className="space-y-10">
          <PartHeading id="your-settings" title="Your settings">
            New here? The{" "}
            <Link href="/welcome" className="text-accent underline-offset-4 hover:underline">
              setup guide
            </Link>{" "}
            walks you through rating and ranking games, and adding your BGG collection and Board Game Arena name.
          </PartHeading>

        <Section id="you" title={me.playerId ? "Name and color" : "Color"} level={3} className="scroll-mt-20 lg:scroll-mt-6">
          <Panel className="space-y-4 p-4">
            {me.playerId && (
              <div>
                <p className="mb-2 text-sm text-slate">
                  The name everyone sees on plays and rankings. {hasDiscord && "It starts as your Discord name, but most people here go by their first name."}
                </p>
                <RenamePlayerForm players={[{ id: me.playerId, name: me.name }]} myPlayerId={me.playerId} label="Your name" />
              </div>
            )}
            <div className={me.playerId ? "border-t border-line pt-4" : undefined}>
              <p className="mb-3 text-sm text-slate">Your meeple color goes beside your name on plays and rankings, and around your picture. Others can pick the same color.</p>
              <ColorPicker current={me.color} />
            </div>
          </Panel>
        </Section>

        {showAccount && account && (
          <Section id="email" title="Sign-in and email" level={3} className="scroll-mt-20 lg:scroll-mt-6">
            <Panel className="space-y-5 p-4">
              {hasPassword && PASSWORD_SIGN_IN && (
                <>
                  <EmailForm email={account.email} />
                  <div className="border-t border-line pt-4">
                    <PasswordForm />
                  </div>
                </>
              )}
              {PASSWORD_SIGN_IN && !hasPassword && (
                <div className="border-t border-line pt-4 first:border-0 first:pt-0">
                  <AddPassword />
                </div>
              )}
              {DISCORD_SIGN_IN && !hasDiscord && (
                <div className="space-y-3 border-t border-line pt-4 first:border-0 first:pt-0">
                  <ConnectError />
                  <ConnectDiscord />
                </div>
              )}
              {emailReady() && !isPlaceholderEmail(account.email) && (
                <div className="space-y-3 border-t border-line pt-4 first:border-0 first:pt-0">
                  {account.verified ? (
                    <EmailUpdates
                      on={account.updates}
                      too={account.too}
                      discord={DISCORD_BOT && Boolean(account.discordId) && postsNights(me.access === "member" ? "core" : "casual")}
                      email={account.email}
                    />
                  ) : (
                    <ConfirmEmail email={account.email} password={hasPassword} />
                  )}
                </div>
              )}
            </Panel>
          </Section>
        )}

        {me.playerId && (
          <Section id="calendar" title="Calendar" level={3} className="scroll-mt-20 lg:scroll-mt-6">
            <Panel className="space-y-3 p-4">
              <p className="text-sm text-slate">Get every event you say Going or Maybe to in your phone&apos;s calendar. It updates when an event moves or is called off.</p>
              <CalendarSync hasLink={Boolean(myCalendar?.calendarToken)} />
            </Panel>
          </Section>
        )}

        <Section id="bgg" title="BoardGameGeek collection" level={3} className="scroll-mt-20 lg:scroll-mt-6">
          <Panel className="space-y-5 p-4">
            <p className="text-sm text-slate">The games you own, from your collection on boardgamegeek.com.</p>
            <div>
              <BggForm username={me.bggUsername} />
              <p className="mt-2 text-sm text-slate">
                {owned.n
                  ? member
                    ? `${owned.n} of your games are on the group's shelf. `
                    : `${owned.n} of your games can be brought to the ${inSentence(NIGHT_NAMES.casual)}. `
                  : ""}
                {hasBggToken() ? "Your collection syncs every night." : "Your collection will sync every night once the site has a BGG API token. Until then, import a CSV."}
              </p>
            </div>
            <details className="border-t border-line pt-4" open={!hasBggToken()}>
              <summary className="cursor-pointer text-sm font-semibold">Import a CSV instead</summary>
              <p className="mt-1 mb-3 text-sm text-slate">
                On BGG, open your collection and choose <em>Download</em> (in the table options). Upload that file here. It replaces the games you have on the shelf now.
              </p>
              <CsvForm />
            </details>
          </Panel>
        </Section>

        <Section id="bga" title="Board Game Arena" level={3} className="scroll-mt-20 lg:scroll-mt-6">
          <Panel className="p-4">
            <p className="mb-3 text-sm text-slate">Your name on boardgamearena.com, for playing online. It&apos;s a different site from BoardGameGeek.</p>
            <BgaForm username={bga?.username ?? null} premium={bga?.premium ?? false} />
            <p className="mt-2 text-sm text-slate">
              It&apos;s shown on the{" "}
              <Link href="/online" className="text-accent underline-offset-4 hover:underline">
                Online
              </Link>{" "}
              page so others can find you. For a Premium game, only the person who opens the table needs Premium.
            </p>
          </Panel>
        </Section>

        </section>

        {member && (
          <section aria-labelledby="group-settings" className="space-y-10 border-t border-line pt-10">
            <PartHeading id="group-settings" title="Group settings">
              {canManage ? (
                "These are for everyone in the group. Each part saves on its own."
              ) : (
                <>
                  Only admins can change most of these. {admins.length === 1 ? "Admin" : "Admins"}: {admins.map((a) => a.name).join(", ")}.
                </>
              )}
            </PartHeading>
            {canManage && DEMO && (
              <DemoNote>You can&apos;t change these on the demo, since everyone trying it shares one group. On your own group&apos;s site, admins can.</DemoNote>
            )}
            {canManage && !admins.length && (
              <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
                <strong>No one is an admin yet</strong>, so any member can change these settings. Make yourself an admin under{" "}
                <a href="#admins" className="text-accent underline-offset-4 hover:underline">
                  Admins
                </a>{" "}
                so only admins can.
              </p>
            )}
            {canManage && (
              <Suspense fallback={<Loading className="h-64" />}>
                <SetupChecklist />
              </Suspense>
            )}
            {canManage && <GroupSettings meId={me.id} />}

            <Section id="players" title="Players" level={3} className="scroll-mt-20 lg:scroll-mt-6">
              <p className="-mt-1 mb-4 text-sm text-slate">
                Everyone in the play log. Any member can merge two names for one person, split one name between two people, or fix a guest&apos;s name.
              </p>
              <Suspense fallback={<Loading className="h-64" />}>
                <Players myPlayerId={me.playerId} />
              </Suspense>
            </Section>

            {canManage && (
              <Section id="people" title="People and access" level={3} className="scroll-mt-20 lg:scroll-mt-6">
                <Suspense fallback={<Loading className="h-64" />}>
                  <PeopleAndAccess />
                </Suspense>
              </Section>
            )}

            {CASUAL_NIGHT && (
              <Section id="preview" title={`See it as a ${inSentence(NIGHT_NAMES.casual)} player`} level={3} className="scroll-mt-20 lg:scroll-mt-6">
                <Panel className="space-y-3 p-4">
                <p className="text-sm text-slate">
                  What someone with a {inSentence(NIGHT_NAMES.casual)} account sees: everything except the {inSentence(NIGHT_NAMES.core)}&apos;s events, plays and group
                  list, with their own ratings and collection.
                  While you look, you can only do what they can. Only you see this, and a bar at the top takes you back.
                </p>
                <form action={previewCasual.bind(null, true)} data-leaves>
                  <button className={buttonClass("secondary")}>Start preview</button>
                </form>
                </Panel>
              </Section>
            )}
          </section>
        )}

        <SignOutButton />
      </div>
    </div>
  );
}

/** "Your settings" and "Group settings": the page's two parts, and what each is for */
function PartHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div>
      <h2 id={id} className="font-display text-2xl sm:text-3xl">
        {title}
      </h2>
      {children && <p className="mt-2 text-sm text-slate">{children}</p>}
    </div>
  );
}
