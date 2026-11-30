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
import { getPlayers } from "@/lib/queries";
import { hasBggToken } from "@/lib/bgg";
import { getSiteSetup } from "@/lib/site-setup-store";
import { emailReady } from "@/lib/email";
import { isPlaceholderEmail } from "@/lib/join";
import { AddPassword, ConnectDiscord, ConnectError, ConfirmEmail, EmailForm, EmailUpdates, PasswordForm } from "./account-forms";
import { anyServerMemberCanSignIn, listGuildMembers, postsNights } from "@/lib/discord";
import { BgaForm, BggForm, CalendarSync, ColorPicker, CsvForm, MergePlayersForm, PlayerDiscordLink, RenamePlayerForm, SignOutButton, SplitPlayerForm } from "./settings-forms";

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
  const [players, [owned], seatCounts, discordMembers, [bga], canManage, admins, myCalendar, [account], logins] = await Promise.all([
    getPlayers(),
    db
      .select({ n: count() })
      .from(schema.collectionItem)
      .where(eq(schema.collectionItem.userId, me.id)),
    db
      .select({ playerId: schema.playPlayer.playerId, n: count() })
      .from(schema.playPlayer)
      .groupBy(schema.playPlayer.playerId),
    member ? listGuildMembers() : [],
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
  const plays = new Map(seatCounts.map((s) => [s.playerId, s.n]));

  return (
    <div className="max-w-2xl space-y-10">
      {member && anyServerMemberCanSignIn() && (
        <p role="note" className="rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
          <strong>Anyone in the Discord server can sign in here</strong>, and everyone who signs in can edit and delete plays. That&apos;s fine
          if the server is just your group. If it isn&apos;t, give the group a role and {canManage ? "choose it" : "ask an admin to choose it"} as
          the member role on <Link href="/settings/group/discord" className="text-accent underline-offset-4 hover:underline">Group settings</Link>.
        </p>
      )}
      {!member ? null : canManage ? (
        <div className="space-y-2">
          <Link href="/settings/group" className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 hover:border-ink/40">
            <span>
              <span className="flex flex-wrap items-center gap-x-2 font-medium">
                Group settings
                {setup && !setup.ready && (
                  <span className="tabular rounded-full bg-meeple-yellow/30 px-2 text-xs font-semibold">
                    Getting ready: {setup.done} of {setup.total}
                  </span>
                )}
              </span>
              <span className="block text-sm text-slate">The site&apos;s name and time zone, events, invites, rankings, email{DISCORD_BOT && ", Discord channels"}, and who the admins are.</span>
            </span>
            <span aria-hidden className="text-slate">→</span>
          </Link>
          <Link href="/settings/access" className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3 hover:border-ink/40">
            <span>
              <span className="block font-medium">People and access</span>
              <span className="block text-sm text-slate">{PASSWORD_SIGN_IN && "Invite people, and see "}{PASSWORD_SIGN_IN ? "who" : "Who"}&apos;s a member{CASUAL_NIGHT && ` or a ${inSentence(NIGHT_NAMES.casual)} account`}, who&apos;s an admin, and what each can do.</span>
            </span>
            <span aria-hidden className="text-slate">→</span>
          </Link>
        </div>
      ) : (
        <p className="text-sm text-slate">
          The site&apos;s name{DISCORD_BOT ? ", time zone and Discord channels" : " and time zone"} are on Group settings, which {admins.map((a) => a.name).join(", ")}{" "}
          {admins.length === 1 ? "looks after" : "look after"} as {admins.length === 1 ? "admin" : "admins"}.
        </p>
      )}
      <p className="text-sm text-slate">
        New here, or missing something? The <Link href="/welcome" className="text-accent underline-offset-4 hover:underline">setup guide</Link> walks
        through rating, ranking and connecting BGG and Board Game Arena.
      </p>
      <Section title="You">
        {me.playerId && (
          <div className="mb-5">
            <p className="mb-2 text-sm text-slate">The name everyone sees on plays and rankings. {hasDiscord && "It starts as your Discord name, but most people here go by their first name."}</p>
            <RenamePlayerForm players={[{ id: me.playerId, name: me.name }]} myPlayerId={me.playerId} label="Your name" />
          </div>
        )}
        <p className="mb-3 text-sm text-slate">Your meeple color goes beside your name on plays and rankings, and around your picture. Others can pick the same one.</p>
        <ColorPicker current={me.color} />
      </Section>

      {!DEMO && account && (hasPassword || PASSWORD_SIGN_IN || (DISCORD_SIGN_IN && !hasDiscord) || emailReady()) && (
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
                  <EmailUpdates on={account.updates} too={account.too} discord={DISCORD_BOT && Boolean(account.discordId) && postsNights(me.access === "member" ? "core" : "casual")} email={account.email} />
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
          <div className="border-t border-line pt-4">
            <h3 className="text-sm font-semibold">Import a CSV instead</h3>
            <p className="mt-1 mb-3 text-xs text-slate">
              On BGG, open your collection, choose <em>Download</em> (under the table options), then upload the file here. This replaces your current shelf entries.
            </p>
            <CsvForm />
          </div>
        </Panel>
      </Section>

      <Section id="bga" title="Board Game Arena" className="scroll-mt-6">
        <Panel className="p-4">
          <p className="mb-3 text-sm text-slate">For playing online, at boardgamearena.com. It&apos;s a different site from BoardGameGeek.</p>
          <BgaForm username={bga?.username ?? null} premium={bga?.premium ?? false} />
          <p className="mt-2 text-xs text-slate">
            Shown on the <Link href="/online" className="text-accent underline-offset-4 hover:underline">Online</Link> page so the others can find
            you there. Only whoever opens a table needs Premium for a Premium game.
          </p>
        </Panel>
      </Section>

      {member && (
        <>
          <Section id="players" title="Players" className="scroll-mt-6">
            <p className="mb-3 text-sm text-slate">
              Everyone who appears in a play log.
              {DISCORD_BOT &&
                " Link each person to their Discord account so plays posted from here tag them. Anyone @-mentioned in an imported message is linked already, and members are linked when they sign in."}
            </p>
            <Panel className="mb-4 divide-y divide-line">
              {players.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                  <span className="min-w-28 flex-1">
                    {p.label}
                    {p.userId && <span className="text-xs text-slate"> (member)</span>}
                    <span className="tabular block text-xs text-slate">{plays.get(p.id) ?? 0} {plays.get(p.id) === 1 ? "play" : "plays"}</span>
                  </span>
                  {DISCORD_BOT && (
                    <PlayerDiscordLink
                      playerId={p.id}
                      discordId={p.discordId}
                      isMember={Boolean(p.userId)}
                      members={discordMembers}
                    />
                  )}
                </div>
              ))}
            </Panel>
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold">Same person, two names?</h3>
                <p className="mt-1 mb-2 text-sm text-slate">
                  Old posts might list you as &ldquo;Alex&rdquo; while you signed in as &ldquo;alexb&rdquo;. Merge the old name into you and its plays become yours.
                </p>
                <MergePlayersForm players={players.map((p) => ({ id: p.id, name: p.label, isMember: Boolean(p.userId) }))} myPlayerId={me.playerId} />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Two people, one name?</h3>
                <p className="mt-1 mb-2 text-sm text-slate">
                  A post that just says &ldquo;Casey&rdquo; goes to the Casey who&apos;s played before, even when it was someone new. Tick the nights that were
                  someone else and they get their own name and history.
                </p>
                <SplitPlayerForm players={players.filter((p) => (plays.get(p.id) ?? 0) > 1).map((p) => ({ id: p.id, name: p.name, label: p.label }))} />
              </div>
              <div>
                <h3 className="text-sm font-semibold">Fix a name</h3>
                <p className="mt-1 mb-2 text-sm text-slate">
                  For guests and people who haven&apos;t signed in. Old posts that use the previous name still match. Two people with the same name? A last
                  initial tells them apart.
                </p>
                <RenamePlayerForm players={players.filter((p) => !p.userId).map((p) => ({ id: p.id, name: p.name, label: p.label }))} myPlayerId={me.playerId} />
              </div>
            </div>
          </Section>

          {CASUAL_NIGHT && (
            <Section id="preview" title={`See it as a ${inSentence(NIGHT_NAMES.casual)} player`} className="scroll-mt-6">
              <Panel className="space-y-3 p-4">
                <p className="text-sm text-slate">
                  The site as someone with a casual account would see it: their own night, their ratings and collection, and nothing of the{" "}
                  {inSentence(NIGHT_NAMES.core)}&apos;s. Everything you do while you look is limited the same way. Only you see it, and a bar at the top
                  brings you back.
                </p>
                <form action={previewCasual.bind(null, true)}>
                  <button className={buttonClass("secondary")}>Preview it</button>
                </form>
              </Panel>
            </Section>
          )}
        </>
      )}

      <SignOutButton />
    </div>
  );
}
