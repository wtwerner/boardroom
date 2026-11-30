import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { count, eq } from "drizzle-orm";
import { CASUAL_NIGHT, DEMO, DISCORD_BOT, DISCORD_SIGN_IN, NIGHT_NAMES, PASSWORD_SIGN_IN } from "@/config";
import { db, schema } from "@/db";
import { PageHeader, Panel, Section, Skeleton, buttonClass } from "@/components/ui";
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
      title: "You",
      items: [
        { href: "#you", label: me.playerId ? "Name and color" : "Color" },
        ...(showAccount ? [{ href: "#email", label: "Sign-in and email" }] : []),
        ...(me.playerId ? [{ href: "#calendar", label: "Calendar" }] : []),
        { href: "#bgg", label: "BoardGameGeek" },
        { href: "#bga", label: "Board Game Arena" },
      ],
    },
    ...(member
      ? [
          {
            title: "The group",
            items: [
              { href: "/settings/players", label: "Players" },
              ...(canManage ? [{ href: "/settings/group", label: "Group settings" }, { href: "/settings/access", label: "People and access" }] : []),
            ],
          },
        ]
      : []),
  ];


  const card = "flex items-center justify-between gap-3 px-4 py-3 hover:bg-felt-soft";
  return (
    <div className="lg:grid lg:grid-cols-[10rem_minmax(0,42rem)] lg:gap-10">
      <SettingsNav groups={nav} also={member ? ["group"] : []} />
      <div className="min-w-0 space-y-10">
        {member && anyServerMemberCanSignIn() && (
          <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
            <strong>Anyone in the Discord server can sign in here</strong>, and everyone who signs in can edit and delete plays. That&apos;s fine if the server is
            just your group. If it isn&apos;t, give the group a role and {canManage ? "choose it" : "ask an admin to choose it"} as the member role on{" "}
            <Link href="/settings/group/discord" className="text-accent underline-offset-4 hover:underline">
              Group settings
            </Link>
            .
          </p>
        )}
        {setup && !setup.ready && (
          <Link
            href="/settings/group"
            className="flex items-center justify-between gap-3 rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm hover:border-meeple-yellow"
          >
            <span>
              <strong>Finish setting up the site.</strong> {setup.done} of {setup.total} steps done.
            </span>
            <span aria-hidden className="text-slate">
              →
            </span>
          </Link>
        )}

        <p className="text-sm text-slate">
          New here? The{" "}
          <Link href="/welcome" className="text-accent underline-offset-4 hover:underline">
            setup guide
          </Link>{" "}
          walks you through rating and ranking games, and adding your BGG collection and Board Game Arena name.
        </p>

        <Section id="you" title={me.playerId ? "Name and color" : "Color"} className="scroll-mt-6">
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
          <Section id="email" title="Sign-in and email" className="scroll-mt-6">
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
          <Section id="calendar" title="Calendar" className="scroll-mt-6">
            <Panel className="space-y-3 p-4">
              <p className="text-sm text-slate">Get every event you say Going or Maybe to in your phone&apos;s calendar. It updates when an event moves or is called off.</p>
              <CalendarSync hasLink={Boolean(myCalendar?.calendarToken)} />
            </Panel>
          </Section>
        )}

        <Section id="bgg" title="BoardGameGeek collection" className="scroll-mt-6">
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

        <Section id="bga" title="Board Game Arena" className="scroll-mt-6">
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

        {member && (
          <Section id="group" title="The group" className="scroll-mt-6">
            <Panel className="divide-y divide-line overflow-hidden">
              <Link href="/settings/players" className={card}>
                <span>
                  <span className="block font-medium">Players</span>
                  <span className="block text-sm text-slate">
                    Everyone in the play log. Merge two names for one person, split one name between two people, or fix a guest&apos;s name{DISCORD_BOT && ". Link people to Discord"}.
                  </span>
                </span>
                <span aria-hidden className="text-slate">
                  →
                </span>
              </Link>
              {canManage && (
                <>
                  <Link href="/settings/group" className={card}>
                    <span>
                      <span className="block font-medium">Group settings</span>
                      <span className="block text-sm text-slate">
                        Site name, time zone, events, invites, rankings, email{DISCORD_BOT && ", Discord channels"} and admins.
                      </span>
                    </span>
                    <span aria-hidden className="text-slate">
                      →
                    </span>
                  </Link>
                  <Link href="/settings/access" className={card}>
                    <span>
                      <span className="block font-medium">People and access</span>
                      <span className="block text-sm text-slate">
                        {PASSWORD_SIGN_IN ? "Invite people and choose" : "Choose"} who&apos;s a member{CASUAL_NIGHT && `, who has a ${inSentence(NIGHT_NAMES.casual)} account`}{" "}
                        and who&apos;s an admin.
                      </span>
                    </span>
                    <span aria-hidden className="text-slate">
                      →
                    </span>
                  </Link>
                </>
              )}
            </Panel>
            {!canManage && (
              <p className="mt-3 text-sm text-slate">
                Only admins can change Group settings. {admins.length === 1 ? "Admin" : "Admins"}: {admins.map((a) => a.name).join(", ")}.
              </p>
            )}
            {CASUAL_NIGHT && (
              <Panel id="preview" className="mt-4 scroll-mt-6 space-y-3 p-4">
                <h3 className="text-sm font-semibold">See it as a {inSentence(NIGHT_NAMES.casual)} player</h3>
                <p className="text-sm text-slate">
                  What someone with a {inSentence(NIGHT_NAMES.casual)} account sees: everything except the {inSentence(NIGHT_NAMES.core)}&apos;s events, plays and group
                  list, with their own ratings and collection.
                  While you look, you can only do what they can. Only you see this, and a bar at the top takes you back.
                </p>
                <form action={previewCasual.bind(null, true)}>
                  <button className={buttonClass("secondary")}>Start preview</button>
                </form>
              </Panel>
            )}
          </Section>
        )}

        <SignOutButton />
      </div>
    </div>
  );
}
