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
        { href: "#you", label: "Name and color" },
        ...(showAccount ? [{ href: "#email", label: "Signing in" }] : []),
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
              <strong>The site isn&apos;t ready yet</strong>: {setup.done} of {setup.total} steps done. Finish them on Group settings.
            </span>
            <span aria-hidden className="text-slate">
              →
            </span>
          </Link>
        )}

        <Section id="you" title="You" className="scroll-mt-6">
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
              <p className="mb-3 text-sm text-slate">Your meeple color goes beside your name on plays and rankings, and around your picture. Others can pick the same one.</p>
              <ColorPicker current={me.color} />
            </div>
          </Panel>
          <p className="mt-3 text-sm text-slate">
            New here, or missing something? The{" "}
            <Link href="/welcome" className="text-accent underline-offset-4 hover:underline">
              setup guide
            </Link>{" "}
            walks through rating, ranking and connecting BGG and Board Game Arena.
          </p>
        </Section>

        {showAccount && account && (
          <Section id="email" title="Signing in and email" className="scroll-mt-6">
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
          <Section id="calendar" title="Your calendar" className="scroll-mt-6">
            <Panel className="space-y-3 p-4">
              <p className="text-sm text-slate">Subscribe your phone&apos;s calendar to every event you say Going or Maybe to. It follows moves and cancellations.</p>
              <CalendarSync hasLink={Boolean(myCalendar?.calendarToken)} />
            </Panel>
          </Section>
        )}

        <Section id="bgg" title="BoardGameGeek collection" className="scroll-mt-6">
          <Panel className="space-y-5 p-4">
            <p className="text-sm text-slate">Where you keep track of the games you own, at boardgamegeek.com.</p>
            <div>
              <BggForm username={me.bggUsername} />
              <p className="mt-2 text-xs text-slate">
                {owned.n
                  ? member
                    ? `${owned.n} games from your collection are on the shared shelf. `
                    : `${owned.n} games from your collection can be brought to the ${inSentence(NIGHT_NAMES.casual)}. `
                  : ""}
                {hasBggToken() ? "Collections re-sync every night." : "Automatic syncing starts once the site's BGG API token is set up. Until then, use the CSV import."}
              </p>
            </div>
            <details className="border-t border-line pt-4" open={!hasBggToken()}>
              <summary className="cursor-pointer text-sm font-semibold">Import a CSV instead</summary>
              <p className="mt-1 mb-3 text-xs text-slate">
                On BGG, open your collection, choose <em>Download</em> (under the table options), then upload the file here. This replaces your current shelf entries.
              </p>
              <CsvForm />
            </details>
          </Panel>
        </Section>

        <Section id="bga" title="Board Game Arena" className="scroll-mt-6">
          <Panel className="p-4">
            <p className="mb-3 text-sm text-slate">For playing online, at boardgamearena.com. It&apos;s a different site from BoardGameGeek.</p>
            <BgaForm username={bga?.username ?? null} premium={bga?.premium ?? false} />
            <p className="mt-2 text-xs text-slate">
              Shown on the{" "}
              <Link href="/online" className="text-accent underline-offset-4 hover:underline">
                Online
              </Link>{" "}
              page so the others can find you there. Only whoever opens a table needs Premium for a Premium game.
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
                    Everyone in the play log: one person under two names, two people under one, a guest&apos;s name to fix{DISCORD_BOT && ", and who's who in Discord"}.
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
                        The site&apos;s name and time zone, events, invites, rankings, email{DISCORD_BOT && ", Discord channels"}, and who the admins are.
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
                        {PASSWORD_SIGN_IN && "Invite people, and see "}
                        {PASSWORD_SIGN_IN ? "who" : "Who"}&apos;s a member{CASUAL_NIGHT && ` or a ${inSentence(NIGHT_NAMES.casual)} account`}, who&apos;s an admin, and
                        what each can do.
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
                The site&apos;s name{DISCORD_BOT ? ", time zone and Discord channels" : " and time zone"} are on Group settings, which {admins.map((a) => a.name).join(", ")}{" "}
                {admins.length === 1 ? "looks after" : "look after"} as {admins.length === 1 ? "admin" : "admins"}.
              </p>
            )}
            {CASUAL_NIGHT && (
              <Panel id="preview" className="mt-4 scroll-mt-6 space-y-3 p-4">
                <h3 className="text-sm font-semibold">See it as a {inSentence(NIGHT_NAMES.casual)} player</h3>
                <p className="text-sm text-slate">
                  The site as someone with a {inSentence(NIGHT_NAMES.casual)} account would see it: their own night, their ratings and collection, and nothing of the{" "}
                  {inSentence(NIGHT_NAMES.core)}&apos;s. Everything you do while you look is limited the same way. Only you see it, and a bar at the top brings you back.
                </p>
                <form action={previewCasual.bind(null, true)}>
                  <button className={buttonClass("secondary")}>Preview it</button>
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
