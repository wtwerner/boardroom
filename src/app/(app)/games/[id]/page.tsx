import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { Suspense } from "react";
import { CASUAL_NIGHT, DEMO, GROUP_NIGHTS, GUESS_SHOWN, NIGHT_NAMES, SHOW_BGG_RATINGS, TRACK_WINS } from "@/config";
import { NightTag } from "@/components/night-row";
import { PrepLinks } from "@/components/prep-links";
import { Empty, Face, GameCover, Panel, PlayerChip, Section, Skeleton, formatDate, PLAY_DATE, playerRange, playtime } from "@/components/ui";
import { GuessNumber, OddsBar, TasteStrip, oddsWords, percent } from "@/components/taste-strip";
import { ReasonText } from "@/components/reason-text";
import { getGameTaste } from "@/lib/recommend";
import { shownLabel, sureness } from "@/lib/taste-words";
import { requireUser } from "@/lib/session";
import { getBgaGame, getGame, getGamePlaces, getMembers, getMustPlayLeft, getMyBggRatings } from "@/lib/queries";
import { formatBggRating, suggestSentiments } from "@/lib/bgg-ratings";
import { rankingsHref } from "../../rankings/tabs";
import { bgaFacts, bgaGameUrl } from "@/lib/bga";
import { bggUrl } from "@/lib/bgg-links";
import { SENTIMENT_LABEL } from "@/lib/sentiment";
import { inSentence } from "@/lib/text";
import { HEAVY_WEIGHT, TIER_LABEL, gameTier } from "@/lib/tier";
import { OnlineToggle } from "../../online/online-controls";
import { OpinionControls } from "./opinion-controls";
import { LogPlay } from "../../events/log-play";
import { TierControl } from "./tier-control";
import { Trophy } from "lucide-react";
import { togetherRecord, winRecords } from "@/lib/wins";

export const metadata: Metadata = { title: "Game" };

export default function GamePage(props: PageProps<"/games/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <Game params={props.params} />
    </Suspense>
  );
}

async function Game({ params }: { params: PageProps<"/games/[id]">["params"] }) {
  const me = await requireUser();
  // A casual account sees everything about the game but the core group's: its nights' plays and
  // places, and moving it between ranking lists, which is the members' housekeeping
  const limited = me.access !== "member";
  const id = Number((await params).id);
  const [data, everyone, members, mustPlayLeft, bga, myBgg, taste] = await Promise.all([
    getGame(id, me.id),
    getMembers("casual"),
    limited ? [] : getMembers(),
    getMustPlayLeft(me.id, id),
    getBgaGame(id),
    getMyBggRatings(me.id),
    getGameTaste(id, limited ? "casual" : "core"),
  ]);
  if (!data) notFound();
  const { game: g, owners, opinions, mine } = data;
  // What everyone thinks: every member for a member, and anyone else who's said something or owns it.
  // A casual account sees only the people who have, so the list doesn't spell out the core group
  // With BGG ratings shown, rating it there counts as having said something
  const said = new Set([
    ...opinions.filter((o) => o.sentiment || o.mustPlay || o.wantToPlay || o.playOnline).map((o) => o.userId),
    ...owners.filter((o) => o.own || o.wishlist || (SHOW_BGG_RATINGS && o.rating !== null)).map((o) => o.userId),
  ]);
  const coreIds = new Set(members.map((m) => m.id));
  const thinkers = everyone.filter((m) => coreIds.has(m.id) || said.has(m.id));
  const plays = limited ? data.plays.filter((p) => p.night === "casual") : data.plays;
  const tier = gameTier(g);
  const places = await getGamePlaces(g.id, tier, limited ? ["casual"] : GROUP_NIGHTS);
  const memberById = new Map(everyone.map((m) => [m.id, m]));
  // Plays people have logged on BGG: who knows the game, even if not from the group's table
  const loggedOnBgg = owners.filter((o) => o.bggPlays && memberById.has(o.userId)).sort((a, b) => b.bggPlays! - a.bggPlays!);

  // How many times each player has played it
  const record = new Map<number, { name: string; color: (typeof plays)[number]["players"][number]["color"]; plays: number }>();
  for (const p of plays)
    for (const s of p.players) {
      const r = record.get(s.playerId) ?? { name: s.name, color: s.color, plays: 0 };
      r.plays++;
      record.set(s.playerId, r);
    }

  // Who wins it, for a group that tracks that: each player's wins, and the table's at a co-op game
  const results = TRACK_WINS ? plays.map((p) => ({ game: String(g.id), date: p.playedOn, players: p.players.map((s) => s.playerId), outcome: p.outcome, winners: p.players.filter((s) => s.won).map((s) => s.playerId) })) : [];
  const wins = winRecords(results);
  const together = togetherRecord(results);
  const chipName = (id: number, r: { name: string; plays: number }) => {
    const w = wins.get(id);
    return w ? `${r.name} ${r.plays}× · won ${w.wins}` : `${r.name} ${r.plays}×`;
  };

  const tasteFor = (id: string) => taste?.fits[id];
  const nameOf = (id: string) => (id === me.id ? "You" : (memberById.get(id)?.name ?? "Someone"));
  const designers = g.designers?.length ? g.designers : null;
  const recent = plays.slice(0, 5);

  return (
    <div className="space-y-10">
      <header className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-8">
        <Link href="/shelf" className="col-span-2 inline-flex items-center gap-1 text-sm font-medium text-accent underline-offset-4 hover:underline">
          <span aria-hidden>←</span> Shelf
        </Link>
        <GameCover src={g.thumbnail} image={g.image} name={g.name} size="xl" className="max-sm:size-24! sm:row-span-2" />
        <div className="min-w-0 self-center sm:self-start">
          <h1 className="font-display text-3xl leading-tight sm:text-4xl">
            {g.name}
            {g.year && <span className="ml-2 align-middle font-sans text-base font-normal text-slate">{g.year}</span>}
          </h1>
          {designers && <p className="mt-1 text-sm text-slate">by {designers.slice(0, 3).join(", ")}</p>}
        </div>
        <div className="col-span-2 min-w-0 space-y-5 sm:col-span-1 sm:col-start-2">
          <dl className="grid max-w-xl grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Players" value={playerRange(g.minPlayers, g.maxPlayers) ?? "–"} note={g.bestPlayers?.length ? `best at ${g.bestPlayers.join(", ")}` : null} />
            <Stat label="Time" value={playtime(g.minPlaytime, g.maxPlaytime) ?? "–"} />
            <Stat label="Weight" value={g.weight ? g.weight.toFixed(1) : "–"} note={g.weight ? "of 5" : null} />
            <Stat label="BGG" value={g.bggRating ? g.bggRating.toFixed(1) : "–"} note={g.bggRank ? `#${g.bggRank}` : null} />
          </dl>
          {g.notRecommendedPlayers?.length ? <p className="-mt-3 text-xs text-slate">BGG&apos;s voters advise against {g.notRecommendedPlayers.join(" or ")} players.</p> : null}
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <a className="text-accent underline-offset-4 hover:underline" href={bggUrl(g.id, g.name)} target="_blank" rel="noreferrer">
              BoardGameGeek
            </a>
            {bga && (
              <a
                className="text-accent underline-offset-4 hover:underline"
                href={bgaGameUrl(bga.slug)}
                target="_blank"
                rel="noreferrer"
                title={[...bgaFacts(bga), bga.premium && "Premium"].filter(Boolean).join(", ")}
              >
                Play on Board Game Arena{bga.premium && <span className="text-slate"> (Premium)</span>}
              </a>
            )}
            {places.map((p, i) => (
              <Link key={p.night} href={rankingsHref(tier, p.night)} className="text-slate underline-offset-4 hover:underline">
                #{p.place} of {p.of}
                {i === 0 && ` ${inSentence(TIER_LABEL[tier])}`}
                {CASUAL_NIGHT ? ` for the ${inSentence(NIGHT_NAMES[p.night])}` : " in the group's list"}
              </Link>
            ))}
          </p>
          <div className="max-w-xl rounded-xl border border-line bg-card p-4">
            <OpinionControls
              gameId={g.id}
              sentiment={mine?.sentiment ?? null}
              wantToPlay={mine?.wantToPlay ?? false}
              mustPlay={mine?.mustPlay ?? false}
              mustPlayLeft={mustPlayLeft}
              bggRating={myBgg.get(g.id) ?? null}
              suggested={myBgg.has(g.id) ? (suggestSentiments(myBgg).get(g.id) ?? null) : null}
              extra={bga && <OnlineToggle gameId={g.id} on={mine?.playOnline ?? false} label="Up for it on BGA" size="md" />}
            />
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section
          title="Who'd enjoy it"
          action={
            taste && taste.group.of > 0 ? (
              <span className="text-right" title={`Each person's ${shownLabel(GUESS_SHOWN)}, averaged over everyone`}>
                <span className="font-display tabular block text-xl leading-none">{percent(taste.group.shown)}</span>
                <span className="ml-auto block max-w-28 text-xs leading-tight text-balance text-slate">{shownLabel(GUESS_SHOWN)}</span>
              </span>
            ) : undefined
          }
        >
          {taste && taste.people.length > 1 && <TasteStrip people={taste.people} fits={taste.fits} shown={GUESS_SHOWN} meId={me.id} className="mb-3 max-w-md" />}
          <Panel className="divide-y divide-line">
            {thinkers.map((m) => {
              const o = opinions.find((x) => x.userId === m.id);
              const owned = owners.find((x) => x.userId === m.id && x.own);
              const bgg = SHOW_BGG_RATINGS ? owners.find((x) => x.userId === m.id)?.rating : null;
              const f = tasteFor(m.id);
              const why = f && !f.said ? f.reasons.find((r) => r.tone === (f.chance >= 0.5 ? "good" : "bad")) : null;
              const wishes = owners.some((x) => x.userId === m.id && x.wishlist);
              const tags = [o?.mustPlay && "🔥 must play", o?.wantToPlay && "wants to play", o?.playOnline && "up for it on BGA", owned && "owns it", wishes && "on their wishlist"].filter(Boolean);
              return (
                <div key={m.id} className="flex items-start gap-2.5 px-3 py-2.5 text-sm">
                  <Face src={m.image} name={m.name} color={m.color} className="mt-0.5 size-6" />
                  <div className="min-w-0 flex-1">
                    <span className="font-medium">{m.name}</span>
                    {tags.length > 0 && <span className="block text-xs text-slate">{tags.join(" · ")}</span>}
                    {why && <span className="block text-xs text-slate"><ReasonText reason={why} who={m.id === me.id ? null : m.name} nameOf={nameOf} /></span>}
                  </div>
                  <span className="shrink-0 text-right text-slate">
                    {o?.sentiment ? (
                      <span className="text-ink">
                        {SENTIMENT_LABEL[o.sentiment].emoji} {SENTIMENT_LABEL[o.sentiment].label}
                      </span>
                    ) : f && !f.said ? (
                      <span title={GUESS_SHOWN === "faces" && f.odds ? `The model's guess: ${oddsWords(f.odds)}` : "The model's guess: the chance it beats the average game they've rated"}>
                        <span className="tabular text-ink">
                          <GuessNumber fit={f} shown={GUESS_SHOWN} />
                        </span>{" "}
                        <span className="text-xs">{sureness(f.known)}</span>
                        {GUESS_SHOWN === "faces" && f.odds && <OddsBar odds={f.odds} className="mt-1 ml-auto w-24" />}
                      </span>
                    ) : bgg ? null : (
                      <span className="text-xs">no opinion yet</span>
                    )}
                    {bgg && <span className="block text-xs">{formatBggRating(bgg)} on BGG</span>}
                  </span>
                </div>
              );
            })}
          </Panel>
        </Section>

        <div className="space-y-10">
          <Section title={`Plays (${plays.length})`} action={<LogPlay gameId={g.id} variant="secondary" />}>
            {record.size ? (
              <>
                <ul className="mb-3 flex flex-wrap gap-1.5">
                  {[...record.entries()]
                    .sort(([, a], [, b]) => b.plays - a.plays)
                    .map(([id, r]) => (
                      <li key={id}>
                        <PlayerChip name={chipName(id, r)} color={r.color} />
                      </li>
                    ))}
                </ul>
                {together.played > 0 && (
                  <p className="mb-3 text-sm text-slate">
                    Won together {together.won} of {together.played} times
                  </p>
                )}
                <ul className="space-y-1.5 text-sm">
                  {recent.map((p) => (
                    <li key={p.id} className="flex items-center gap-2">
                      <span className="tabular w-36 shrink-0 text-slate">{formatDate(p.playedOn, PLAY_DATE)}</span>
                      <NightTag night={p.night} />
                      <PlayPeople players={p.players} outcome={TRACK_WINS ? p.outcome : null} />
                    </li>
                  ))}
                </ul>
                {plays.length > recent.length && (
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-accent">All {plays.length} plays</summary>
                    <ul className="mt-2 space-y-1.5">
                      {plays.slice(recent.length).map((p) => (
                        <li key={p.id} className="flex items-center gap-2">
                          <span className="tabular w-36 shrink-0 text-slate">{formatDate(p.playedOn, PLAY_DATE)}</span>
                          <NightTag night={p.night} />
                          <PlayPeople players={p.players} outcome={TRACK_WINS ? p.outcome : null} />
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            ) : (
              <Empty>Not played together yet.</Empty>
            )}
            {loggedOnBgg.length > 0 && (
              <p className="mt-2 text-xs text-slate">
                Logged on BGG, with the group or anywhere: {loggedOnBgg.map((o) => `${memberById.get(o.userId)!.name} ${o.bggPlays}×`).join(", ")}.
              </p>
            )}
          </Section>

          <Section title="Rules and how-to-play videos">
            <Panel className="px-3 py-2.5">
              <PrepLinks game={g} links={g.prepLinks} lockLinks={DEMO} canRemove={!limited} />
            </Panel>
          </Section>
        </div>
      </div>

      {taste && taste.neighbors.length > 0 && (
        <Section title="Fans also rate highly" action={<span className="text-xs text-slate">from BGG players&apos; ratings</span>}>
          <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {taste.neighbors.map((n) => (
              <li key={n.id}>
                <Link href={`/games/${n.id}`} className="group block space-y-1.5">
                  <GameCover src={n.thumbnail} name={n.name} size="fluid" sizes="160px" />
                  <span className="line-clamp-2 text-sm leading-snug font-medium group-hover:underline">{n.name}</span>
                  <span className="block text-xs text-slate">{[n.weight && `weight ${n.weight.toFixed(1)}`, n.bggRating && `BGG ${n.bggRating.toFixed(1)}`].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {g.description && (
        <Section title="About">
          <details className="group max-w-[70ch] text-sm leading-relaxed text-slate">
            <summary className="cursor-pointer list-none">
              <span className="line-clamp-4 whitespace-pre-line group-open:hidden">{g.description}</span>
              <span className="mt-1 inline-block text-accent group-open:hidden">Read more</span>
            </summary>
            <p className="whitespace-pre-line">{g.description}</p>
          </details>
        </Section>
      )}

      {!limited && (
        <TierControl gameId={g.id} weight={g.weight} override={g.tier} byWeight={gameTier({ weight: g.weight, tier: null })} cutoff={HEAVY_WEIGHT} labels={TIER_LABEL} />
      )}

    </div>
  );
}

/** One of the header's facts: a label, the number, and a note under it */
function Stat({ label, value, note }: { label: string; value: string; note?: string | null }) {
  return (
    <div className="rounded-lg border border-line bg-card px-3 py-2">
      <dt className="text-[0.7rem] tracking-wide text-slate uppercase">{label}</dt>
      <dd className={clsx("font-display tabular leading-tight whitespace-nowrap", value.length > 6 ? "text-base" : "text-lg")}>{value}</dd>
      {note && <dd className="text-xs text-slate">{note}</dd>}
    </div>
  );
}

/** Who played, and who won when the group tracks that */
function PlayPeople({ players, outcome }: { players: { name: string; won: boolean }[]; outcome: string | null }) {
  const winners = players.filter((x) => x.won).map((x) => x.name);
  const said = outcome === "lost" ? "everyone lost" : outcome === "none" ? "no winner" : outcome === "won" && winners.length ? (winners.length === players.length && players.length > 1 ? "won together" : `${winners.join(" and ")} won`) : null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-slate">
      <span className="truncate">{players.map((x) => x.name).join(", ")}</span>
      {said && (
        <span className="flex shrink-0 items-center gap-0.5 text-ink">
          <Trophy className="size-3 text-meeple-yellow" aria-hidden />
          {said}
        </span>
      )}
    </span>
  );
}
