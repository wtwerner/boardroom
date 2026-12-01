import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import clsx from "clsx";
import { CASUAL_NIGHT, NIGHT_NAMES } from "@/config";
import type { MeepleColor, Night } from "@/db/enums";
import { nightParam } from "@/components/night-switch";
import { Empty, GameCover, PageHeader, Section, Skeleton, TextLink, playerRange, playtime } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { hasBggToken } from "@/lib/bgg";
import { bggUrl } from "@/lib/bgg-links";
import { bgaGameUrl } from "@/lib/bga";
import { getBgaByBggId } from "@/lib/queries";
import { type Candidate, MIN_EVIDENCE, getRecommendations } from "@/lib/recommend";
import { describeTaste, saidVerb, sureness } from "@/lib/taste-words";
import { TasteStrip, WhyPopover, percent } from "@/components/taste-strip";
import { inSentence } from "@/lib/text";
import { PRELAUNCH_LIST_URL, UPCOMING_GROUPS } from "@/lib/upcoming";
import { HEAVY_WEIGHT } from "@/lib/tier";
import { AddSuggestionForm, DiscoverTabs, LoadCatalogButton, PickActions, TakeOffBuyList } from "./discover-controls";

export const metadata: Metadata = { title: "Discover" };
// Loading BGG's lists from here can take a while
export const maxDuration = 300;

type Member = { id: string; name: string; image: string | null; color: MeepleColor | null };

export default function DiscoverPage(props: PageProps<"/discover">) {
  return (
    <>
      <PageHeader title="Discover" />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Discover searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/**
 * Picks for the group and for you. A casual account gets the casual night's, scored for its people
 * (getNightPeople) with everyone's games as the shelf. The buy list and adding ideas are the core group's.
 */
async function Discover({ searchParams }: { searchParams: PageProps<"/discover">["searchParams"] }) {
  const me = await requireUser();
  const member = me.access === "member";
  const params = await searchParams;
  // Group taste has its own page now
  if (params.view === "taste") redirect("/people/taste");
  const twoPlayer = params.two === "1";
  const [rec, bga] = await Promise.all([getRecommendations(me.id, me.playerId, { twoPlayer, crowd: member ? "core" : "casual" }), getBgaByBggId()]);
  const members: Member[] = rec.members.map((m) => ({ id: m.id, name: m.name, image: m.image, color: m.color }));
  const cardProps = { members, meId: me.id, scoredIds: rec.scoredMemberIds, bga, limited: !member };

  const forNight = (night: Night) => {
    const n = rec.nights[night];
    // With two kinds of night, each is named; with one, it's just the group's
    const forWhom = CASUAL_NIGHT ? `the ${inSentence(NIGHT_NAMES[night])}` : "the group";
    // "a 4-player table, weight 2.75 and up", or "the casual night's usual 6-player table, up to weight 2.3"
    const table =
      night === "casual"
        ? `${forWhom}'s usual ${n.tableSize}-player table, ${n.maxWeight !== null && n.maxWeight < HEAVY_WEIGHT ? `up to weight ${n.maxWeight}` : `under weight ${HEAVY_WEIGHT}`}`
        : `a ${n.tableSize}-player table, weight ${HEAVY_WEIGHT} and up`;
    return (
      <>
        {member && rec.group.buyList.length > 0 && (
          <Section title="Buy list" action={<span className="text-xs text-slate">most wanted first</span>}>
            <PickGrid picks={rec.group.buyList} list={`buy-${night}`} {...cardProps} mode="group" buyList />
          </Section>
        )}

        <Section title="On the shelf">
          <p className="mb-4 max-w-2xl text-sm text-slate">
            Games someone owns now that suit {table}, best bets first.{" "}
            <TextLink href="/plan">Plan</TextLink> picks for a particular event.
          </p>
          {n.shelf.length ? (
            <PickGrid picks={n.shelf} list={`shelf-${night}`} {...cardProps} mode="group" owned />
          ) : (
            <Empty>Nothing on the shelf suits {table} yet.</Empty>
          )}
        </Section>

        <Section title={`More that fit ${forWhom}`}>
          <p className="mb-4 max-w-2xl text-sm text-slate">
            Ideas to buy: games on people&apos;s BGG wishlists and BGG&apos;s trending and well-loved lists, none of which anyone owns. Best bets
            first for {table}, by {member ? "every member's" : "everyone's"} average chance of liking it.
          </p>
          {member && <AddSuggestionForm />}
          {n.more.length ? (
            <PickGrid picks={n.more} list={`more-${night}`} {...cardProps} mode="group" className="mt-4" />
          ) : (
            <Empty className="mt-4">
              Nothing yet. The nightly sync fills this from BGG.
              {member && hasBggToken() && <LoadCatalogButton />}
            </Empty>
          )}
        </Section>

        <HowScored mode="group" />
      </>
    );
  };

  const upcomingFor = (night: Night) => {
    const groups = UPCOMING_GROUPS.filter((u) => rec.nights[night].upcoming[u.kind].length > 0);
    return (
      <>
        <p className="max-w-2xl text-sm text-slate">
          Campaigns on{" "}
          <a href={PRELAUNCH_LIST_URL} target="_blank" rel="noreferrer" className="text-accent underline-offset-4 hover:underline">
            a list BGG members keep
          </a>
          , recent Kickstarter and Gamefound games, and new games trending on BGG or on someone&apos;s wishlist, that nobody owns. BGG&apos;s rating doesn&apos;t count toward these percentages, since it
          comes mostly from fans this early. BGG doesn&apos;t say whether a campaign is funding now or a game is already out, so check its page.
        </p>
        {groups.length ? (
          groups.map((u) => (
            <Section key={u.kind} title={u.title}>
              <PickGrid picks={rec.nights[night].upcoming[u.kind]} list={`${u.kind}-${night}`} {...cardProps} mode="group" />
            </Section>
          ))
        ) : (
          <Empty>Nothing coming up suits this kind of event yet.</Empty>
        )}
      </>
    );
  };
  const nights: Night[] = !member ? ["casual"] : CASUAL_NIGHT ? ["core", "casual"] : ["core"];
  const hasUpcoming = nights.some((night) => UPCOMING_GROUPS.some((u) => rec.nights[night].upcoming[u.kind].length > 0));

  // Everything comes from the same recommendations, so all the views and both nights are sent and switch in the browser
  return (
    <DiscoverTabs
      initial={params.view === "you" ? "you" : params.view === "wanted" && member ? "wanted" : params.view === "upcoming" && hasUpcoming ? "upcoming" : "group"}
      initialNight={!member ? "casual" : (CASUAL_NIGHT && nightParam(params.night)) || "core"}
      twoPlayer={twoPlayer}
      // What's sent to the browser is readable there: a casual account's page doesn't carry the core group's night's name
      nightNames={member ? NIGHT_NAMES : { core: "", casual: NIGHT_NAMES.casual }}
      group={Object.fromEntries(nights.map((night) => [night, forNight(night)]))}
      upcoming={hasUpcoming ? Object.fromEntries(nights.map((night) => [night, upcomingFor(night)])) : null}
      // The buy list is the core group's, so the tab is too
      wanted={
        member ? (
          <>
            <p className="max-w-2xl text-sm text-slate">
              Games nobody owns that someone wants: on their BGG wishlist, or voted onto the buy list. Most wanted first, whatever kind of event
              they suit. Wishlists come from BGG with each person&apos;s collection, so add to yours there; tap Want it here to vote one onto the
              buy list.
            </p>
            {rec.group.wanted.length ? (
              <PickGrid picks={rec.group.wanted} list="wanted" {...cardProps} mode="group" />
            ) : (
              <Empty>Nothing yet: nobody&apos;s BGG wishlist has a game the group doesn&apos;t own, and the buy list is empty.</Empty>
            )}
          </>
        ) : null
      }
      you={
        !rec.me.enoughData ? (
          <Empty>
            Rate or rank at least {MIN_EVIDENCE} games and this fills with picks for you. <TextLink href="/rankings/rate/quick">Quick rate</TextLink> asks about
            the ones that help most.
          </Empty>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate">
              <span>
                These rest on the {rec.evidence[me.id] ?? 0} games you&apos;ve rated, ranked or rated on BGG.
              </span>
              <TextLink href="/rankings/rate/quick">Sharpen them with Quick rate</TextLink>
            </p>
            <Section title="More that fit you">
              <PickGrid picks={rec.me.more} list="me-more" {...cardProps} mode="me" />
            </Section>
            <Section title="On the shelf, not played by you">
              <PickGrid picks={rec.me.shelf} list="me-shelf" {...cardProps} mode="me" owned />
            </Section>
            <HowScored mode="me" />
          </>
        )
      }
    />
  );
}

/** `limited`: a casual account, which doesn't vote on the core group's buy list */
type CardProps = { members: Member[]; meId: string; scoredIds: string[]; mode: "group" | "me"; bga: Awaited<ReturnType<typeof getBgaByBggId>>; limited?: boolean };

function PickGrid({ picks, className, owned, buyList, list, ...card }: CardProps & { picks: Candidate[]; className?: string; owned?: boolean; buyList?: boolean; /** Names this list, so each card's popover has an id of its own */ list: string }) {
  return (
    <ul className={clsx("grid gap-3 xl:grid-cols-2", className)}>
      {picks.map((c) => (
        <PickCard key={c.game.id} c={c} owned={owned} buyList={buyList} slot={`${list}-${c.game.id}`} {...card} />
      ))}
    </ul>
  );
}

function PickCard({ c, members, meId, scoredIds, mode, owned, buyList, bga, limited, slot }: CardProps & { c: Candidate; owned?: boolean; buyList?: boolean; slot: string }) {
  const g = c.game;
  const onBga = bga.get(g.id);
  const nameOf = (id: string) => (id === meId ? "You" : (members.find((m) => m.id === id)?.name ?? "Someone"));
  const names = (ids: string[]) => ids.map(nameOf).join(" & ");
  const mine = c.fits[meId];
  const counted = members.filter((m) => scoredIds.includes(m.id));
  const lean = (mine?.chance ?? 0.5) >= 0.5 ? "good" : "bad";
  // Why: for you, your own reasons; for the group, the keenest person's and, if someone's unlikely to enjoy it, theirs
  const reasons =
    mode === "me"
      ? [...(mine?.reasons ?? [])]
          // The side the guess comes down on first: a 23% leads with why not
          .sort((a, b) => Number(b.tone === lean) - Number(a.tone === lean))
          .slice(0, 2)
          .map((r) => ({ tone: r.tone, text: describeTaste(r, null, nameOf) }))
      : (() => {
          const ranked = scoredIds.map((id) => ({ id, fit: c.fits[id] })).sort((a, b) => b.fit.chance - a.fit.chance);
          const who = (id: string) => (id === meId ? null : nameOf(id));
          const top = ranked[0];
          const low = ranked[ranked.length - 1];
          return [
            ...(top?.fit.reasons.filter((r) => r.tone === "good").slice(0, 1).map((r) => ({ tone: r.tone, text: describeTaste(r, who(top.id), nameOf) })) ?? []),
            ...(low && low !== top ? low.fit.reasons.filter((r) => r.tone === "bad").slice(0, 1).map((r) => ({ tone: r.tone, text: describeTaste(r, who(low.id), nameOf) })) : []),
          ];
        })();
  const sources = c.sources.map((s) => {
    switch (s.kind) {
      case "member":
        return `Added by ${s.name ?? "someone"}`;
      case "wishlist":
        return `On ${names(s.userIds)}'s wishlist${s.priority && s.priority <= 2 ? ` (${WISH_WORDS[s.priority]})` : ""}`;
      case "hot":
        return "Trending on BGG";
      case "top":
        return g.bggRank ? `BGG #${g.bggRank}` : "Well loved on BGG";
      case "upcoming":
        return null; // Has its own line, with a link
    }
  }).filter((s) => s !== null);
  if (owned && c.ownerIds.length) sources.unshift(`On the shelf: ${names(c.ownerIds)}${c.unplayed ? ", never played together" : ""}`);
  const facts = [playerRange(g.minPlayers, g.maxPlayers), playtime(g.minPlaytime, g.maxPlaytime), g.weight ? `weight ${g.weight.toFixed(1)}` : null, g.bggRating && !c.upcoming ? `BGG ${g.bggRating.toFixed(1)}` : null];
  const designers = g.designers?.slice(0, 2).join(" & ");
  const unlikely = mode === "group" ? c.group.unlikely.filter((id) => id !== meId).map(nameOf) : [];

  return (
    <li className="flex gap-3 rounded-xl border border-line bg-card p-3">
      <GameCover src={g.thumbnail} image={g.image} name={g.name} size="lg" className="size-16! sm:size-24!" sizes="96px" />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link href={`/games/${g.id}`} className="font-semibold hover:underline">
              {g.name}
            </Link>
            {g.year && <span className="ml-1.5 text-xs text-slate">{g.year}</span>}
            <p className="text-xs text-slate">
              {facts.filter(Boolean).join(", ")}
              {onBga && (
                <>
                  {", "}
                  <a href={bgaGameUrl(onBga.slug)} target="_blank" rel="noreferrer" className="text-accent underline-offset-4 hover:underline">
                    {owned ? "on BGA" : "try it on BGA"}
                  </a>
                </>
              )}
            </p>
            {designers && <p className="truncate text-xs text-slate">by {designers}</p>}
          </div>
          {mode === "group" && c.group.of > 0 && !c.unscored && (
            <div className="shrink-0 text-right" title="The average of everyone's chances of enjoying it more than their usual game">
              <div className="font-display tabular text-2xl leading-none">{percent(c.group.chance)}</div>
              <div className="text-[0.7rem] text-slate">{c.group.of > 1 ? "likely to enjoy it" : "chance of a hit"}</div>
              {counted.length > 1 && <WhyPopover id={slot} people={counted} fits={c.fits} meId={meId} />}
            </div>
          )}
          {mode === "me" && mine && scoredIds.includes(meId) && !c.unscored && (
            <div className="shrink-0 text-right">
              {mine.said ? (
                <div className="text-xs text-slate">You {saidVerb(mine.said, true, true)}</div>
              ) : (
                <>
                  <div className="font-display tabular text-2xl leading-none">{percent(mine.chance)}</div>
                  <div className="text-[0.7rem] text-slate">{sureness(mine.known)}</div>
                  {counted.length > 1 && <WhyPopover id={slot} people={counted} fits={c.fits} meId={meId} label="Everyone" />}
                </>
              )}
            </div>
          )}
        </div>
        {sources.length > 0 && <p className="mt-1 text-xs text-accent">{[...new Set(sources)].join(", ")}</p>}
        {c.upcoming && (
          <p className="mt-1 text-xs text-slate">
            {c.upcoming.line},{" "}
            <a href={bggUrl(g.id, g.name)} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">
              check its page on BGG
            </a>
          </p>
        )}
        {c.suggestion?.reason && <p className="mt-1.5 text-sm">{c.suggestion.reason}</p>}
        {c.unscored && <p className="mt-1 text-xs text-slate">BGG doesn&apos;t say enough about it yet for a percentage.</p>}
        {(reasons.length > 0 || unlikely.length > 0) && (
          <ul className="mt-2 flex flex-wrap gap-1">
            {reasons.map((r) => (
              <li key={r.text} className={clsx("rounded-full px-2 py-0.5 text-xs text-ink", r.tone === "good" ? "bg-meeple-green/15" : "bg-meeple-red/12")}>
                {r.text}
              </li>
            ))}
            {unlikely.length > 0 && (
              <li className="rounded-full bg-meeple-red/12 px-2 py-0.5 text-xs text-ink">
                {unlikely.join(" & ")} probably won&apos;t enjoy it
              </li>
            )}
          </ul>
        )}

        <div className="mt-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-2 pt-2">
          {mode === "group" && counted.length > 1 && !c.unscored ? <TasteStrip people={counted} fits={c.fits} meId={meId} className="min-w-40 flex-1 sm:max-w-72" /> : <span />}
          {!owned && !limited && (
            <span className="flex flex-wrap items-center justify-end gap-2">
              {c.suggestion && c.suggestion.score !== 0 && <span className="tabular text-xs text-slate">{c.suggestion.score} {Math.abs(c.suggestion.score) === 1 ? "vote" : "votes"}</span>}
              <PickActions gameId={g.id} wanted={c.suggestion?.myVote === 1} notForMe={c.vetoedBy.includes(meId)} />
              {buyList && c.suggestion && <TakeOffBuyList suggestionId={c.suggestion.id} name={g.name} />}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

/** BGG's wishlist priorities worth saying on a card */
const WISH_WORDS: Record<number, string> = { 1: "must have", 2: "love to have" };

/** What the percentages on Discover mean, in plain words. */
function HowScored({ mode }: { mode: "group" | "me" }) {
  return (
    <details className="max-w-2xl text-sm text-slate">
      <summary className="cursor-pointer font-medium text-ink">How the percentages work</summary>
      <div className="mt-2 space-y-2">
        <p>
          A percentage is the chance someone would enjoy a game more than their usual game. It comes from everything they&apos;ve said (faces,
          rankings and their own BGG ratings, each read against how they usually rate), what the others think of that very game, the games
          they&apos;ve rated that it&apos;s most like (by mechanics, designers, themes and weight), and BGG&apos;s rating. With little to go on
          it stays near 50% and says it&apos;s a rough guess. Tested on games people had already rated, as if they were new, a 70% came true
          about 70% of the time.
        </p>
        {mode === "group" ? (
          <p>
            The big number is the average of everyone&apos;s chances. The line under it puts each person where the model expects them, from
            unlikely to likely: bunched up, you agree; spread out, it splits you. A face with a dot is what that person has said; a faint one
            is a rough guess. Games someone is unlikely to enjoy sit lower than their average says, so one unhappy player doesn&apos;t get
            outvoted. People count once they&apos;ve rated or ranked {MIN_EVIDENCE} games.
          </p>
        ) : (
          <p>The reasons are the model&apos;s own: the games you&apos;ve rated that moved this guess the most, and what others think of it.</p>
        )}
        <p>
          <TextLink href="/about#discover">More in How it works</TextLink>
        </p>
      </div>
    </details>
  );
}
