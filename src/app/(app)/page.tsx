import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import clsx from "clsx";
import { CASUAL_NIGHT, DEMO, NIGHT_NAMES, PASSWORD_SIGN_IN } from "@/config";
import { canPostToDiscord, postsNights } from "@/lib/discord";
import { AttendanceBars, MonthColumns } from "@/components/charts";
import type { MeepleColor, Tier } from "@/db/enums";
import { NightRow, isOn } from "@/components/night-row";
import { type NightDetail, getNightsByDate, getUpcomingNights, loadNight } from "@/lib/events";
import { findingPolls } from "@/lib/poll-store";
import { Avatar, Empty, GameCover, Meeple, PlayerChip, Panel, ProgressBar, Section, Skeleton, TextLink, buttonClass, formatDate } from "@/components/ui";
import { dayWord, localDate } from "@/lib/nights";
import { canManageGroup, type CurrentUser, requireUser } from "@/lib/session";
import {
  getAttendance,
  getGroupRanking,
  getHeadlineStats,
  getLastNight,
  getMembers,
  getMostPlayed,
  getNewMembers,
  getNewToRank,
  getPlaysByMonth,
  getReviewQueue,
  getSetupStatus,
  getWantToPlay,
  type PlayRow,
  type SetupStatus,
} from "@/lib/queries";
import { MIN_EVIDENCE, type TasteInsights, getShelfOfShame, getTasteInsights } from "@/lib/recommend";
import { TIER_LABEL, TIER_TAG } from "@/lib/tier";
import { listNames } from "@/lib/discord-components";
import { setupProgress, setupSteps } from "@/lib/setup";
import { getSiteSetup } from "@/lib/site-setup-store";
import { tierHref } from "./rankings/tabs";
import { EmailPrompt } from "./email-prompt";
import { inSentence } from "@/lib/text";

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const me = await requireUser();
  // A casual account's Home is their night's
  if (me.access !== "member") return <CasualHome me={me} />;
  const upcoming = getUpcomingNights();
  const [stats, lastNight, mostPlayed, attendance, months, group, shame, wanted, review, setup, members, plans, newMembers, taste, toRank, toAnswer] = await Promise.all([
    getHeadlineStats(),
    // The last event is the last one that's over, not one that's still on
    upcoming.then((nights) => getLastNight(nights.filter(isOn))),
    getMostPlayed(8),
    getAttendance(),
    getPlaysByMonth(),
    Promise.all([getGroupRanking("heavy", 5), getGroupRanking("light", 3)]),
    getShelfOfShame(10),
    getWantToPlay(6),
    getReviewQueue(),
    getSetupStatus(me),
    getMembers(),
    upcoming,
    getNewMembers(),
    getTasteInsights(),
    getNewToRank(me.id, me.playerId),
    datesToAnswer(me.id),
  ]);
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  const lastNightId = lastNight && (await getNightsByDate([{ night: lastNight.night, date: lastNight.date }])).get(`${lastNight.night}:${lastNight.date}`)?.id;

  // A night that's on gets its own section, above what's coming up
  const onNow = plans.filter(isOn);
  const comingUp = plans.filter((n) => !isOn(n));

  if (stats.all.plays === 0) {
    const admin = await canManageGroup();
    const site = admin && !DEMO ? (await getSiteSetup()).progress : null;
    return <FirstRun name={me.name} canInvite={PASSWORD_SIGN_IN && admin} site={site} prompt={<EmailPrompt me={me} />} />;
  }

  const reviewCount = review.reduce((n, r) => n + r.count, 0);
  // A game played twice that night gets one cover
  const games = lastNight ? [...new Map(lastNight.plays.map((p) => [p.gameId ?? `p${p.id}`, p])).values()] : [];
  const lastNightTitle = lastNight && (
    <>
      <p className="text-sm text-slate">
        Last event was {dayWord(lastNight.date, localDate(new Date()))?.toLowerCase() ?? formatDate(lastNight.date, { weekday: "long", month: "long", day: "numeric" })}
        {CASUAL_NIGHT && ` · ${NIGHT_NAMES[lastNight.night]}`}
        {lastNightId && (
          <>
            {" · "}
            <span className="font-medium text-accent underline-offset-4 group-hover:underline">See the event</span>
          </>
        )}
      </p>
      <h1 className="mt-1 font-display text-3xl leading-tight underline-offset-4 group-hover:underline sm:text-4xl">
        {games.length === 1 ? games[0].name : `${games.length} games`}
        {lastNight.plays[0]?.location && <span className="text-slate"> at {lastNight.plays[0].location}</span>}
      </h1>
    </>
  );

  return (
    <div className="space-y-10">
      <SetupNudge name={me.name} status={setup} toRank={toRank} />
      <EmailPrompt me={me} />
      <NewMembers members={newMembers.filter((m) => m.id !== me.id)} />
      {onNow.length > 0 && <HappeningNow nights={onNow} members={members} />}
      {toAnswer.length > 0 && <DatesToAnswer events={toAnswer} />}
      {comingUp.length > 0 && <UpNext nights={comingUp.slice(0, 3)} members={members} />}

      {lastNight && (
        <section>
          {lastNightId ? (
            <Link href={`/events/${lastNightId}`} className="group block">
              {lastNightTitle}
            </Link>
          ) : (
            lastNightTitle
          )}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {uniqueSeats(lastNight.plays).map((s) => (
              <PlayerChip key={s.playerId} name={s.name} color={s.color} size="md" />
            ))}
          </div>
          <ul className="mt-5 grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-6">
            {games.slice(0, 6).map((p) => (
              <li key={p.gameId ?? `p${p.id}`}>
                {p.gameId ? (
                  <Link href={`/games/${p.gameId}`} className="group block">
                    <GameCover src={p.thumbnail} image={p.image} name={p.name} size="fluid" sizes="(min-width: 640px) 15vw, 30vw" />
                    <span className="mt-1.5 block truncate text-xs font-medium group-hover:underline">{p.name}</span>
                  </Link>
                ) : (
                  <>
                    <GameCover src={p.thumbnail} image={p.image} name={p.name} size="fluid" sizes="(min-width: 640px) 15vw, 30vw" />
                    <span className="mt-1.5 block truncate text-xs font-medium">{p.name}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
          {games.length > 6 && lastNightId && (
            <p className="mt-3 text-sm">
              <TextLink href={`/events/${lastNightId}`}>{games.length - 6} more</TextLink>
            </p>
          )}
        </section>
      )}

      {reviewCount > 0 && (
        <Link href="/events#review" className="flex items-center justify-between rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 px-4 py-3 text-sm">
          <span>
            <strong>{reviewCount}</strong> logged {reviewCount === 1 ? "play needs" : "plays need"} a game match
          </span>
          <span className="font-semibold">Fix them</span>
        </Link>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
        <Stat label={`Plays in ${stats.year}`} value={stats.thisYear.plays} split={stats.thisYear} />
        <Stat
          label={`Events in ${stats.year}`}
          value={stats.thisYear.coreNights + stats.thisYear.casualNights}
          split={{ core: stats.thisYear.coreNights, casual: stats.thisYear.casualNights }}
        />
        <Stat label="Different games, all time" value={stats.all.games} />
        <Stat label="Plays logged, all time" value={stats.all.plays} split={stats.all} />
      </dl>

      <div className="grid gap-10 lg:grid-cols-2">
        <Section title="Plays per month">
          <MonthColumns data={months} />
        </Section>
        <Section title="Who shows up" action={<span className="text-xs text-slate">events attended</span>}>
          <AttendanceBars
            rows={attendance
              .filter((a) => a.userId || a.nights > 1)
              .slice(0, 8)
              .map((a) => ({ id: a.id, name: a.name, color: a.color, core: a.coreNights, casual: a.casualNights }))}
          />
        </Section>
      </div>

      <Section title="Most played" action={<TextLink href="/events#past">Past events</TextLink>}>
        <ul className="grid grid-cols-4 gap-x-3 gap-y-4 sm:grid-cols-8">
          {mostPlayed.map((g) => (
            <li key={g.id}>
              <Link href={`/games/${g.id}`} className="group block" title={CASUAL_NIGHT ? `${NIGHT_NAMES.core} ${g.core} · ${NIGHT_NAMES.casual} ${g.casual}` : undefined}>
                <GameCover src={g.thumbnail} image={g.image} name={g.name} size="fluid" sizes="(min-width: 640px) 10vw, 22vw" />
                <span className="mt-1.5 block truncate text-xs font-medium group-hover:underline">{g.name}</span>
                <span className="tabular text-xs text-slate">{g.plays}×</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <div className="grid gap-10 lg:grid-cols-3">
        <Section title="Group favorites" action={<TextLink href="/rankings">Rank yours</TextLink>}>
          {group.some((list) => list.length) ? (
            <div className="space-y-5">
              {group.map((list, t) =>
                list.length ? (
                  <div key={t}>
                    <h3 className="mb-1.5 text-xs font-medium text-slate">{TIER_LABEL[t === 0 ? "heavy" : "light"]}</h3>
                    <ol className="space-y-2">
                      {list.map((g, i) => (
                        <GameRow
                          key={g.gameId}
                          id={g.gameId}
                          name={g.game.name}
                          thumb={g.game.thumbnail}
                          lead={<span className="font-display w-5 text-accent tabular">{i + 1}</span>}
                          meta={`beats ${g.points}%`}
                        />
                      ))}
                    </ol>
                  </div>
                ) : null,
              )}
            </div>
          ) : (
            <Empty>Nobody has ranked their favorites yet.</Empty>
          )}
        </Section>
        <Section title="People want to play" action={<span className="text-xs text-slate">🔥 must play first</span>}>
          {wanted.length ? (
            <ul className="space-y-2">
              {wanted.map((g) => (
                <GameRow
                  key={g.id}
                  id={g.id}
                  name={g.name}
                  thumb={g.thumbnail}
                  meta={[
                    g.mustPlay.length > 0 && `🔥 ${g.mustPlay.map((id) => nameOf.get(id)).join(", ")}`,
                    g.wantToPlay.length > 0 && `${g.wantToPlay.length} want to play`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                />
              ))}
            </ul>
          ) : (
            <Empty>Mark &ldquo;Want to play&rdquo; or 🔥 Must play on a game to see it here.</Empty>
          )}
        </Section>
        <Section title="Shelf of shame" action={<TextLink href="/shelf?shame=1">All of them</TextLink>}>
          <p className="-mt-1 mb-3 text-xs text-slate">Owned, never played, and how likely the group is to enjoy each.</p>
          {shame.length ? (
            <ul className="space-y-2">
              {shame.map((g) => (
                <GameRow
                  key={g.id}
                  id={g.id}
                  name={g.name}
                  thumb={g.thumbnail}
                  tag={<NightTag tier={g.tier} />}
                  meta={g.group.of ? `${Math.round(g.group.chance * 100)}%` : g.minPlaytime ? `${g.minPlaytime}+ min` : undefined}
                />
              ))}
            </ul>
          ) : (
            <Empty>Nothing on the shelf is waiting: the games the group would likely enjoy have all been played.</Empty>
          )}
        </Section>
      </div>

      <GroupTaste insights={taste.insights} members={members} />
    </div>
  );
}

/** The headline of Group taste: who's alike, everyone's sweet spot, and the games that split you. The full page is on People. */
function GroupTaste({ insights: i, members }: { insights: TasteInsights; members: Awaited<ReturnType<typeof getMembers>> }) {
  const m = (id: string) => members.find((x) => x.id === id);
  const counted = members.filter((x) => (i.evidence[x.id] ?? 0) >= MIN_EVIDENCE);
  const sub = "mb-2 text-sm font-semibold";
  if (counted.length < 2) {
    return (
      <Section title="Group taste">
        <Empty>
          Group taste needs at least two people with {MIN_EVIDENCE}+ games rated or ranked. <TextLink href="/rankings/rate">Rate games</TextLink>
        </Empty>
      </Section>
    );
  }
  const sure = i.pairs.filter((p) => p.verdict !== "too soon to say");
  const spots = counted.flatMap((x) => {
    const w = i.people[x.id]?.weight.sweetSpot;
    return w ? [{ x, w }] : [];
  });
  return (
    <Section title="Group taste" action={<TextLink href="/people/taste">See all</TextLink>}>
      <div className="grid gap-8 lg:grid-cols-3">
        <div>
          <h3 className={sub}>How alike you are</h3>
          {sure.length ? (
            <Panel className="divide-y divide-line">
              {[sure[0], ...(sure.length > 1 ? [sure.at(-1)!] : [])].map((p) => (
                <div key={`${p.a}${p.b}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <Meeple color={m(p.a)?.color ?? null} />
                  <Meeple color={m(p.b)?.color ?? null} className="-ml-2 size-4" />
                  <span className="flex-1">
                    {m(p.a)?.name} &amp; {m(p.b)?.name}
                  </span>
                  <span className="text-slate" title={`Over ${p.n} games both rated`}>
                    {p.verdict}
                  </span>
                </div>
              ))}
            </Panel>
          ) : (
            <Empty>Too soon to say: it takes more games rated in common.</Empty>
          )}
        </div>
        <div>
          <h3 className={sub}>Best weight</h3>
          {spots.length ? (
            <ul className="space-y-1.5 text-sm">
              {spots.map(({ x, w }) => (
                <li key={x.id} className="flex items-center gap-2">
                  <Meeple color={x.color} />
                  <span className="flex-1">{x.name}</span>
                  <span className="tabular text-slate">around {w.toFixed(1)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No clear favorite weight yet.</Empty>
          )}
        </div>
        <div>
          <h3 className={sub}>Splits you</h3>
          {i.splitGames.length ? (
            <ul className="space-y-1.5 text-sm">
              {i.splitGames.slice(0, 3).map(({ game, scores }) => (
                <li key={game.id}>
                  <Link href={`/games/${game.id}`} className="font-medium hover:underline">
                    {game.name}
                  </Link>
                  <span className="block text-xs text-slate">
                    {Object.entries(scores)
                      .sort((a, b) => b[1] - a[1])
                      .map(([id, v]) => `${m(id)?.name} ${v > 0.3 ? "▲" : v < -0.3 ? "▼" : "–"}`)
                      .join(", ")}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing splits the group yet.</Empty>
          )}
        </div>
      </div>
    </Section>
  );
}

/** Recent sign-ups, so the group notices someone new and can look at their shelf. */
function NewMembers({ members }: { members: Awaited<ReturnType<typeof getNewMembers>> }) {
  if (!members.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {members.map((m) => (
        <li key={m.id}>
          <Link href={`/people/${m.id}`} className="flex items-center gap-2.5 rounded-xl border border-meeple-yellow/60 bg-meeple-yellow/10 py-2 pr-4 pl-2 text-sm hover:border-ink/40">
            <Avatar src={m.image} name={m.name} color={m.color} />
            <span>
              <strong>{m.name}</strong> joined {formatDate(localDate(m.joinedAt), { weekday: "long", month: "short", day: "numeric" })}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function uniqueSeats(plays: PlayRow[]) {
  const seen = new Map<number, PlayRow["players"][number]>();
  for (const p of plays)
    for (const s of p.players) {
      if (!seen.has(s.playerId)) seen.set(s.playerId, s);
    }
  return [...seen.values()];
}

/** Nights that are on, with what's been played so far and, for just the one, where to log the next game */
function HappeningNow({ nights, members }: { nights: NightDetail[]; members: { id: string; name: string; color: MeepleColor | null }[] }) {
  const colors = Object.fromEntries(members.map((m) => [m.id, m.color]));
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  return (
    <Section title="Happening now" action={nights.length === 1 && <TextLink href={`/events/${nights[0].id}#log`}>Log a game</TextLink>}>
      <ul className="grid gap-3 lg:grid-cols-2">
        {nights.map((n) => (
          <li key={n.id}>
            <NightRow n={n} colors={colors} names={names} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Events picking a date that are waiting on me: I haven't answered, or a date was added since I did */
async function datesToAnswer(userId: string) {
  const polls = (await findingPolls()).filter((p) => p.waiting.some((m) => m.userId === userId));
  const nights = await Promise.all(polls.map((p) => loadNight(p.nightId)));
  return polls.flatMap((p, i) => {
    const n = nights[i];
    if (!n) return [];
    const offered = p.dates.filter((d) => !d.past && !d.fellThrough).length;
    return [{ id: n.id, title: n.title, offered, answered: p.members.length - p.waiting.length, of: p.members.length }];
  });
}

/**
 * For a casual account: the casual night's events still picking a date, whether or not they've
 * answered, since polls only wait on members (poll-store.ts)
 */
async function casualDatesToAnswer(playerId: number | null) {
  const polls = (await findingPolls()).filter((p) => p.night === "casual");
  const nights = await Promise.all(polls.map((p) => loadNight(p.nightId)));
  return polls.flatMap((p, i) => {
    const n = nights[i];
    if (!n) return [];
    const offered = p.dates.filter((d) => !d.past && !d.fellThrough).length;
    return [{ id: n.id, title: n.title, offered, answered: p.answered.length, mine: p.answered.some((a) => a.playerId === playerId) }];
  });
}

function CasualDatesToAnswer({ events }: { events: Awaited<ReturnType<typeof casualDatesToAnswer>> }) {
  return (
    <Section title="Picking a date">
      <ul className="grid gap-3 lg:grid-cols-2">
        {events.map((e) => (
          <li key={e.id}>
            <Link href={`/events/${e.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-card px-4 py-3 hover:border-ink/60">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{e.title}</span>
                <span className="block text-sm text-slate">
                  Date TBD · {e.offered} {e.offered === 1 ? "date" : "dates"} on offer · {e.answered} answered{e.mine && ", you included"}
                </span>
              </span>
              <span className={buttonClass(e.mine ? "secondary" : "primary", "px-2.5 py-1.5 text-xs")}>{e.mine ? "Change" : "Answer"}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Events picking a date, each a tap from saying which dates work */
function DatesToAnswer({ events }: { events: Awaited<ReturnType<typeof datesToAnswer>> }) {
  return (
    <Section title="Which dates work for you?">
      <ul className="grid gap-3 lg:grid-cols-2">
        {events.map((e) => (
          <li key={e.id}>
            <Link href={`/events/${e.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-card px-4 py-3 hover:border-ink/60">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{e.title}</span>
                <span className="block text-sm text-slate">
                  Date TBD · {e.offered} {e.offered === 1 ? "date" : "dates"} on offer · {e.answered} of {e.of} answered
                </span>
              </span>
              <span className={buttonClass("primary", "px-2.5 py-1.5 text-xs")}>Answer</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function UpNext({ nights, members, plan = true }: { nights: NightDetail[]; members: { id: string; name: string; color: MeepleColor | null }[]; plan?: boolean }) {
  const colors = Object.fromEntries(members.map((m) => [m.id, m.color]));
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  return (
    <Section title="Coming up" action={plan && <TextLink href="/events">All events</TextLink>}>
      <ul className="grid gap-3 lg:grid-cols-2">
        {nights.map((n) => (
          <li key={n.id}>
            <NightRow n={n} colors={colors} names={names} />
          </li>
        ))}
      </ul>
    </Section>
  );
}

/**
 * One line, never the whole checklist: how far through getting set up someone is, with the
 * setup page a tap away. Once they're set up, the games they've played since they last ranked,
 * by name, so a new one is hard to miss.
 */
function SetupNudge({ name, status, toRank, casual = false }: { name: string; status: SetupStatus; toRank: Awaited<ReturnType<typeof getNewToRank>>; casual?: boolean }) {
  const progress = setupProgress(setupSteps(status, { casual }));
  if (!progress.complete) {
    return (
      <Link
        href="/welcome"
        className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-ink/70 bg-card px-4 py-3 shadow-token hover:border-ink"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Finish setting up, {name}</span>
          <span className="block text-sm text-slate">Next: {progress.next?.title.toLowerCase()}</span>
        </span>
        <span className="flex w-full items-center gap-2.5 sm:w-44">
          <ProgressBar done={progress.done} total={progress.total} label="Setup progress" />
          <span className="tabular shrink-0 text-xs text-slate">
            {progress.done} of {progress.total}
          </span>
        </span>
        <span className="text-sm font-semibold">Continue</span>
      </Link>
    );
  }
  if (!toRank.length) return null;

  const [latest] = toRank;
  const one = toRank.length === 1;
  const shown = toRank.slice(0, 3).map((g) => g.name);
  const names = toRank.length > 3 ? `${shown.join(", ")} and ${toRank.length - 3} more` : listNames(shown);
  const unrated = toRank.some((g) => !g.sentiment);
  return (
    <section aria-labelledby="to-rank" className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-meeple-yellow/70 bg-meeple-yellow/10 p-4">
      <div className="hidden -space-x-3 sm:flex" aria-hidden>
        {toRank.slice(0, 3).map((g) => (
          <GameCover key={g.id} src={g.thumbnail} name={g.name} size="sm" className="ring-2 ring-card" />
        ))}
      </div>
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        <h2 id="to-rank" className="text-sm font-semibold">
          New to rank: {names}
        </h2>
        <p className="text-sm text-slate">
          You played {one ? "it" : "the last one"} on {formatDate(latest.lastPlayed, { weekday: "long", month: "short", day: "numeric" })}. A few
          &ldquo;this or that?&rdquo; questions put {one ? "it" : "them"} in your ranking.
          {unrated && (
            <>
              {" "}
              <TextLink href="/rankings/rate">Rate {one ? "it" : "them"} too</TextLink>
            </>
          )}
        </p>
      </div>
      <Link href={tierHref("/rankings", latest.tier)} className={buttonClass("primary", "w-full sm:w-auto")}>
        Rank {one ? "it" : "them"}
      </Link>
    </section>
  );
}

/**
 * Home for a casual account: their night and nothing of the core group's. What's coming up and on
 * now, what was played last time, how the people who come rank games, and their own setup.
 */
async function CasualHome({ me }: { me: CurrentUser }) {
  const [nights, picking, crowd, setup, toRank, favorites] = await Promise.all([
    getUpcomingNights().then((all) => all.filter((n) => n.night === "casual")),
    casualDatesToAnswer(me.playerId),
    getMembers("casual"),
    getSetupStatus(me),
    getNewToRank(me.id, me.playerId),
    Promise.all([getGroupRanking("light", 5, "casual"), getGroupRanking("heavy", 3, "casual")]),
  ]);
  const onNow = nights.filter(isOn);
  const comingUp = nights.filter((n) => !isOn(n));
  const last = await getLastNight(onNow, "casual");
  const lastId = last && (await getNightsByDate([{ night: "casual", date: last.date }])).get(`casual:${last.date}`)?.id;
  const games = last ? [...new Map(last.plays.map((p) => [p.gameId ?? `p${p.id}`, p])).values()] : [];
  const casual = inSentence(NIGHT_NAMES.casual);

  return (
    <div className="space-y-10">
      <SetupNudge name={me.name} status={setup} toRank={toRank} casual />
      <EmailPrompt me={me} />
      {onNow.length > 0 && <HappeningNow nights={onNow} members={crowd} />}
      {picking.length > 0 && <CasualDatesToAnswer events={picking} />}
      {comingUp.length > 0 ? (
        <UpNext nights={comingUp.slice(0, 3)} members={crowd} plan={false} />
      ) : (
        picking.length === 0 && (
          <Section title="Coming up">
            <Empty>Nothing&apos;s on the calendar yet. The next {casual} shows up here{postsNights("casual") ? ", and in Discord," : ""} once it&apos;s planned.</Empty>
          </Section>
        )
      )}

      {last && games.length > 0 && (
        <Section title={`Last ${casual}`} action={lastId && <TextLink href={`/events/${lastId}`}>See the event</TextLink>}>
          <p className="-mt-1 mb-3 text-sm text-slate">{formatDate(last.date, { weekday: "long", month: "long", day: "numeric" })}</p>
          <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-6">
            {games.slice(0, 6).map((p) => (
              <li key={p.gameId ?? `p${p.id}`}>
                {p.gameId ? (
                  <Link href={`/games/${p.gameId}`} className="group block">
                    <GameCover src={p.thumbnail} image={p.image} name={p.name} size="fluid" sizes="(min-width: 640px) 15vw, 30vw" />
                    <span className="mt-1.5 block truncate text-xs font-medium group-hover:underline">{p.name}</span>
                  </Link>
                ) : (
                  <>
                    <GameCover src={p.thumbnail} image={p.image} name={p.name} size="fluid" sizes="(min-width: 640px) 15vw, 30vw" />
                    <span className="mt-1.5 block truncate text-xs font-medium">{p.name}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Favorites" action={<TextLink href={tierHref("/rankings", "light")}>Rank yours</TextLink>}>
        {favorites.some((list) => list.length) ? (
          <div className="grid gap-6 sm:grid-cols-2">
            {favorites.map((list, t) =>
              list.length ? (
                <div key={t}>
                  <h3 className="mb-1.5 text-xs font-medium text-slate">{TIER_LABEL[t === 0 ? "light" : "heavy"]}</h3>
                  <ol className="space-y-2">
                    {list.map((g, i) => (
                      <GameRow
                        key={g.gameId}
                        id={g.gameId}
                        name={g.game.name}
                        thumb={g.game.thumbnail}
                        lead={<span className="font-display w-5 text-accent tabular">{i + 1}</span>}
                        meta={`beats ${g.points}%`}
                      />
                    ))}
                  </ol>
                </div>
              ) : null,
            )}
          </div>
        ) : (
          <Empty>Once people who come rank the games they&apos;ve played, the favorites show up here.</Empty>
        )}
      </Section>
    </div>
  );
}

/** A headline number, with how it splits between the two nights when the group has two */
function Stat({ label, value, split }: { label: string; value: number; split?: { core: number; casual: number } }) {
  return (
    <div className="bg-card px-4 py-4">
      <dt className="text-xs text-slate">{label}</dt>
      <dd className="font-display tabular mt-1 text-3xl">{value}</dd>
      {split && CASUAL_NIGHT && (
        <dd className="tabular mt-1 flex flex-wrap gap-x-2.5 text-xs text-slate">
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-[2px] bg-night-core" aria-hidden />
            {NIGHT_NAMES.core} {split.core}
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-[2px] bg-night-casual" aria-hidden />
            {NIGHT_NAMES.casual} {split.casual}
          </span>
        </dd>
      )}
    </div>
  );
}

function GameRow({ id, name, thumb, meta, lead, tag }: { id: number; name: string; thumb: string | null; meta?: string; lead?: React.ReactNode; tag?: React.ReactNode }) {
  return (
    <li>
      <Link href={`/games/${id}`} className="flex items-center gap-3 rounded-lg p-1 -m-1 hover:bg-felt-soft">
        {lead}
        <GameCover src={thumb} name={name} size="sm" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
        {tag}
        {meta && <span className="tabular text-xs text-slate">{meta}</span>}
      </Link>
    </li>
  );
}

/** Which list a game is ranked in, by its weight, colored for the night it suits */
function NightTag({ tier }: { tier: Tier }) {
  if (!CASUAL_NIGHT) return null;
  return (
    <span className={clsx("rounded-full px-1.5 py-px text-[0.65rem] font-medium whitespace-nowrap text-ink", tier === "heavy" ? "bg-night-core/15" : "bg-night-casual/20")}>
      {TIER_TAG[tier]}
    </span>
  );
}

function FirstRun({ name, canInvite, site, prompt }: { name: string; canInvite: boolean; site: { done: number; total: number; ready: boolean } | null; prompt: ReactNode }) {
  return (
    <div className="max-w-xl">
      <div className="mb-6 empty:hidden">{prompt}</div>
      <h1 className="font-display text-4xl">Welcome, {name}</h1>
      <p className="mt-3 text-slate">Nothing&apos;s been logged yet. {canInvite || site?.ready === false ? "A few" : "Two"} things get the table set:</p>
      <Panel className="mt-6 divide-y divide-line">
        {site && !site.ready && (
          <Link href="/settings#setup" className="block p-4 hover:bg-felt-soft">
            <span className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">Get the site ready</span>
              <span className="tabular text-sm text-slate">
                {site.done} of {site.total}
              </span>
            </span>
            <span className="block text-sm text-slate">Its name and time zone, email, and reminders that go out on time.</span>
          </Link>
        )}
        {canInvite && (
          <Link href="/settings#invite" className="block p-4 hover:bg-felt-soft">
            <span className="font-semibold">Invite the group</span>
            <span className="block text-sm text-slate">Make a link and send it however you talk.</span>
          </Link>
        )}
        {canPostToDiscord() ? (
          <Link href="/events" className="block p-4 hover:bg-felt-soft">
            <span className="font-semibold">Import plays from Discord</span>
            <span className="block text-sm text-slate">Reads the plays channel and fills in your history.</span>
          </Link>
        ) : (
          <Link href="/events" className="block p-4 hover:bg-felt-soft">
            <span className="font-semibold">Log a play</span>
            <span className="block text-sm text-slate">The last game you played together is a good start.</span>
          </Link>
        )}
        <Link href="/settings" className="block p-4 hover:bg-felt-soft">
          <span className="font-semibold">Add your BGG collection</span>
          <span className="block text-sm text-slate">Your games join the shared shelf.</span>
        </Link>
      </Panel>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-8">
      <Skeleton className="h-36" />
      <Skeleton className="h-24" />
      <div className="grid gap-8 lg:grid-cols-2">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
      </div>
    </div>
  );
}
