import type { Metadata } from "next";
import { Suspense } from "react";
import { count } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { DISCORD_BOT } from "@/config";
import { db, schema } from "@/db";
import { PageHeader, Panel, Section, Skeleton, TextLink } from "@/components/ui";
import { listGuildMembers } from "@/lib/discord";
import { getPlayers } from "@/lib/queries";
import { requireMemberPage } from "@/lib/session";
import { MergePlayersForm, PlayerDiscordLink, RenamePlayerForm, SplitPlayerForm } from "../settings-forms";

export const metadata: Metadata = { title: "Players" };

export default function PlayersPage() {
  return (
    <>
      <PageHeader title="Players" />
      <TextLink href="/settings" className="-mt-3 mb-5 inline-flex items-center gap-1">
        <ArrowLeft className="size-3.5" aria-hidden /> Settings
      </TextLink>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Players />
      </Suspense>
    </>
  );
}

/** Everyone in the play log, and keeping it straight: one name per person, one person per name. Any member can. */
async function Players() {
  const me = await requireMemberPage();
  const [players, seatCounts, discordMembers] = await Promise.all([
    getPlayers(),
    db.select({ playerId: schema.playPlayer.playerId, n: count() }).from(schema.playPlayer).groupBy(schema.playPlayer.playerId),
    listGuildMembers(),
  ]);
  const plays = new Map(seatCounts.map((s) => [s.playerId, s.n]));

  return (
    <div className="max-w-2xl space-y-10">
      <Section id="everyone" title="Everyone in the play log" className="scroll-mt-6">
        <p className="mb-3 text-sm text-slate">
          {players.length} {players.length === 1 ? "person" : "people"} in the play log.
          {DISCORD_BOT &&
            " Link each person to their Discord account so plays posted from here tag them. Anyone @-mentioned in an imported message is linked already, and members are linked when they sign in."}
        </p>
        <Panel className="divide-y divide-line">
          {players.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="min-w-28 flex-1">
                {p.label}
                {p.userId && <span className="text-xs text-slate"> (member)</span>}
                <span className="tabular block text-xs text-slate">
                  {plays.get(p.id) ?? 0} {plays.get(p.id) === 1 ? "play" : "plays"}
                </span>
              </span>
              {DISCORD_BOT && <PlayerDiscordLink playerId={p.id} discordId={p.discordId} isMember={Boolean(p.userId)} members={discordMembers} />}
            </div>
          ))}
        </Panel>
      </Section>

      <Section id="merge" title="Same person, two names?" className="scroll-mt-6">
        <p className="mb-2 text-sm text-slate">
          Old posts might list you as &ldquo;Alex&rdquo; while you signed in as &ldquo;alexb&rdquo;. Merge the old name into you and its plays become yours.
        </p>
        <MergePlayersForm players={players.map((p) => ({ id: p.id, name: p.label, isMember: Boolean(p.userId) }))} myPlayerId={me.playerId} />
      </Section>

      <Section id="split" title="Two people, one name?" className="scroll-mt-6">
        <p className="mb-2 text-sm text-slate">
          A post that just says &ldquo;Casey&rdquo; goes to the Casey who&apos;s played before, even when it was someone new. Tick the nights that were someone
          else and they get their own name and history.
        </p>
        <SplitPlayerForm players={players.filter((p) => (plays.get(p.id) ?? 0) > 1).map((p) => ({ id: p.id, name: p.name, label: p.label }))} />
      </Section>

      <Section id="rename" title="Fix a name" className="scroll-mt-6">
        <p className="mb-2 text-sm text-slate">
          For guests and people who haven&apos;t signed in. Old posts that use the previous name still match. Two people with the same name? A last initial tells
          them apart.
        </p>
        <RenamePlayerForm players={players.filter((p) => !p.userId).map((p) => ({ id: p.id, name: p.name, label: p.label }))} myPlayerId={me.playerId} />
      </Section>
    </div>
  );
}
