import type { Metadata } from "next";
import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import clsx from "clsx";
import { HEAVY_WEIGHT, NIGHT_NAMES, TRACK_WINS } from "@/config";
import type { Night } from "@/db/enums";
import { MonthColumns, Stat } from "@/components/charts";
import { ShowMore } from "@/components/show-more";
import { Empty, GameCover, Meeple, PageHeader, Panel, Section, Skeleton, TextLink, formatDate } from "@/components/ui";
import { getNightsByDate } from "@/lib/events";
import { localDate, monthLabel, recentMonths } from "@/lib/nights";
import { getStatPlays } from "@/lib/queries";
import { MIN_EVIDENCE, getTasteInsights } from "@/lib/recommend";
import { nightsFor, requireUser } from "@/lib/session";
import { type StatEvent, type StatPlay, buildStats, yearRows } from "@/lib/play-stats";
import { TIER_LABEL } from "@/lib/tier";
import { inSentence } from "@/lib/text";
import { MIN_CONTESTS, type WinRecord, bestGames, togetherRecord, winRecords, winStreak } from "@/lib/wins";

export const metadata: Metadata = { title: "Stats" };

export default function StatsPage(props: PageProps<"/stats">) {
  return (
    <Suspense fallback={<StatsSkeleton />}>
      <Stats searchParams={props.searchParams} />
    </Suspense>
  );
}

type Games = Awaited<ReturnType<typeof getStatPlays>>["games"];
type Players = Awaited<ReturnType<typeof getStatPlays>>["players"];

/**
 * The group's numbers, for all time or one year: the totals, records, the games played most and
 * who comes. Counted from the plays of the kinds of night someone sees.
 */
async function Stats({ searchParams }: { searchParams: PageProps<"/stats">["searchParams"] }) {
  const me = await requireUser();
  const nights = nightsFor(me);
  const { plays, games, players } = await getStatPlays(nights);
  const years = yearRows(plays);
  const asked = (await searchParams).year;
  const year = years.find((y) => y.year === asked)?.year ?? null;
  const s = buildStats(plays, year);

  if (!plays.length) {
    return (
      <>
        <PageHeader title="Stats" />
        <Empty>
          Once games are logged, the numbers show up here. <TextLink href="/events">Events</TextLink>
        </Empty>
      </>
    );
  }

  const r = s.records;
  // The events the records point at, to link to their pages
  const recordEvents = [r.biggest, r.crowded].filter((e): e is StatEvent => e !== null);
  const pages = await getNightsByDate(recordEvents.map((e) => ({ night: e.night, date: e.date })));
  const eventHref = (e: StatEvent) => pages.get(`${e.night}:${e.date}`)?.id;

  const today = localDate(new Date());
  const months = year
    ? Array.from({ length: year === today.slice(0, 4) ? Number(today.slice(5, 7)) : 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`)
    : recentMonths(today);

  return (
    <>
      <PageHeader title={year ? `Stats for ${year}` : "Stats"} lede={!year && s.first && <p className="text-lg text-slate">Since {formatDate(s.first, { month: "long", year: "numeric" })}</p>}>
        {years.length > 1 && <YearSwitch years={years.map((y) => y.year)} current={year} />}
      </PageHeader>

      <div className="space-y-10">
        <dl className={clsx("grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line", year ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
          <Stat label="Plays" value={s.totals.plays.total} split={s.totals.plays} nights={nights} />
          <Stat label="Events" value={s.totals.events.total} split={s.totals.events} nights={nights} />
          <Stat label="Different games" value={s.games} />
          {year && <Stat label="New to the group" value={s.newGames.length} />}
          <Stat label="People who played" value={s.players} />
        </dl>

        <div className="grid gap-10 lg:grid-cols-5">
          <Section title={year ? "Plays per month" : "Last 12 months"} className="lg:col-span-2">
            <MonthColumns data={monthCounts(plays, months)} nights={nights} />
          </Section>
          <Section title="Records" className="lg:col-span-3">
            <dl className={clsx("grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3", FILL_ROW)}>
              {r.streak && r.streak.weeks > 1 && <Record label="Weeks in a row" value={r.streak.weeks} detail={dateRange(r.streak.from, r.streak.to)} />}
              {r.biggest && (
                <Record
                  label="Most games at one event"
                  value={r.biggest.plays}
                  detail={<EventDate date={r.biggest.date} href={eventHref(r.biggest)} />}
                />
              )}
              {r.crowded && r.crowded.people > 1 && (
                <Record label="Most people at one event" value={r.crowded.people} detail={<EventDate date={r.crowded.date} href={eventHref(r.crowded)} />} />
              )}
              {r.perEvent && <Record label="Games per event" value={r.perEvent.plays.toFixed(1)} detail={`with ${r.perEvent.people.toFixed(1)} people on average`} />}
              {r.busiest && <Record label="Busiest month" value={monthLabel(r.busiest.month, true)} words detail={`${count(r.busiest.plays, "play")} at ${count(r.busiest.events, "event")}`} />}
              {r.usualDay && <Record label="Usual day" value={WEEKDAYS[r.usualDay.day]} words detail={`${Math.round(r.usualDay.share * 100)}% of events`} />}
              {r.gap && r.gap.days > 1 && <Record label="Longest break" value={`${r.gap.days} days`} detail={dateRange(r.gap.from, r.gap.to)} />}
              {r.heavyShare ? <Record label={`${TIER_LABEL.heavy} played`} value={`${Math.round(r.heavyShare * 100)}%`} detail={`of plays, weight ${HEAVY_WEIGHT} and up`} /> : null}
              {r.heaviest && <HeaviestRecord play={r.heaviest} games={games} />}
            </dl>
          </Section>
        </div>

        <Section title="Most played">
          <ol className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-6">
            {s.mostPlayed.slice(0, 12).map((g, i) => (
              <li key={g.game}>
                <GameTile game={games.get(g.game)!} lead={i + 1}>
                  <span className="tabular block text-xs text-slate">
                    {count(g.plays, "play")} · {count(g.people, "person", "people")}
                  </span>
                </GameTile>
              </li>
            ))}
          </ol>
        </Section>

        <Section title="Who comes">
          <People people={s.people} players={players} games={games} nights={nights} />
        </Section>

        {TRACK_WINS && <WhoWins plays={year ? plays.filter((p) => p.date.startsWith(year)) : plays} players={players} games={games} />}

        {year ? (
          s.newGames.length > 0 && (
            <Section title="New to the group">
              <ShowMore first={12} listClassName="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-6">
                {s.newGames.map((g) => (
                  <li key={g.game}>
                    <GameTile game={games.get(g.game)!}>
                      <span className="block text-xs text-slate">{formatDate(g.date, { month: "short", day: "numeric" })}</span>
                    </GameTile>
                  </li>
                ))}
              </ShowMore>
            </Section>
          )
        ) : (
          <>
            {years.length > 1 && <YearTable years={years} />}
            <Section title="Newest to the group">
              <ol className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-6">
                {s.newGames.slice(0, 6).map((g) => (
                  <li key={g.game}>
                    <GameTile game={games.get(g.game)!}>
                      <span className="block text-xs text-slate">{formatDate(g.date, { month: "short", day: "numeric", year: "numeric" })}</span>
                    </GameTile>
                  </li>
                ))}
              </ol>
            </Section>
          </>
        )}

        {!year && (
          <Suspense fallback={<Skeleton className="h-24" />}>
            <TasteHeadlines night={me.access === "member" ? "core" : "casual"} />
          </Suspense>
        )}
      </div>
    </>
  );
}

/** The last tile stretches to the end of its row, so a short row leaves no gap */
const FILL_ROW =
  "max-sm:[&>:last-child:nth-child(odd)]:col-span-2 sm:[&>:last-child:nth-child(3n+1)]:col-span-3 sm:[&>:last-child:nth-child(3n+2)]:col-span-2";

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** "1 play", "3 plays" */
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "Jan 6 – Mar 3, 2025", or with both years when it spans two */
function dateRange(from: string, to: string) {
  if (from.slice(0, 4) === to.slice(0, 4)) return `${formatDate(from, { month: "short", day: "numeric" })} – ${formatDate(to, { month: "short", day: "numeric", year: "numeric" })}`;
  return `${formatDate(from, { month: "short", day: "numeric", year: "numeric" })} – ${formatDate(to, { month: "short", day: "numeric", year: "numeric" })}`;
}

/** Plays on each kind of night in each of these months ("2025-03") */
function monthCounts(plays: StatPlay[], months: string[]) {
  const by = new Map(months.map((month) => [month, { month, core: 0, casual: 0 }]));
  for (const p of plays) {
    const m = by.get(p.date.slice(0, 7));
    if (m) m[p.night]++;
  }
  return [...by.values()];
}

function YearSwitch({ years, current }: { years: string[]; current: string | null }) {
  const tab = (active: boolean) => clsx("rounded-md px-3 py-1.5 text-sm font-medium", active ? "bg-card text-ink shadow-token" : "text-slate hover:text-ink");
  return (
    <nav aria-label="Which year" className="flex max-w-full flex-wrap gap-1 rounded-lg border border-line bg-table p-1">
      <Link href="/stats" aria-current={current === null ? "page" : undefined} className={tab(current === null)}>
        All time
      </Link>
      {years.map((y) => (
        <Link key={y} href={`/stats?year=${y}`} aria-current={current === y ? "page" : undefined} className={clsx(tab(current === y), "tabular")}>
          {y}
        </Link>
      ))}
    </nav>
  );
}

function Record({ label, value, detail, words }: { label: string; value: ReactNode; detail?: ReactNode; /** A value in words, a size down so "Wednesdays" fits */ words?: boolean }) {
  return (
    <div className="min-w-0 bg-card px-4 py-3">
      <dt className="text-sm text-slate">{label}</dt>
      <dd className={clsx("font-display tabular mt-0.5 truncate", words ? "text-xl leading-8" : "text-2xl")}>{value}</dd>
      {detail && <dd className="mt-0.5 text-xs text-slate">{detail}</dd>}
    </div>
  );
}

function EventDate({ date, href }: { date: string; href?: number }) {
  const text = formatDate(date, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  return href ? <TextLink href={`/events/${href}`}>{text}</TextLink> : text;
}

function HeaviestRecord({ play, games }: { play: StatPlay; games: Games }) {
  const g = games.get(play.game)!;
  return (
    <div className="min-w-0 bg-card px-4 py-3">
      <dt className="text-sm text-slate">Heaviest game played</dt>
      <dd className="mt-1 truncate font-medium">{g.id ? <TextLink href={`/games/${g.id}`}>{g.name}</TextLink> : g.name}</dd>
      <dd className="tabular mt-0.5 text-xs text-slate">BGG weight {play.weight!.toFixed(2)}</dd>
    </div>
  );
}

function GameTile({ game: g, lead, children }: { game: Games extends Map<string, infer G> ? G : never; lead?: number; children?: ReactNode }) {
  const body = (
    <>
      <span className="relative block">
        <GameCover src={g.thumbnail} image={g.image} name={g.name} size="fluid" sizes="(min-width: 640px) 12vw, 30vw" />
        {lead !== undefined && (
          <span className="font-display tabular absolute top-1 left-1 grid size-6 place-items-center rounded-full bg-card/90 text-sm text-accent shadow-token">{lead}</span>
        )}
      </span>
      <span className="mt-1.5 block truncate text-sm font-medium group-hover:underline">{g.name}</span>
    </>
  );
  return g.id ? (
    <Link href={`/games/${g.id}`} className="group block">
      {body}
      {children}
    </Link>
  ) : (
    <div>
      {body}
      {children}
    </div>
  );
}

/**
 * Everyone with an account, and guests who came more than once, as one table, most events first:
 * events as a bar on one scale, split by kind of night (with a key when there are two), then their
 * plays, games, longest event streak and the game they've played most.
 */
function People({ people, players, games, nights }: { people: ReturnType<typeof buildStats>["people"]; players: Players; games: Games; nights: Night[] }) {
  const shown = people.filter((p) => players.get(p.id)?.userId || p.events > 1);
  if (!shown.length) return <Empty>Nobody has come to more than one event yet.</Empty>;
  const max = Math.max(...shown.map((p) => p.events));
  const both = nights.length > 1;
  const fill = (n: Night) => (n === "core" ? "bg-night-core" : "bg-night-casual");
  return (
    <div className="space-y-2">
      {both && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate">
          {nights.map((n) => (
            <span key={n} className="inline-flex items-center gap-1.5">
              <span className={clsx("size-2.5 rounded-[3px]", fill(n))} aria-hidden />
              {NIGHT_NAMES[n]}
            </span>
          ))}
        </p>
      )}
      <Panel className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-right text-xs text-slate">
              <th className="py-2.5 pl-4 text-left font-medium">Player</th>
              <th className="px-3 py-2.5 font-medium">Events</th>
              <th className="w-2/5 py-2.5 pr-3 font-medium">
                <span className="sr-only">{both ? "Events by kind of night" : "Events, as a bar"}</span>
              </th>
              <th className="px-3 py-2.5 font-medium">Plays</th>
              <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Games</th>
              <th className="hidden px-3 py-2.5 font-medium md:table-cell" title="The most events in a row they came to">
                Event streak
              </th>
              <th className="hidden py-2.5 pr-4 pl-3 text-left font-medium lg:table-cell">Most played</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y divide-line text-right">
            {shown.map((p) => {
              const who = players.get(p.id)!;
              const top = p.top && p.top.plays > 1 ? games.get(p.top.game) : undefined;
              const parts = nights.filter((n) => p.byNight[n]);
              return (
                <tr key={p.id}>
                  <td className="py-2.5 pl-4 text-left">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Meeple color={who.color} className="size-4 shrink-0" />
                      {who.userId ? (
                        <Link href={`/people/${who.userId}`} className="truncate font-medium hover:underline">
                          {who.name}
                        </Link>
                      ) : (
                        <span className="truncate font-medium">{who.name}</span>
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-semibold">{p.events}</td>
                  <td className="py-2.5 pr-3">
                    <span className="flex h-3 gap-[2px]">
                      {parts.map((n, i) => (
                        <span
                          key={n}
                          title={`${p.byNight[n]} ${inSentence(NIGHT_NAMES[n])}${p.byNight[n] === 1 ? "" : "s"}`}
                          className={clsx("block h-full", fill(n), i === 0 && "rounded-l-[3px]", i === parts.length - 1 && "rounded-r-[3px]")}
                          style={{ width: `${(p.byNight[n] / max) * 100}%` }}
                        />
                      ))}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">{p.plays}</td>
                  <td className="hidden px-3 py-2.5 sm:table-cell">{p.games}</td>
                  <td className="hidden px-3 py-2.5 md:table-cell">{p.run}</td>
                  <td className="hidden max-w-56 truncate py-2.5 pr-4 pl-3 text-left text-slate lg:table-cell">
                    {top ? (
                      <>
                        {top.id ? (
                          <Link href={`/games/${top.id}`} className="text-ink hover:underline">
                            {top.name}
                          </Link>
                        ) : (
                          <span className="text-ink">{top.name}</span>
                        )}{" "}
                        ×{p.top!.plays}
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

/**
 * Who wins, for a group that tracks it: each person's wins against even odds (wins.ts),
 * the games they win most, the longest run of wins and how the table does at co-op games.
 */
function WhoWins({ plays, players, games }: { plays: StatPlay[]; players: Players; games: Games }) {
  const records = [...winRecords(plays).values()].filter((r) => r.contests >= MIN_CONTESTS).sort((a, b) => b.wins - b.fair - (a.wins - a.fair) || b.wins - a.wins);
  const streak = winStreak(plays);
  const together = togetherRecord(plays);
  const gameLink = (key: string) => {
    const g = games.get(key)!;
    return g.id ? (
      <Link href={`/games/${g.id}`} className="text-ink hover:underline">
        {g.name}
      </Link>
    ) : (
      g.name
    );
  };
  const tiles = [
    streak && <Record key="streak" label="Most wins in a row" value={streak.wins} detail={`${players.get(streak.id)?.name}, ${dateRange(streak.from, streak.to)}`} />,
    together.played > 0 && <Record key="together" label="Co-op games won" value={`${together.won} of ${together.played}`} detail="Everyone won or lost together" />,
  ].filter(Boolean);
  return (
    <Section title="Who wins">
      {records.length === 0 && tiles.length === 0 ? (
        <Empty>Say who won on an event&apos;s page, and once someone has {MIN_CONTESTS} games with a winner, who wins most shows up here.</Empty>
      ) : (
        <div className="space-y-4">
          {tiles.length > 0 && <dl className={clsx("grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-3", FILL_ROW)}>{tiles}</dl>}
          {records.length > 0 && <WinTable records={records} plays={plays} players={players} gameLink={gameLink} />}
        </div>
      )}
    </Section>
  );
}

/**
 * Each person's wins against even odds, as one table ranked by it: a bar either side of a shared
 * middle line (even odds), on one scale, so the rows compare at a glance. The count of wins and
 * games sits beside it, and the game each wins most.
 */
function WinTable({ records, plays, players, gameLink }: { records: WinRecord[]; plays: StatPlay[]; players: Players; gameLink: (key: string) => ReactNode }) {
  const diff = (r: WinRecord) => r.wins - r.fair;
  // The scale: the furthest anyone is from even odds, so the bars share it
  const most = Math.max(1, ...records.map((r) => Math.abs(diff(r))));
  const signed = (d: number) => (Math.abs(d) < 0.5 ? "0" : `${d > 0 ? "+" : "−"}${Math.round(Math.abs(d))}`);
  return (
    <Panel className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-xs text-slate">
            <th className="py-2.5 pl-4 text-left font-medium">Player</th>
            <th className="px-3 py-2.5 text-right font-medium">Won</th>
            <th className="w-1/2 px-3 py-2.5 font-medium">
              <span className="sr-only">Wins against even odds</span>
              <span aria-hidden className="grid grid-cols-[1fr_auto_1fr] gap-2">
                <span className="whitespace-nowrap text-left max-sm:invisible">← Fewer</span>
                <span className="whitespace-nowrap text-ink">Even odds</span>
                <span className="whitespace-nowrap text-right max-sm:invisible">More →</span>
              </span>
            </th>
            <th className="w-10 py-2.5 pr-3 text-right font-medium">
              <span className="sr-only">Wins more or fewer</span>
            </th>
            <th className="hidden py-2.5 pr-4 pl-3 text-left font-medium md:table-cell">Wins most at</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {records.map((r) => {
            const who = players.get(r.id)!;
            const [best] = bestGames(plays, r.id);
            const d = diff(r);
            const width = `${(Math.abs(d) / most) * 50}%`;
            return (
              <tr key={r.id}>
                <td className="py-2.5 pl-4">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <Meeple color={who.color} className="size-4 shrink-0" />
                    {who.userId ? (
                      <Link href={`/people/${who.userId}`} className="truncate font-medium hover:underline">
                        {who.name}
                      </Link>
                    ) : (
                      <span className="truncate font-medium">{who.name}</span>
                    )}
                  </span>
                </td>
                <td className="tabular px-3 py-2.5 text-right whitespace-nowrap">
                  {r.wins} <span className="text-slate">of {r.contests}</span>
                </td>
                <td className="px-3 py-2.5">
                  {/* Out from the middle line: right for more wins than even odds would give, left for fewer */}
                  <span className="relative block h-3" title={`${r.wins} wins; even odds would give ${r.fair.toFixed(1)}`}>
                    <span className="absolute -inset-y-1.5 left-1/2 w-px -translate-x-1/2 bg-slate" />
                    <span
                      className={clsx("absolute inset-y-0 rounded-[3px]", d >= 0 ? "left-1/2 bg-accent" : "right-1/2 bg-slate/45")}
                      style={{ width }}
                    />
                  </span>
                </td>
                <td className={clsx("tabular py-2.5 pr-3 text-right font-semibold", d < -0.5 && "text-slate")}>{signed(d)}</td>
                <td className="hidden py-2.5 pr-4 pl-3 text-slate md:table-cell">
                  {best ? (
                    <>
                      {gameLink(best.game)} <span className="tabular">({best.wins} of {best.contests})</span>
                    </>
                  ) : (
                    "–"
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}

function YearTable({ years }: { years: ReturnType<typeof yearRows> }) {
  return (
    <Section title="Year by year">
      <Panel className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-right text-xs text-slate">
              <th className="py-2.5 pl-4 text-left font-medium">Year</th>
              <th className="px-2 py-2.5 font-medium">Events</th>
              <th className="px-2 py-2.5 font-medium">Plays</th>
              <th className="px-2 py-2.5 font-medium">Games</th>
              <th className="py-2.5 pr-4 pl-2 font-medium">New to the group</th>
            </tr>
          </thead>
          <tbody className="tabular divide-y divide-line text-right">
            {years.map((y) => (
              <tr key={y.year}>
                <td className="py-2.5 pl-4 text-left">
                  <TextLink href={`/stats?year=${y.year}`}>{y.year}</TextLink>
                </td>
                <td className="px-2 py-2.5">{y.events}</td>
                <td className="px-2 py-2.5">{y.plays}</td>
                <td className="px-2 py-2.5">{y.games}</td>
                <td className="py-2.5 pr-4 pl-2">{y.newGames}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </Section>
  );
}

/** Group taste in two lines: the most alike pair and the game that splits people most */
async function TasteHeadlines({ night }: { night: Night }) {
  const { members, insights: i } = await getTasteInsights(night);
  const counted = members.filter((m) => (i.evidence[m.id] ?? 0) >= MIN_EVIDENCE);
  if (counted.length < 2) return null;
  const name = (id: string) => members.find((m) => m.id === id)?.name;
  const alike = i.pairs.find((p) => p.verdict === "very alike" || p.verdict === "alike");
  const split = i.splitGames[0];
  if (!alike && !split) return null;
  return (
    <Section title="Group taste" action={<TextLink href="/people/taste">See Group taste</TextLink>}>
      <dl className={clsx("grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-line bg-line", alike && split && "sm:grid-cols-2")}>
        {alike && (
          <div className="bg-card px-4 py-3">
            <dt className="text-sm text-slate">Most alike</dt>
            <dd className="mt-0.5 font-medium">
              {name(alike.a)} &amp; {name(alike.b)}
            </dd>
            <dd className="text-xs text-slate">From {alike.n} games they&apos;ve both rated</dd>
          </div>
        )}
        {split && (
          <div className="bg-card px-4 py-3">
            <dt className="text-sm text-slate">Splits the group most</dt>
            <dd className="mt-0.5 font-medium">
              <TextLink href={`/games/${split.game.id}`}>{split.game.name}</TextLink>
            </dd>
            <dd className="text-xs text-slate">
              {Object.entries(split.scores)
                .sort((a, b) => b[1] - a[1])
                .map(([id, v]) => `${name(id)} ${v > 0.3 ? "▲" : v < -0.3 ? "▼" : "–"}`)
                .join(", ")}
            </dd>
          </div>
        )}
      </dl>
    </Section>
  );
}

function StatsSkeleton() {
  return (
    <>
      <PageHeader title="Stats" />
      <div className="space-y-10">
        <Skeleton className="h-24" />
        <Skeleton className="h-48" />
        <Skeleton className="h-64" />
      </div>
    </>
  );
}
