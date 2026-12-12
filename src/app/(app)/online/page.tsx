import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ExternalLink } from "lucide-react";
import { Empty, Faces, GameCover, Meeple, PageHeader, Panel, Section, Skeleton, TextLink, buttonClass, formatDate } from "@/components/ui";
import { ShowMore } from "@/components/show-more";
import { bgaFacts, bgaGameUrl } from "@/lib/bga";
import { CASUAL_NIGHT, GUESS_SHOWN, NIGHT_NAMES } from "@/config";
import { shownLabel } from "@/lib/taste-words";
import { type BgaListing, type OnlineGame, getBgaByBggId, getBgaCasualPlayers, getBgaMembers, getOnlineGames } from "@/lib/queries";
import { type Candidate, MIN_EVIDENCE, getRecommendations } from "@/lib/recommend";
import { requireUser } from "@/lib/session";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { ReasonText } from "@/components/reason-text";
import { TasteStrip, percent } from "@/components/taste-strip";
import { BGA_SYNC_KEY, lastSyncedAt } from "@/lib/sync";
import type { Night, Sentiment } from "@/db/enums";
import { LoadBgaButton, OnlineToggle } from "./online-controls";

export const metadata: Metadata = { title: "Online" };

type Member = Awaited<ReturnType<typeof getBgaMembers>>[number];

export default function OnlinePage() {
  return (
    <>
      <PageHeader title="Online" lede={<p className="text-lg text-slate">The group&apos;s games on Board Game Arena, to play between events</p>}>
        <a href="https://boardgamearena.com" target="_blank" rel="noreferrer" className={buttonClass("secondary", "py-1.5")}>
          Open BGA <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </PageHeader>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Online />
      </Suspense>
    </>
  );
}

const SENTIMENT_SCORE: Record<Sentiment, number> = { love: 2, like: 1, meh: -1, nope: -2 };
const loved = (g: OnlineGame) => g.sentiments.reduce((n, s) => n + SENTIMENT_SCORE[s.sentiment], 0);

/** The group's games on BGA. A casual account's is everyone with an account and the casual night's plays (getOnlineGames) */
async function Online() {
  const me = await requireUser();
  const member = me.access === "member";
  const crowd = member ? "core" : "casual";
  const [games, members, casualPlayers, syncedAt] = await Promise.all([
    getOnlineGames(crowd),
    getBgaMembers(crowd),
    CASUAL_NIGHT && member ? getBgaCasualPlayers() : [],
    lastSyncedAt(BGA_SYNC_KEY),
  ]);
  const mine = members.find((m) => m.id === me.id);

  if (!syncedAt) {
    return (
      <Empty>
        The list of games on Board Game Arena hasn&apos;t been loaded yet. It refreshes every night.
        {member && <LoadBgaButton />}
      </Empty>
    );
  }

  const keen = games.filter((g) => g.playOnline.length > 0).sort((a, b) => b.playOnline.length - a.playOnline.length || a.name.localeCompare(b.name));
  const rest = games.filter((g) => g.playOnline.length === 0);
  const replay = rest.filter((g) => g.plays > 0).sort((a, b) => loved(b) - loved(a) || b.plays - a.plays);
  const unplayed = rest.filter((g) => g.plays === 0 && g.ownerIds.length > 0);
  const tryFirst = rest.filter((g) => g.plays === 0 && g.ownerIds.length === 0 && (g.wishlistedBy.length > 0 || g.onBuyList));
  const rowProps = { members, meId: me.id };

  const named = (list: Pick<Member, "id" | "name" | "color" | "bgaUsername" | "bgaPremium">[]) =>
    list.map((m) => (
      <div key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-sm">
        <Meeple color={m.color} />
        <span className="font-medium">{m.name}</span>
        <span className="min-w-0 truncate text-slate">{m.bgaUsername}</span>
        {m.bgaPremium && <PremiumTag />}
      </div>
    ));
  const missing = members.filter((m) => !m.bgaUsername);

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <div className="min-w-0 space-y-10">
        <Section id="keen" title={`Up for it (${keen.length})`} className="scroll-mt-6">
          {keen.length ? <GameList games={keen} {...rowProps} /> : <Empty>Nobody yet. Tap <em>I&apos;m up for it</em> on a game below.</Empty>}
        </Section>

        <Section id="replay" title={`Played together, worth another go (${replay.length})`} className="scroll-mt-6" action={<span className="text-xs text-slate">favorites first</span>}>
          {replay.length ? <GameList games={replay} {...rowProps} /> : <Empty>None of the games played together are on BGA.</Empty>}
        </Section>

        <Section id="best" title="Best bets on BGA" className="scroll-mt-6" action={<span className="text-xs text-slate">nobody owns or has played them</span>}>
          <Suspense fallback={<Skeleton className="h-64" />}>
            {/* Shown elsewhere on the page: the ones people are up for and the ones on a wishlist or the buy list */}
            <Recommended members={members} meId={me.id} playerId={me.playerId} crowd={crowd} listed={[...keen, ...tryFirst].map((g) => g.id)} />
          </Suspense>
        </Section>

        <Section id="unplayed" title={`On the shelf, never played (${unplayed.length})`} className="scroll-mt-6">
          {unplayed.length ? <GameList games={unplayed} {...rowProps} /> : <Empty>Every shelf game on BGA has been played.</Empty>}
        </Section>

        <Section id="try" title={`Try before you buy (${tryFirst.length})`} className="scroll-mt-6" action={<span className="text-xs text-slate">{member ? "wishlists and the buy list" : "wishlists"}</span>}>
          {tryFirst.length ? <GameList games={tryFirst} {...rowProps} /> : <Empty>Nothing on the wishlists{member && " or buy list"} is on BGA.</Empty>}
        </Section>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-6">
        <Panel>
          <h2 className="border-b border-line px-3 py-2.5 font-semibold">Find each other on BGA</h2>
          <div className="divide-y divide-line">
            {named(members.filter((m) => m.bgaUsername))}
            {missing.length === members.length && <p className="px-3 py-2.5 text-sm text-slate">Nobody has added their BGA name yet.</p>}
          </div>
          {casualPlayers.length > 0 && (
            <>
              <h3 className="border-y border-line bg-table/60 px-3 py-1.5 text-xs font-semibold text-slate">{NIGHT_NAMES.casual} players</h3>
              <div className="divide-y divide-line">{named(casualPlayers)}</div>
            </>
          )}
          <p className="border-t border-line px-3 py-2.5 text-xs text-slate">
            {missing.length > 0 && missing.length < members.length && <>Not added yet: {missing.map((m) => (m.id === me.id ? "you" : m.name)).join(", ")}. </>}
            <TextLink href="/settings#bga" className="text-xs">{mine?.bgaUsername ? "Change yours in Settings" : "Add yours in Settings"}</TextLink>
          </p>
        </Panel>
        <p className="px-1 text-xs text-slate">
          BGA&apos;s game list, refreshed {formatDate(syncedAt.toISOString().slice(0, 10), { month: "short", day: "numeric" })}. Plays on BGA aren&apos;t logged here.
        </p>
      </aside>
    </div>
  );
}

/** Premium on BGA: only a Premium member can start a table */
function PremiumTag() {
  return <span className="rounded-full bg-meeple-yellow/25 px-1.5 py-px text-[0.65rem] font-semibold tracking-wide text-ink uppercase">Premium</span>;
}

/** "Premium · Sam can host", or "Premium · needs a Premium host" */
function premiumLine(hosts: string[]) {
  return (
    <>
      <PremiumTag /> {hosts.length ? `${hosts.join(", ")} can host` : "needs a Premium host"}
    </>
  );
}

async function Recommended({ members, meId, playerId, crowd, listed }: { members: Member[]; meId: string; playerId: number | null; crowd: Night; listed: number[] }) {
  const [rec, bga] = await Promise.all([getRecommendations(meId, playerId, { online: true, crowd }), getBgaByBggId()]);
  if (rec.scoredMemberIds.length === 0) {
    return <Empty>Picks start once someone has rated or ranked {MIN_EVIDENCE} games.</Empty>;
  }
  const shown = new Set(listed);
  const picks = rec.group.online.filter((c) => !shown.has(c.game.id) && bga.has(c.game.id));
  if (picks.length === 0) return <Empty>BGA&apos;s popular games are still being looked up on BGG, a batch each night. Check back tomorrow.</Empty>;
  return (
    <ShowMore first={5} listClassName={ROWS}>
      {picks.map((c, i) => (
        <li key={c.game.id}>
          <PickRow c={c} bga={bga.get(c.game.id)!} members={members} meId={meId} scoredIds={rec.scoredMemberIds} first={i === 0} />
        </li>
      ))}
    </ShowMore>
  );
}

function PickRow({ c, bga, members, meId, scoredIds, first }: { c: Candidate; bga: BgaListing; members: Member[]; meId: string; scoredIds: string[]; /** The list's first row says what the line of faces means */ first: boolean }) {
  const g = c.game;
  const name = (id: string) => (id === meId ? "You" : (members.find((m) => m.id === id)?.name ?? "Someone"));
  const hosts = members.filter((m) => m.bgaPremium);
  const counted = members.filter((m) => scoredIds.includes(m.id));
  // Why: the keenest person's reasons, as on Discover
  const keenest = scoredIds.map((id) => ({ id, fit: c.fits[id] })).sort((a, b) => b.fit.chance - a.fit.chance)[0];
  const reasons = keenest.fit.reasons
    .filter((r) => r.tone === "good")
    .slice(0, 2)
    .map((r) => ({ reason: r, who: keenest.id === meId ? null : name(keenest.id) }));

  return (
    <div className="space-y-2 px-3 py-2.5">
      {/* The cover and name link to the game; its reasons link to the games they name, so the row itself isn't one link */}
      <div className="flex items-start gap-2.5">
        <Link href={`/games/${g.id}`} tabIndex={-1} aria-hidden className="shrink-0">
          <GameCover src={g.thumbnail} name={g.name} size="md" />
        </Link>
        <span className="min-w-0 flex-1 text-sm">
          <Link href={`/games/${g.id}`} className="block font-semibold hover:underline">
            {g.name}
          </Link>
          <span className="block text-xs text-slate">
            {[...bgaFacts(bga), g.weight ? `weight ${g.weight.toFixed(1)}` : null].filter(Boolean).join(", ")}
            {bga.premium && <span className="block">{premiumLine(hosts.map((h) => name(h.id)))}</span>}
          </span>
          {reasons.length > 0 && (
            <span className="block text-xs text-accent">
              {reasons.map((r, i) => (
                <span key={i}>
                  {i > 0 && ", "}
                  <ReasonText reason={r.reason} who={r.who} nameOf={name} />
                </span>
              ))}
            </span>
          )}
        </span>
        <span className="shrink-0 text-right" title={`Each person's ${shownLabel(GUESS_SHOWN)}, averaged over everyone`}>
          <span className="font-display tabular block text-xl leading-none">{percent(c.group.shown)}</span>
          <span className="ml-auto block max-w-24 text-[0.7rem] leading-tight text-balance text-slate">{shownLabel(GUESS_SHOWN)}</span>
        </span>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 sm:pl-[4.625rem]">
        {counted.length > 1 ? <TasteStrip people={counted} fits={c.fits} shown={GUESS_SHOWN} meId={meId} labels={first} className="min-w-40 flex-1 sm:max-w-72" /> : <span />}
        <span className="flex gap-2">
          <OnlineToggle gameId={g.id} on={false} />
          <a
            href={bgaGameUrl(bga.slug)}
            target="_blank"
            rel="noreferrer"
            className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-medium text-accent hover:border-ink/40"
          >
            Play on BGA
          </a>
        </span>
      </div>
    </div>
  );
}

/** Rows in one bordered list */
const ROWS = "divide-y divide-line rounded-xl border border-line bg-card";

function GameList({ games, members, meId }: { games: OnlineGame[]; members: Member[]; meId: string }) {
  return (
    <ShowMore first={5} listClassName={ROWS}>
      {games.map((g) => (
        <li key={g.id}>
          <GameRow g={g} members={members} meId={meId} />
        </li>
      ))}
    </ShowMore>
  );
}

function GameRow({ g, members, meId }: { g: OnlineGame; members: Member[]; meId: string }) {
  const name = (id: string) => (id === meId ? "you" : (members.find((m) => m.id === id)?.name ?? "someone"));
  const names = (ids: string[]) => ids.map(name).join(", ");
  const hosts = members.filter((m) => m.bgaPremium);

  const context = [
    g.plays ? `played ${g.plays}×, last ${formatDate(g.lastPlayed!, { month: "short", day: "numeric" })}` : null,
    g.ownerIds.length ? `owned by ${names(g.ownerIds)}` : null,
    g.wishlistedBy.length ? `on ${names(g.wishlistedBy)}'s wishlist` : null,
    g.onBuyList ? "on the buy list" : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <Link href={`/games/${g.id}`} className="flex min-w-0 flex-1 basis-64 items-center gap-2.5">
        <GameCover src={g.thumbnail} name={g.name} size="md" />
        <span className="min-w-0 text-sm">
          <span className="block font-semibold hover:underline">{g.name}</span>
          <span className="block text-xs text-slate">
            {bgaFacts(g.bga).join(", ")}
            {g.bga.premium && <span className="block">{premiumLine(hosts.map((h) => name(h.id)))}</span>}
          </span>
          {context.length > 0 && <span className="block text-xs text-slate">{context.join(", ")}</span>}
        </span>
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        {g.sentiments.length > 0 && (
          <span className="text-xs" aria-label="How the group rates it">
            {g.sentiments.map((s) => (
              <span key={s.userId} title={`${name(s.userId)}: ${SENTIMENT_LABEL[s.sentiment].label}`}>{SENTIMENT_LABEL[s.sentiment].emoji}</span>
            ))}
          </span>
        )}
        {g.playOnline.length > 0 && (
          <Faces people={members.filter((m) => g.playOnline.includes(m.id))} label={`Up for it: ${names(g.playOnline)}`} />
        )}
        <OnlineToggle gameId={g.id} on={g.playOnline.includes(meId)} />
        <a
          href={bgaGameUrl(g.bga.slug)}
          target="_blank"
          rel="noreferrer"
          className="rounded-full border border-line bg-card px-2.5 py-1 text-xs font-medium text-accent hover:border-ink/40"
        >
          Play on BGA
        </a>
      </div>
    </div>
  );
}
