import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CASUAL_NIGHT, DISCORD_SIGN_IN, NIGHT_NAMES, PASSWORD_SIGN_IN, SITE_NAME } from "@/config";
import { Avatar, Empty, GameCover, Meeple, NewBadge, PageHeader, Panel, Section, Skeleton, TextLink, formatDate } from "@/components/ui";
import { TIERS } from "@/db/enums";
import { hasMemberRole, listGuildMembers } from "@/lib/discord";
import { localDate } from "@/lib/nights";
import { inSentence } from "@/lib/text";
import { TIER_TAG } from "@/lib/tier";
import { canManageGroup, requireUser } from "@/lib/session";
import { getPeople, getPlayers, isNewMember, type PersonCard } from "@/lib/queries";
import { canWelcome, coreNightName, welcomeName } from "@/lib/welcome";
import { PeopleTabs } from "./tabs";
import { type Candidate, WelcomeForm } from "./welcome-form";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage() {
  return (
    <>
      <PageHeader title="People">
        <PeopleTabs current="members" />
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <People />
      </Suspense>
    </>
  );
}

/**
 * The people of the nights someone sees: the members for a member, and for a casual account the
 * casual night's people (getNightPeople), counted at its own nights. Inviting is the admins'.
 */
async function People() {
  const me = await requireUser();
  const member = me.access === "member";
  const people = getPeople(member ? "core" : "casual");
  const invitedTo = coreNightName() ? `${inSentence(coreNightName()!)} events` : SITE_NAME;
  // Who's a member is the admins' to decide, so inviting is theirs too
  const admin = await canManageGroup();
  const [{ members, notSignedUp, welcomed }, candidates] = await Promise.all([people, canWelcome() && admin ? welcomeCandidates(people) : null]);

  return (
    <div className="space-y-10">
      <Section title={`Signed up (${members.length})`} action={<span className="text-xs text-slate">newest first</span>}>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {members.map((m) => (
            <li key={m.id}>
              <MemberCard member={m} isMe={m.id === me.id} />
            </li>
          ))}
        </ul>
      </Section>

      {welcomed.length > 0 && (
        <Section title="Invited, not signed in yet">
          <Panel className="divide-y divide-line">
            {welcomed.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-3 py-2.5 text-sm">
                <Meeple color={w.color} />
                <span className="flex-1 font-medium">{w.name}</span>
                <span className="text-slate">
                  invited {w.by ? `by ${w.by}, ` : ""}
                  {formatDate(localDate(w.welcomedAt), { month: "short", day: "numeric" })}
                </span>
              </div>
            ))}
          </Panel>
        </Section>
      )}

      <Section title="In the play logs, not signed up yet">
        {notSignedUp.length ? (
          <>
            {member ? (
              <p className="mb-3 text-sm text-slate">
                Regulars from past plays{CASUAL_NIGHT && `, ${inSentence(NIGHT_NAMES.casual)} included`}.{" "}
                {!DISCORD_SIGN_IN
                  ? "Once someone's invited"
                  : hasMemberRole()
                    ? "Anyone given the group’s role in Discord can sign in"
                    : "Anyone in the Discord server can sign in"}
                {DISCORD_SIGN_IN ? " and " : ", "}their history comes with them; if it doesn&apos;t, merge the names in{" "}
                <Link href="/settings/players" className="text-accent underline-offset-4 hover:underline">Players</Link>, under Settings.
              </p>
            ) : (
              <p className="mb-3 text-sm text-slate">Regulars from past {inSentence(NIGHT_NAMES.casual)}s. Once they sign in, their history comes with them.</p>
            )}
            <Panel className="divide-y divide-line">
              {notSignedUp.map((p) => (
                <div key={p.id} className="flex items-center gap-2.5 px-3 py-2.5 text-sm">
                  <Meeple color={p.color} />
                  <span className="flex-1 font-medium">{p.name}</span>
                  <span className="tabular text-slate">
                    {`${p.nights} ${p.nights === 1 ? "event" : "events"}`}
                    {member && p.casualNights > 0 && `, ${p.casualNights === p.nights ? "all" : p.casualNights} at ${inSentence(NIGHT_NAMES.casual)}`}
                  </span>
                </div>
              ))}
            </Panel>
          </>
        ) : (
          <Empty>Everyone who comes regularly has signed up.</Empty>
        )}
      </Section>

      {admin && PASSWORD_SIGN_IN && !candidates && (
        <p className="text-sm text-slate">
          Someone missing? <TextLink href="/settings/access#invite">Invite them</TextLink> on People and access.
        </p>
      )}

      {candidates && (
        <Section title={`Invite someone to ${invitedTo}`}>
          <p className="mb-3 max-w-2xl text-sm text-slate">
            {coreNightName() ? `For a ${inSentence(NIGHT_NAMES.casual)} regular who wants in on the heavier games. ` : ""}The bot
            {hasMemberRole() ? " gives them the role in Discord," : ""} says hi and DMs them a link to get set up here. You can also right-click them
            in Discord and pick <strong className="font-semibold">Apps → {welcomeName()}</strong>. Someone already signed in is moved up on{" "}
            <TextLink href="/settings/access">People and access</TextLink>.
          </p>
          {candidates.length ? (
            <WelcomeForm candidates={candidates} hasRole={hasMemberRole()} invitedTo={invitedTo} />
          ) : (
            <Empty>Everyone in the server already has the role.</Empty>
          )}
        </Section>
      )}
    </div>
  );
}

/**
 * Who in the server could be invited: no member role (or account) yet, and not invited already. Regulars
 * from the play logs come first. Without the Server Members Intent the server can't be listed,
 * so it's the regulars linked to a Discord account.
 */
async function welcomeCandidates(people: ReturnType<typeof getPeople>): Promise<Candidate[]> {
  const [server, players, { members, notSignedUp, welcomed }] = await Promise.all([listGuildMembers(), getPlayers(), people]);
  const nightsOf = new Map(notSignedUp.map((p) => [p.id, p.nights]));
  const byDiscord = new Map(players.filter((p) => p.discordId).map((p) => [p.discordId!, p]));
  const inGroup = new Set(members.map((m) => m.discordId).filter(Boolean));
  const pending = new Set(welcomed.map((w) => w.discordId).filter(Boolean));
  const nights = (discordId: string) => nightsOf.get(byDiscord.get(discordId)?.id ?? -1) ?? 0;

  const list: Candidate[] = server.length
    ? server
        .filter((m) => (m.hasRole === null ? !inGroup.has(m.id) : !m.hasRole) && !pending.has(m.id))
        .map((m) => ({ id: m.id, name: m.name, username: m.username, nights: nights(m.id) }))
    : players
        .filter((p) => p.discordId && !p.userId && !pending.has(p.discordId))
        .map((p) => ({ id: p.discordId!, name: p.name, username: null, nights: nights(p.discordId!) }));
  return list.sort((a, b) => b.nights - a.nights || a.name.localeCompare(b.name));
}

function MemberCard({ member: m, isMe }: { member: PersonCard; isMe: boolean }) {
  const stats = [
    `${m.nights} ${m.nights === 1 ? "event" : "events"}`,
    `${m.owned} owned`,
    `${m.rated} rated`,
  ];
  const tops = TIERS.flatMap((tier) => (m.top[tier] ? [{ tier, game: m.top[tier] }] : []));
  return (
    <Link href={`/people/${m.id}`} className="block h-full rounded-xl border border-line bg-card p-3 hover:border-ink/40">
      <span className="flex items-center gap-3">
        <Avatar src={m.image} name={m.name} color={m.color} className="size-11" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-semibold">{m.name}</span>
            {isMe && <span className="text-xs text-slate">you</span>}
            {isNewMember(m.joinedAt) && <NewBadge />}
          </span>
          <span className="block text-xs text-slate">Joined {formatDate(localDate(m.joinedAt), { month: "short", day: "numeric" })}</span>
          <span className="tabular block text-xs text-slate">{stats.join(" · ")}</span>
        </span>
      </span>
      {tops.length > 0 && (
        // Their #1 in each ranking list
        <span className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
          {tops.map(({ tier, game }) => (
            <span key={tier} className="flex items-center gap-2.5">
              <GameCover src={game.thumbnail} name={game.name} size="sm" />
              <span className="min-w-0">
                <span className="block text-xs text-slate">Top {inSentence(TIER_TAG[tier])}</span>
                <span className="block truncate text-sm font-medium">{game.name}</span>
              </span>
            </span>
          ))}
        </span>
      )}
    </Link>
  );
}
