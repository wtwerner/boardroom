import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import clsx from "clsx";
import { Plus } from "lucide-react";
import { CASUAL_NIGHT, GUESS_SHOWN, NIGHT_NAMES } from "@/config";
import type { MeepleColor, Night } from "@/db/enums";
import { nightParam } from "@/components/night-switch";
import { Empty, GameCover, PageHeader, Section, Skeleton, TextLink, buttonClass, playerRange, playtime } from "@/components/ui";
import { SheetButton } from "@/components/sheet";
import { ShowMore } from "@/components/show-more";
import { requireUser } from "@/lib/session";
import { hasBggToken } from "@/lib/bgg";
import { bggUrl } from "@/lib/bgg-links";
import { bgaGameUrl } from "@/lib/bga";
import { getBgaByBggId } from "@/lib/queries";
import { type Candidate, MIN_EVIDENCE, getRecommendations } from "@/lib/recommend";
import { describeTaste, saidVerb, shownLabel, sureness } from "@/lib/taste-words";
import { GuessNumber, TasteStrip, WhyPopover, percent } from "@/components/taste-strip";
import { ReasonText } from "@/components/reason-text";
import { inSentence } from "@/lib/text";
import { PRELAUNCH_LIST_URL, UPCOMING_GROUPS } from "@/lib/upcoming";
import { HEAVY_WEIGHT, TIER_LABEL } from "@/lib/tier";
import { AddSuggestionForm, LoadCatalogButton, NightPanels, PickActions, TakeOffBuyList, TwoPlayerToggle } from "./discover-controls";

export const metadata: Metadata = { title: "Discover" };
// Loading BGG's lists from here can take a while
export const maxDuration = 300;

type Member = { id: string; name: string; image: string | null; color: MeepleColor | null };

export default function DiscoverPage(props: PageProps<"/discover">) {
  return (
    <>
      <PageHeader
        title="Discover"
        lede={
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="text-lg text-slate">Games the group doesn&apos;t own yet</p>
            <Suspense>
              <TwoPlayerToggle />
            </Suspense>
          </div>
        }
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Discover searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/** Where each of the old tabs' links lands now */
const OLD_VIEWS: Record<string, string> = { group: "group", upcoming: "group", wanted: "wanted", you: "you" };

/**
 * One page, games nobody owns: what people want (the buy list and BGG wishlists), the group's best
 * bets for each kind of event's table (and new and upcoming games), then yours. Each game shows up once,
 * in the first of those it's in. A casual account gets the casual night's picks, scored for its
 * people (getNightPeople); the buy list is the core group's.
 */
async function Discover({ searchParams }: { searchParams: PageProps<"/discover">["searchParams"] }) {
  const me = await requireUser();
  const member = me.access === "member";
  const params = await searchParams;
  // Group taste has its own page now
  if (params.view === "taste") redirect("/people/taste");
  const twoPlayer = params.two === "1";
  const night: Night = !member ? "casual" : (CASUAL_NIGHT && nightParam(params.night)) || "core";
  const old = typeof params.view === "string" ? OLD_VIEWS[params.view] : undefined;
  if (old) {
    const q = new URLSearchParams({ ...(twoPlayer && { two: "1" }), ...(night === "casual" && { night }) }).toString();
    redirect(`/discover${q ? `?${q}` : ""}#${old}`);
  }
  const [rec, bga] = await Promise.all([getRecommendations(me.id, me.playerId, { twoPlayer, crowd: member ? "core" : "casual" }), getBgaByBggId()]);
  const members: Member[] = rec.members.map((m) => ({ id: m.id, name: m.name, image: m.image, color: m.color }));
  const cardProps = { members, meId: me.id, scoredIds: rec.scoredMemberIds, bga, limited: !member };

  // What people want shows first; the lists under it leave those out, so each game shows once
  const wanted = member ? rec.group.wanted : [];
  const wantedIds = new Set(wanted.map((c) => c.game.id));
  const unwanted = (list: Candidate[]) => list.filter((c) => !wantedIds.has(c.game.id));

  const nights: Night[] = !member ? ["casual"] : CASUAL_NIGHT ? ["core", "casual"] : ["core"];
  // "4 players, heavy games" or "6 players, up to weight 2.3"
  const tableOf = (n: Night) => {
    const t = rec.nights[n];
    const weight = n === "core" ? inSentence(TIER_LABEL.heavy) : t.maxWeight !== null && t.maxWeight < HEAVY_WEIGHT ? `up to weight ${t.maxWeight}` : inSentence(TIER_LABEL.light);
    return `${t.tableSize} players, ${weight}`;
  };
  const panelFor = (n: Night) => {
    const t = rec.nights[n];
    const more = unwanted(t.more);
    const soon = unwanted(UPCOMING_GROUPS.flatMap((u) => t.upcoming[u.kind]));
    return (
      <div className="space-y-8">
        {more.length ? (
          <PickList picks={more} list={`more-${n}`} {...cardProps} mode="group" />
        ) : t.more.length ? (
          <Empty>The best fits are all in Wanted, above.</Empty>
        ) : (
          <Empty>
            Nothing yet. The nightly sync fills this from BGG.
            {member && hasBggToken() && <LoadCatalogButton />}
          </Empty>
        )}
        {soon.length > 0 && (
          <Section level={3} title="New and upcoming">
            <PickList picks={soon} list={`soon-${n}`} {...cardProps} mode="group" />
          </Section>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-12">
      {member && (
        <Section
          id="wanted"
          title="Wanted"
          className="scroll-mt-6"
          action={
            <SheetButton label={<><Plus className="size-4" aria-hidden /> Add a game</>} title="Add a game to the buy list" className={buttonClass("secondary", "py-1.5")}>
              <AddSuggestionForm />
            </SheetButton>
          }
        >
          {wanted.length ? (
            <PickList picks={wanted} list="wanted" {...cardProps} mode="group" buyList />
          ) : (
            <Empty>Nothing yet. Tap Want it on a game below, or add one. Games on someone&apos;s BGG wishlist show here too.</Empty>
          )}
        </Section>
      )}

      <Section
        id="group"
        title={member ? "Best bets for the group" : `Best bets for the ${inSentence(NIGHT_NAMES.casual)}`}
        className="scroll-mt-6"
        action={member && <TextLink href="/shelf?shame=1">Already on the shelf, never played</TextLink>}
      >
        <NightPanels
          initial={night}
          // What's sent to the browser is readable there: a casual account's page doesn't carry the core group's night's name
          options={nights.map((n) => ({ night: n, name: NIGHT_NAMES[n], detail: tableOf(n) }))}
          panels={Object.fromEntries(nights.map((n) => [n, panelFor(n)]))}
        />
      </Section>

      <Section id="you" title="Best bets for you" className="scroll-mt-6" action={<TextLink href="/rankings/rate/quick">Sharpen them with Quick rate</TextLink>}>
        {!rec.me.enoughData ? (
          <Empty>Rate or rank {MIN_EVIDENCE} games and your picks show here.</Empty>
        ) : unwanted(rec.me.more).length ? (
          <PickList picks={unwanted(rec.me.more)} list="me-more" {...cardProps} mode="me" />
        ) : rec.me.more.length ? (
          <Empty>Your best fits are all in Wanted, above.</Empty>
        ) : (
          <Empty>Rate or rank {MIN_EVIDENCE} games and your picks show here.</Empty>
        )}
      </Section>

      <HowScored />
    </div>
  );
}

/** `limited`: a casual account, which doesn't vote on the core group's buy list */
type CardProps = { members: Member[]; meId: string; scoredIds: string[]; mode: "group" | "me"; bga: Awaited<ReturnType<typeof getBgaByBggId>>; limited?: boolean };

function PickList({ picks, list, ...card }: CardProps & { picks: Candidate[]; buyList?: boolean; /** Names this list, so each card's popover has an id of its own */ list: string }) {
  return (
    <ShowMore>
      {picks.map((c, i) => (
        <PickCard key={c.game.id} c={c} slot={`${list}-${c.game.id}`} first={i === 0} {...card} />
      ))}
    </ShowMore>
  );
}

function PickCard({ c, members, meId, scoredIds, mode, buyList, bga, limited, slot, first }: CardProps & { c: Candidate; buyList?: boolean; slot: string; /** The list's first card says what the line of faces means */ first: boolean }) {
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
          .map((r) => ({ tone: r.tone, reason: r, who: null as string | null }))
      : (() => {
          const ranked = scoredIds.map((id) => ({ id, fit: c.fits[id] })).sort((a, b) => b.fit.chance - a.fit.chance);
          const who = (id: string) => (id === meId ? null : nameOf(id));
          const top = ranked[0];
          const low = ranked[ranked.length - 1];
          return [
            ...(top?.fit.reasons.filter((r) => r.tone === "good").slice(0, 1).map((r) => ({ tone: r.tone, reason: r, who: who(top.id) })) ?? []),
            ...(low && low !== top ? low.fit.reasons.filter((r) => r.tone === "bad").slice(0, 1).map((r) => ({ tone: r.tone, reason: r, who: who(low.id) })) : []),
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
                    try it on BGA
                  </a>
                </>
              )}
            </p>
            {designers && <p className="truncate text-xs text-slate">by {designers}</p>}
          </div>
          {mode === "group" && c.group.of > 0 && !c.unscored && (
            <div className="shrink-0 text-right" title={`Each person's ${shownLabel(GUESS_SHOWN)}, averaged over everyone`}>
              <div className="font-display tabular text-2xl leading-none">{percent(c.group.shown)}</div>
              <div className="ml-auto max-w-24 text-[0.7rem] leading-tight text-balance text-slate">{shownLabel(GUESS_SHOWN)}</div>
              {counted.length > 1 && <WhyPopover id={slot} people={counted} fits={c.fits} shown={GUESS_SHOWN} meId={meId} />}
            </div>
          )}
          {mode === "me" && mine && scoredIds.includes(meId) && !c.unscored && (
            <div className="shrink-0 text-right">
              {mine.said ? (
                <div className="text-xs text-slate">You {saidVerb(mine.said, true, true)}</div>
              ) : (
                <>
                  <div className="font-display tabular text-2xl leading-none">
                    <GuessNumber fit={mine} shown={GUESS_SHOWN} />
                  </div>
                  <div className="text-[0.7rem] text-slate">{sureness(mine.known)}</div>
                  {counted.length > 1 && <WhyPopover id={slot} people={counted} fits={c.fits} shown={GUESS_SHOWN} meId={meId} label="Everyone" />}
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
              <li key={describeTaste(r.reason, r.who, nameOf)} className={clsx("rounded-full px-2 py-0.5 text-xs text-ink", r.tone === "good" ? "bg-meeple-green/15" : "bg-meeple-red/12")}>
                <ReasonText reason={r.reason} who={r.who} nameOf={nameOf} />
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
          {mode === "group" && counted.length > 1 && !c.unscored ? <TasteStrip people={counted} fits={c.fits} shown={GUESS_SHOWN} meId={meId} labels={first} className="min-w-40 flex-1 sm:max-w-72" /> : <span />}
          {!limited && (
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
function HowScored() {
  return (
    <details className="max-w-2xl text-sm text-slate">
      <summary className="cursor-pointer font-medium text-ink">How the percentages work</summary>
      <div className="mt-2 space-y-2">
        <p>
          {GUESS_SHOWN === "faces" ? (
            <>
              A percentage is the chance someone would love a game, give it a 😍. The odds of each face come from where the game would likely sit among what they&apos;ve rated,
              and how often they give each face: someone who likes most of what they play will likely like this too. It comes from everything they&apos;ve said (faces,
            </>
          ) : (
            <>A percentage is the chance someone would enjoy a game more than the average game they&apos;ve rated. Most of what people rate they like, so a game they like but rank low can sit under 50%. It comes from everything they&apos;ve said (faces,</>
          )}
          rankings and their own BGG ratings, each read against how they usually rate), what the others think of that very game, the games
          they&apos;ve rated that it&apos;s most like (by mechanics, designers, themes and weight), and BGG&apos;s rating. With little to go on
          it stays near {GUESS_SHOWN === "faces" ? "how often they give a 😍" : "50%"} and says it&apos;s a rough guess. Tested on games people had already rated, as if they were new,{" "}
          {GUESS_SHOWN === "faces" ? "the odds of each face came true about as often as they said" : "a 70% came true about 70% of the time"}.
        </p>
        <p>
          The group&apos;s number is the average of everyone&apos;s chances. The line under it puts each person where the model expects them, from
          {GUESS_SHOWN === "faces" ? " 🙁 to 😍" : " below their average to above it"}: bunched up, you agree; spread out, it splits you. A face with a dot is what that person has said; a faint one
          is a rough guess. Games someone is unlikely to enjoy sit lower than their average says, so one unhappy player doesn&apos;t get
          outvoted. People count once they&apos;ve rated or ranked {MIN_EVIDENCE} games.
        </p>
        <p>
          New and upcoming games come from{" "}
          <a href={PRELAUNCH_LIST_URL} target="_blank" rel="noreferrer" className="text-accent underline-offset-4 hover:underline">
            a list BGG members keep
          </a>
          , recent Kickstarter and Gamefound games, and new games trending on BGG or on someone&apos;s wishlist. BGG&apos;s rating doesn&apos;t count
          for them, since this early it comes mostly from fans. BGG doesn&apos;t say whether a campaign is funding now, so check its page.
        </p>
        <p>
          <TextLink href="/about#discover">More in How it works</TextLink>
        </p>
      </div>
    </details>
  );
}
