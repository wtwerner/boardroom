import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import clsx from "clsx";
import { ArrowRight, Armchair, BookOpen, CalendarCheck, CalendarDays, ListChecks, ListOrdered, type LucideIcon, Puzzle, UserPlus } from "lucide-react";
import { CASUAL_NIGHT, DEMO, GUESS_SHOWN, NIGHT_NAMES, PASSWORD_SIGN_IN, SITE_NAME, TIME_ZONE } from "@/config";
import { canPostToDiscord, postsNights } from "@/lib/discord";
import { MonthColumns, Stat } from "@/components/charts";
import type { MeepleColor, Night, RsvpStatus, Tier } from "@/db/enums";
import { DateBadge, NightRow, NightTitle, NightWhen, OnNow, isOn, nightName } from "@/components/night-row";
import { RsvpButtons } from "@/components/rsvp-buttons";
import { type NightDetail, getNightsByDate, getUpcomingNights, loadNight } from "@/lib/events";
import { findingPolls } from "@/lib/poll-store";
import { type Picking, PickingDates, pickingView } from "./picking-dates";
import { Empty, Face, Faces, GameCover, GameNames, Panel, ProgressBar, Section, Skeleton, TextLink, buttonClass, formatDate } from "@/components/ui";
import { dayWord, localDate, nightWhen, soonLabel } from "@/lib/nights";
import { canManageGroup, type CurrentUser, nightsFor, requireUser } from "@/lib/session";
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
  getShelf,
  getWantToPlay,
  type PlayRow,
  type ShelfGame,
  type SetupStatus,
} from "@/lib/queries";
import { getShelfOfShame } from "@/lib/recommend";
import { TIER_LABEL, TIER_TAG } from "@/lib/tier";
import { listNames } from "@/lib/discord-components";
import { setupProgress, setupSteps } from "@/lib/setup";
import { getSiteSetup } from "@/lib/site-setup-store";
import { rankingsHref, tierHref } from "./rankings/tabs";
import { EmailPrompt } from "./email-prompt";
import { inSentence } from "@/lib/text";
import { newOnShelf } from "@/lib/new-on-shelf";
import { ShowMore } from "@/components/show-more";

/** How far ahead an event asks whether you're coming, on Home */
const ASK_DAYS = 14;

type Member = { id: string; name: string; image: string | null; color: MeepleColor | null };

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home />
    </Suspense>
  );
}

/**
 * Home is what's next: what's waiting on you, the next event, and last time. Down the side, what
 * people want to play and the group's favorites; below, the year so far. The full lists live on
 * their own pages.
 */
async function Home() {
  const me = await requireUser();
  // A casual account's Home is their night's
  if (me.access !== "member") return <CasualHome me={me} />;
  const upcoming = getUpcomingNights();
  const shelf = getShelf();
  const [stats, lastNight, mostPlayed, attendance, months, group, shelfNow, shame, wanted, review, setup, members, nights, newMembers, toRank, picking] = await Promise.all([
    getHeadlineStats(),
    // The last event is the last one that's over, not one that's still on
    upcoming.then((ns) => getLastNight(ns.filter(isOn))),
    getMostPlayed(5),
    getAttendance(),
    getPlaysByMonth(),
    Promise.all([getGroupRanking("heavy", 3), getGroupRanking("light", 3)]),
    shelf,
    // New on the shelf has the newest unplayed games already
    shelf.then(async (games) => {
      const fresh = new Set(newOnShelf(games, NEW_ON_HOME).map((g) => g.id));
      return (await getShelfOfShame(3 + fresh.size, games)).filter((g) => !fresh.has(g.id)).slice(0, 3);
    }),
    getWantToPlay(5),
    getReviewQueue(),
    getSetupStatus(me),
    getMembers(),
    upcoming,
    getNewMembers(),
    getNewToRank(me.id, me.playerId),
    pickingDates(me),
  ]);

  if (stats.all.plays === 0) {
    const admin = await canManageGroup();
    const site = admin && !DEMO ? (await getSiteSetup()).progress : null;
    return <FirstRun name={me.name} canInvite={PASSWORD_SIGN_IN && admin} site={site} prompt={<EmailPrompt me={me} />} />;
  }

  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  // A member is asked about the casual night only once they've been to one
  const mine = attendance.find((a) => a.id === me.playerId);
  const asks: Night[] = ["core", ...(CASUAL_NIGHT && (mine?.casualNights ?? 0) > 0 ? (["casual"] as const) : [])];
  const [next, ...later] = [...nights.filter(isOn), ...nights.filter((n) => !isOn(n))];
  const reviewCount = review.reduce((n, r) => n + r.count, 0);

  const todos: Todo[] = [
    ...setupTodos(setup, toRank),
    ...rsvpTodos(later, me.playerId, asks),
    ...pollTodos(picking),
    ...prepTodos(nights, me),
    ...tableTodos(nights, me.playerId),
    ...(reviewCount > 0
      ? [
          {
            key: "review",
            icon: Puzzle,
            title: `${reviewCount} logged ${reviewCount === 1 ? "play needs" : "plays need"} a game match`,
            detail: "Synced from Discord under a name that isn't on the shelf.",
            action: <Link href="/events#review" className={buttonClass("secondary", "py-1.5")}>Fix them</Link>,
          },
        ]
      : []),
    ...newMembers
      .filter((m) => m.id !== me.id)
      .map(
        (m): Todo => ({
          key: `new-${m.id}`,
          icon: UserPlus,
          title: `${m.name} joined`,
          detail: formatDate(localDate(m.joinedAt), { weekday: "long", month: "short", day: "numeric" }),
          action: <Link href={`/people/${m.id}`} className={buttonClass("ghost", "py-1.5")}>See their games</Link>,
        }),
      ),
  ];

  return (
    <div className="space-y-10">
      <h1 className="sr-only">{SITE_NAME}</h1>
      <EmailPrompt me={me} />
      {todos.length > 0 && <ForYou todos={todos} />}
      <div className="grid gap-10 lg:grid-cols-3">
        <div className="min-w-0 space-y-10 lg:col-span-2">
          <NextUp next={next} later={later.slice(0, 2)} picking={picking} members={members} myPlayerId={me.playerId} />
          {lastNight && <LastTime last={lastNight} />}
          <ThisYear stats={stats} months={months} />
        </div>
        <div className="min-w-0 space-y-10">
          <NewOnShelf shelf={shelfNow} nameOf={nameOf} />
          <Section title="People want to play" action={<span className="text-sm text-slate">🔥 must play first</span>}>
            {wanted.length ? (
              <ul className="space-y-2">
                {wanted.map((g) => (
                  <GameRow
                    key={g.id}
                    id={g.id}
                    name={g.name}
                    thumb={g.thumbnail}
                    meta={[g.mustPlay.length > 0 && `🔥 ${g.mustPlay.map((id) => nameOf.get(id)).join(", ")}`, g.wantToPlay.length > 0 && `${g.wantToPlay.length} want to`]
                      .filter(Boolean)
                      .join(" · ")}
                  />
                ))}
              </ul>
            ) : (
              <Empty>Tap &ldquo;Want to play&rdquo; or 🔥 Must play on a game and it shows here.</Empty>
            )}
          </Section>
          <Favorites lists={[["heavy", group[0]], ["light", group[1]]]} />
          <Section title="Most played">
            <ol className="space-y-2">
              {mostPlayed.map((g) => (
                <GameRow key={g.id} id={g.id} name={g.name} thumb={g.thumbnail} tag={<span className="tabular text-sm text-slate">{g.plays}×</span>} />
              ))}
            </ol>
          </Section>
          {shame.length > 0 && (
            <Section title="Shelf of shame" action={<TextLink href="/shelf?shame=1">All of them</TextLink>}>
              <p className="-mt-1 mb-3 text-sm text-slate">Owned and never played, best bets first.</p>
              <ul className="space-y-2">
                {shame.map((g) => (
                  <GameRow
                    key={g.id}
                    id={g.id}
                    name={g.name}
                    thumb={g.thumbnail}
                    tag={<TierTag tier={g.tier} />}
                    meta={g.group.of ? `${Math.round(g.group.shown * 100)}%${GUESS_SHOWN === "faces" ? " 😍" : ""}` : undefined}
                  />
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

/** Something waiting on you, in a line: what it is, and the button that does it */
type Todo = { key: string; icon: LucideIcon; title: ReactNode; detail?: ReactNode; action: ReactNode };

function ForYou({ todos }: { todos: Todo[] }) {
  return (
    <section aria-labelledby="for-you">
      <h2 id="for-you" className="font-wide mb-3 text-lg">
        To do
      </h2>
      <Panel className="divide-y divide-line">
        {todos.map(({ key, icon: Icon, title, detail, action }) => (
          <div key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-felt-soft text-accent" aria-hidden>
              <Icon className="size-4.5" />
            </span>
            <span className="min-w-0 flex-1 basis-48">
              <span className="block font-semibold">{title}</span>
              {detail && <span className="block text-sm text-slate">{detail}</span>}
            </span>
            <span className="max-sm:w-full max-sm:pl-13">{action}</span>
          </div>
        ))}
      </Panel>
    </section>
  );
}

/** Getting set up, one step at a time; once that's done, the games played since you last ranked */
function setupTodos(status: SetupStatus, toRank: Awaited<ReturnType<typeof getNewToRank>>, casual = false): Todo[] {
  const progress = setupProgress(setupSteps(status, { casual }));
  if (!progress.complete) {
    return [
      {
        key: "setup",
        icon: ListChecks,
        title: `Finish setting up: ${progress.next?.title.toLowerCase()}`,
        detail: (
          <span className="mt-1 flex items-center gap-2.5">
            <ProgressBar done={progress.done} total={progress.total} label="Setup progress" className="w-28" />
            <span className="tabular">
              {progress.done} of {progress.total} done
            </span>
          </span>
        ),
        action: <Link href="/welcome" className={buttonClass("primary", "py-1.5")}>Continue</Link>,
      },
    ];
  }
  if (!toRank.length) return [];
  const [latest] = toRank;
  const one = toRank.length === 1;
  const shown = toRank.slice(0, 3).map((g) => g.name);
  return [
    {
      key: "rank",
      icon: ListOrdered,
      title: `New to rank: ${toRank.length > 3 ? `${shown.join(", ")} and ${toRank.length - 3} more` : listNames(shown)}`,
      detail: `You played ${one ? "it" : "the last one"} ${formatDate(latest.lastPlayed, { weekday: "long", month: "short", day: "numeric" })}. A few “this or that?” questions place ${one ? "it" : "them"}.`,
      action: <Link href={tierHref("/rankings/mine", latest.tier)} className={buttonClass("primary", "py-1.5")}>Rank {one ? "it" : "them"}</Link>,
    },
  ];
}

/** My answer for an event, or null before I've given one */
function myAnswer(n: NightDetail, playerId: number | null): RsvpStatus | null {
  if (playerId === null) return null;
  const is = (list: { playerId: number }[]) => list.some((a) => a.playerId === playerId);
  return is(n.going) || is(n.waitlist) ? "going" : is(n.maybe) ? "maybe" : is(n.declined) ? "declined" : null;
}

/** Events in the next couple of weeks, of the kinds I go to, that I haven't answered yet */
function rsvpTodos(nights: NightDetail[], playerId: number | null, kinds: Night[]): Todo[] {
  const until = Date.now() + ASK_DAYS * 86_400_000;
  return nights
    .filter((n) => !n.findingDate && !n.cancelled && kinds.includes(n.night) && new Date(n.startsAt).getTime() < until && myAnswer(n, playerId) === null)
    .map((n) => ({
      key: `rsvp-${n.id}`,
      icon: CalendarCheck,
      title: (
        <Link href={`/events/${n.id}`} className="underline-offset-4 hover:underline">
          Coming to {inSentence(nightName(n))}?
        </Link>
      ),
      detail: (
        <>
          <NightWhen iso={n.startsAt} soon={soonLabel(n.startsAt, TIME_ZONE)} date={nightWhen(n.startsAt, TIME_ZONE).label} keepDate />
          {n.location && ` · ${n.location}`}
        </>
      ),
      action: <RsvpButtons nightId={n.id} status={null} />,
    }));
}

/**
 * An event with tables that I'm going to but haven't sat down at: which tables are short of
 * players, then which have seats, so I can pick one
 */
function tableTodos(nights: NightDetail[], playerId: number | null): Todo[] {
  const until = Date.now() + ASK_DAYS * 86_400_000;
  return nights.flatMap((n) => {
    if (!n.tables.length || n.cancelled || new Date(n.startsAt).getTime() > until || myAnswer(n, playerId) !== "going") return [];
    if (n.tables.some((t) => [...t.seated, ...t.waiting].some((s) => s.playerId === playerId))) return [];
    const name = (t: NightDetail["tables"][number]) => t.game?.name ?? (t.hostName ? `${t.hostName}'s table` : "A table without a game");
    const short = n.tables.filter((t) => t.needed > 0).map((t) => `${name(t)} needs ${t.needed} more`);
    const open = n.tables.filter((t) => t.needed === 0 && (t.seats === null || t.seated.length < t.seats)).map((t) => (t.seats === null ? `${name(t)} has room` : `${name(t)}: ${t.seats - t.seated.length} ${t.seats - t.seated.length === 1 ? "seat" : "seats"} open`));
    return [
      {
        key: `table-${n.id}`,
        icon: Armchair,
        title: (
          <Link href={`/events/${n.id}#tables`} className="underline-offset-4 hover:underline">
            Pick a table for {inSentence(nightName(n))}
          </Link>
        ),
        detail: [...short, ...open].slice(0, 3).join(" · ") || "Every table's full. You can wait for a seat.",
        action: (
          <Link href={`/events/${n.id}#tables`} className={buttonClass(short.length ? "primary" : "secondary", "py-1.5")}>
            See tables
          </Link>
        ),
      },
    ];
  });
}

/** A game locked in for an event I'm going to (without tables), that I haven't said I've read up on */
function prepTodos(nights: NightDetail[], me: CurrentUser): Todo[] {
  const until = Date.now() + ASK_DAYS * 86_400_000;
  return nights.flatMap((n) => {
    const chosen = n.games.find((g) => g.chosen);
    // At tables there's no game locked in for everyone, and nothing to say you've read up on
    if (!chosen || n.tables.length || isOn(n) || new Date(n.startsAt).getTime() > until || myAnswer(n, me.playerId) !== "going" || chosen.readyUserIds.includes(me.id)) return [];
    const when = soonLabel(n.startsAt, TIME_ZONE) ?? nightWhen(n.startsAt, TIME_ZONE).weekday;
    return [
      {
        key: `prep-${n.id}`,
        icon: BookOpen,
        title: `Read up on ${chosen.game.name}`,
        detail: `Locked in for ${when}. The event's page has the rules and how-to-play videos.`,
        action: <Link href={`/events/${n.id}`} className={buttonClass("secondary", "py-1.5")}>See the rules</Link>,
      },
    ];
  });
}

/**
 * The next event, big: when and where, who's coming, where the plan stands and my answer; or,
 * once it's on, what's been played and where to log the next game. The couple after it below,
 * then the nights still picking a date, which are what's next when nothing has a date yet.
 */
function NextUp({
  next,
  later,
  picking,
  members,
  myPlayerId,
  casual = false,
}: {
  next: NightDetail | undefined;
  later: NightDetail[];
  picking: Picking[];
  members: Member[];
  myPlayerId: number | null;
  casual?: boolean;
}) {
  const colors = Object.fromEntries(members.map((m) => [m.id, m.color]));
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));
  const pickingDates = picking.length > 0 && (
    <section aria-labelledby="picking-a-date" className={clsx(next && "mt-6")}>
      <h3 id="picking-a-date" className="mb-2 text-sm text-slate">
        Picking a date
      </h3>
      <PickingDates polls={picking} />
    </section>
  );
  if (!next) {
    return (
      <Section title="Next up" action={<TextLink href="/events">All events</TextLink>}>
        {pickingDates || (
        <Empty>
          Nothing on the calendar yet.{" "}
          {casual
            ? `The next ${inSentence(NIGHT_NAMES.casual)} shows up here${postsNights("casual") ? ", and in Discord," : ""} once it's planned.`
            : "Add the next one on Events."}
        </Empty>
        )}
      </Section>
    );
  }
  const on = isOn(next);
  const byId = new Map(members.map((m) => [m.id, m]));
  const goingMembers = next.going.flatMap((a) => (a.userId && byId.has(a.userId) ? [byId.get(a.userId)!] : []));
  const coming = next.going.length + next.guests;
  const played = [...new Map(next.plays.map((p) => [p.gameId ?? p.name, p])).values()];
  const chosen = next.games.find((g) => g.chosen);
  const when = nightWhen(next.startsAt, TIME_ZONE);
  const myTable = next.tables.find((t) => t.seated.some((s) => s.playerId === myPlayerId));
  const tableGames = [...new Map(next.tables.flatMap((t) => (t.game ? [[t.game.id, t.game] as const] : []))).values()];

  return (
    <Section title={on ? "Happening now" : "Next up"} action={<TextLink href="/events">All events</TextLink>}>
      <article className={clsx("rounded-xl border bg-card p-4 sm:p-5", on ? "border-meeple-red/60 ring-1 ring-meeple-red/30" : "border-line")}>
        <div className="flex items-start gap-4">
          <DateBadge iso={next.startsAt} night={next.night} size="lg" />
          <div className="min-w-0 flex-1 space-y-1">
            <Link href={`/events/${next.id}`} className="block underline-offset-4 hover:underline">
              <NightTitle n={next} className="font-display text-2xl leading-tight" />
            </Link>
            <p className="text-slate">
              {on ? (
                <>
                  <OnNow className="mr-1.5" />
                  since {when.time}
                </>
              ) : (
                <NightWhen iso={next.startsAt} soon={soonLabel(next.startsAt, TIME_ZONE)} date={when.weekday} />
              )}
              {next.location && ` · ${next.location}`}
            </p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-sm">
              {goingMembers.length > 0 && <Faces people={goingMembers} max={6} className="size-6" />}
              <span className="tabular">
                {coming}
                {next.capacity ? ` of ${next.capacity}` : ""} going
                {next.maybe.length > 0 && `, ${next.maybe.length} maybe`}
              </span>
            </p>
          </div>
        </div>

        {on ? (
          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
            {played.length > 0 ? (
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="flex -space-x-2">
                  {played.slice(0, 4).map((p) => (
                    <GameCover key={p.id} src={p.thumbnail} name={p.name} size="sm" className="ring-2 ring-card" />
                  ))}
                </span>
                <span className="min-w-0 truncate text-sm">
                  Played so far: <GameNames games={played.map((p) => ({ id: p.gameId, name: p.name }))} className="font-medium" />
                </span>
              </span>
            ) : (
              <span className="flex-1 text-sm text-slate">Nothing logged yet.</span>
            )}
            <Link href={`/events/${next.id}#log`} className={buttonClass("primary")}>
              Log a game
            </Link>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <span className="min-w-0 text-sm">
              {next.tables.length ? (
                <span className="flex items-center gap-2">
                  {tableGames.length > 0 && (
                    <span className="flex -space-x-2">
                      {tableGames.slice(0, 4).map((g) => (
                        <GameCover key={g.id} src={g.thumbnail} name={g.name} size="sm" className="ring-2 ring-card" />
                      ))}
                    </span>
                  )}
                  <span>
                    {next.tables.length} {next.tables.length === 1 ? "table" : "tables"}
                    {myTable ? (
                      <>
                        , you&apos;re at <span className="font-semibold">{myTable.game?.name ?? (myTable.hostName ? `${myTable.hostName}'s` : "one without a game")}</span>
                      </>
                    ) : (
                      <span className="text-slate">, pick a seat</span>
                    )}
                  </span>
                </span>
              ) : chosen ? (
                <span className="flex items-center gap-2">
                  <GameCover src={chosen.game.thumbnail} name={chosen.game.name} size="sm" />
                  <span>
                    <Link href={`/games/${chosen.game.id}`} className="font-semibold hover:underline">
                      {chosen.game.name}
                    </Link>{" "}
                    is locked in
                  </span>
                </span>
              ) : next.night === "core" ? (
                <span className="text-slate">{next.games.length ? `${next.games.length} proposed, nothing locked in yet` : "No game picked yet"}</span>
              ) : (
                <span className="text-slate">{next.games.length ? `${next.games.length} ${next.games.length === 1 ? "game" : "games"} coming` : "Nothing on the bring list yet"}</span>
              )}
            </span>
            {next.findingDate ? (
              <Link href={`/events/${next.id}`} className={buttonClass("primary", "py-1.5")}>
                Pick dates
              </Link>
            ) : (
              <RsvpButtons nightId={next.id} status={myAnswer(next, myPlayerId)} />
            )}
          </div>
        )}
      </article>
      {later.length > 0 && (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {later.map((n) => (
            <li key={n.id}>
              <NightRow n={n} colors={colors} names={names} />
            </li>
          ))}
        </ul>
      )}
      {pickingDates}
    </Section>
  );
}

/** The last event that's over: when and where, who came and what was played */
async function LastTime({ last, title = "Last time" }: { last: NonNullable<Awaited<ReturnType<typeof getLastNight>>>; title?: string }) {
  const id = (await getNightsByDate([{ night: last.night, date: last.date }])).get(`${last.night}:${last.date}`)?.id;
  // A game played twice that day gets one cover
  const games = [...new Map(last.plays.map((p) => [p.gameId ?? `p${p.id}`, p])).values()];
  const came = uniqueSeats(last.plays);
  const day = dayWord(last.date, localDate(new Date())) ?? formatDate(last.date, { weekday: "long", month: "long", day: "numeric" });
  return (
    <Section title={title} action={id && <TextLink href={`/events/${id}`}>See the event</TextLink>}>
      <p className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate">
        <span>{[day, CASUAL_NIGHT && NIGHT_NAMES[last.night], last.plays[0]?.location].filter(Boolean).join(" · ")}</span>
        {came.length > 0 && (
          <span className="flex items-center gap-1.5" title={came.map((s) => s.name).join(", ")}>
            <span className="flex -space-x-1.5" aria-hidden>
              {came.slice(0, 8).map((s) => (
                <Face key={s.playerId} src={null} name={s.name} color={s.color} className="size-5 ring-2 ring-table" />
              ))}
            </span>
            <span className="sr-only">Came: {came.map((s) => s.name).join(", ")}</span>
            <span aria-hidden>{came.length} came</span>
          </span>
        )}
      </p>
      <ul className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-6">
        {games.slice(0, 6).map((p) => {
          const cover = <GameCover src={p.thumbnail} image={p.image} name={p.name} size="fluid" sizes="(min-width: 1024px) 10vw, (min-width: 640px) 15vw, 30vw" />;
          return (
            <li key={p.gameId ?? `p${p.id}`}>
              {p.gameId ? (
                <Link href={`/games/${p.gameId}`} className="group block">
                  {cover}
                  <span className="mt-1.5 block truncate text-sm font-medium group-hover:underline">{p.name}</span>
                </Link>
              ) : (
                <>
                  {cover}
                  <span className="mt-1.5 block truncate text-sm font-medium">{p.name}</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {games.length > 6 && id && (
        <p className="mt-3 text-sm">
          <TextLink href={`/events/${id}`}>{games.length - 6} more</TextLink>
        </p>
      )}
    </Section>
  );
}

/** The year so far: plays, events and games, and plays by month */
function ThisYear({ stats, months }: { stats: Awaited<ReturnType<typeof getHeadlineStats>>; months: Awaited<ReturnType<typeof getPlaysByMonth>> }) {
  const y = stats.thisYear;
  return (
    <Section title={`${stats.year} so far`} action={<TextLink href="/stats">All stats</TextLink>}>
      <dl className="mb-6 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line">
        <Stat label="Plays" value={y.plays} split={{ core: y.core, casual: y.casual }} />
        <Stat label="Events" value={y.coreNights + y.casualNights} split={{ core: y.coreNights, casual: y.casualNights }} />
        <Stat label="Different games" value={y.games} />
      </dl>
      <MonthColumns data={months} />
    </Section>
  );
}

/** The top of each of the group's ranking lists */
function Favorites({ lists, crowd }: { lists: [Tier, Awaited<ReturnType<typeof getGroupRanking>>][]; crowd?: "casual" }) {
  return (
    <Section title="Group favorites" action={<TextLink href={rankingsHref(lists[0][0], crowd)}>Rankings</TextLink>}>
      {lists.some(([, list]) => list.length) ? (
        <div className="space-y-4">
          {lists.map(([tier, list]) =>
            list.length ? (
              <div key={tier}>
                <h3 className="mb-1.5 text-sm text-slate">{TIER_LABEL[tier]}</h3>
                <ol className="space-y-2">
                  {list.map((g, i) => (
                    <GameRow key={g.gameId} id={g.gameId} name={g.game.name} thumb={g.game.thumbnail} lead={<span className="font-display w-4 text-accent tabular">{i + 1}</span>} />
                  ))}
                </ol>
              </div>
            ) : null,
          )}
        </div>
      ) : (
        <Empty>{crowd ? "Once people who come rank the games they've played, the favorites show up here." : "Nobody has ranked their favorites yet."}</Empty>
      )}
    </Section>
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

/**
 * The nights still picking a date that I see, by the first date each has on offer, with any whose
 * dates have all gone by last. A casual account is asked about each until they've answered, since
 * the casual night's polls don't wait on them by name.
 */
async function pickingDates(me: CurrentUser): Promise<Picking[]> {
  const polls = (await findingPolls()).filter((p) => nightsFor(me).includes(p.night));
  const nights = await Promise.all(polls.map((p) => loadNight(p.nightId)));
  const first = (p: Picking) => (p.dates[0] ? Date.parse(p.dates[0].startsAt) : Infinity);
  return polls
    .flatMap((p, i) => {
      const n = nights[i];
      return n ? [pickingView(p, n, { playerId: me.playerId, userId: me.id }, me.access !== "member")] : [];
    })
    .sort((a, b) => first(a) - first(b));
}

/** The nights picking a date that are waiting on my answer */
function pollTodos(picking: Picking[]): Todo[] {
  return picking
    .filter((p) => p.waitingOnMe)
    .map((p) => ({
      key: `poll-${p.pollId}`,
      icon: CalendarDays,
      title: <>Which dates work for {inSentence(nightName({ title: p.title, night: p.night, date: null }))}?</>,
      detail: [`${p.dates.length} ${p.dates.length === 1 ? "date" : "dates"} on offer`, p.progress && `${p.progress.answered} of ${p.progress.of} answered`].filter(Boolean).join(" · "),
      action: <Link href={`/events/${p.nightId}#poll-${p.pollId}`} className={buttonClass("primary", "py-1.5")}>Answer</Link>,
    }));
}

/**
 * Home for a casual account: their night and nothing of the core group's. What's waiting on them,
 * the next one, what was played last time and how the people who come rank games.
 */
async function CasualHome({ me }: { me: CurrentUser }) {
  const [nights, picking, crowd, setup, toRank, favorites, shelf] = await Promise.all([
    getUpcomingNights().then((all) => all.filter((n) => n.night === "casual")),
    pickingDates(me),
    getMembers("casual"),
    getSetupStatus(me),
    getNewToRank(me.id, me.playerId),
    Promise.all([getGroupRanking("light", 5, "casual"), getGroupRanking("heavy", 3, "casual")]),
    // Everyone's games, as their Shelf has them
    getShelf({ everyone: true }),
  ]);
  const [next, ...later] = [...nights.filter(isOn), ...nights.filter((n) => !isOn(n))];
  const last = await getLastNight(nights.filter(isOn), "casual");
  const todos: Todo[] = [
    ...setupTodos(setup, toRank, true),
    ...rsvpTodos(later, me.playerId, ["casual"]),
    ...tableTodos(nights, me.playerId),
    ...pollTodos(picking),
  ];

  return (
    <div className="space-y-10">
      <h1 className="sr-only">{SITE_NAME}</h1>
      <EmailPrompt me={me} />
      {todos.length > 0 && <ForYou todos={todos} />}
      <div className="grid gap-10 lg:grid-cols-3">
        <div className="min-w-0 space-y-10 lg:col-span-2">
          <NextUp next={next} later={later.slice(0, 2)} picking={picking} members={crowd} myPlayerId={me.playerId} casual />
          {last && last.plays.length > 0 && <LastTime last={last} title={`Last ${inSentence(NIGHT_NAMES.casual)}`} />}
        </div>
        <div className="min-w-0 space-y-10">
          <NewOnShelf shelf={shelf} nameOf={new Map(crowd.map((m) => [m.id, m.name]))} />
          <Favorites lists={[["light", favorites[0]], ["heavy", favorites[1]]]} crowd="casual" />
        </div>
      </div>
    </div>
  );
}

/** A headline number, with how it splits between the two kinds of night when the group has two */
function GameRow({ id, name, thumb, meta, lead, tag }: { id: number; name: string; thumb: string | null; meta?: string; lead?: ReactNode; tag?: ReactNode }) {
  return (
    <li>
      <Link href={`/games/${id}`} className="-m-1 flex items-center gap-3 rounded-lg p-1 hover:bg-felt-soft">
        {lead}
        <GameCover src={thumb} name={name} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          {meta && <span className="block truncate text-sm text-slate">{meta}</span>}
        </span>
        {tag}
      </Link>
    </li>
  );
}

/** The most New on the shelf lists on Home, the first few of them shown; Shelf's sort has the rest */
const NEW_ON_HOME = 12;

/**
 * The games that joined the shelf lately, newest first, with whose they are; nothing when none
 * did. Four show, so the column keeps its place; the rest open in place, and past that Shelf
 * sorted newest first has them all.
 */
function NewOnShelf({ shelf, nameOf }: { shelf: ShelfGame[]; nameOf: Map<string, string> }) {
  const all = newOnShelf(shelf);
  const games = all.slice(0, NEW_ON_HOME);
  if (games.length === 0) return null;
  return (
    <Section title="New on the shelf" action={<TextLink href="/shelf?sort=added">{all.length > games.length ? `All ${all.length}` : "Newest first"}</TextLink>}>
      <ShowMore listClassName="space-y-2">
        {games.map((g) => (
          <GameRow
            key={g.id}
            id={g.id}
            name={g.name}
            thumb={g.thumbnail}
            meta={[
              nameOf.has(g.added.by) ? `${nameOf.get(g.added.by)}'s` : null,
              formatDate(localDate(new Date(g.added.at)), { month: "short", day: "numeric" }),
              g.plays === 0 ? "not played yet" : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            tag={g.plays > 0 ? <span className="tabular text-sm text-slate">{g.plays}×</span> : undefined}
          />
        ))}
      </ShowMore>
    </Section>
  );
}

/** Which list a game is ranked in, by its weight, colored for the night it suits */
function TierTag({ tier }: { tier: Tier }) {
  if (!CASUAL_NIGHT) return null;
  return (
    <span className={clsx("rounded-full px-1.5 py-px text-xs font-medium whitespace-nowrap text-ink", tier === "heavy" ? "bg-night-core/15" : "bg-night-casual/20")}>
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
          <FirstStep href="/settings#setup" title="Get the site ready" aside={`${site.done} of ${site.total}`}>
            Its name and time zone, email, and reminders that go out on time.
          </FirstStep>
        )}
        {canInvite && (
          <FirstStep href="/settings#invite" title="Invite the group">
            Make a link and send it however you talk.
          </FirstStep>
        )}
        {canPostToDiscord() ? (
          <FirstStep href="/events" title="Import plays from Discord">
            Sync from Discord, at the bottom of Events, reads the plays channel and fills in your history.
          </FirstStep>
        ) : (
          <FirstStep href="/events" title="Log a play">
            The last game you played together is a good start.
          </FirstStep>
        )}
        <FirstStep href="/settings" title="Add your BGG collection">
          Your games join the shared shelf.
        </FirstStep>
      </Panel>
    </div>
  );
}

function FirstStep({ href, title, aside, children }: { href: string; title: string; aside?: string; children: ReactNode }) {
  return (
    <Link href={href} className="flex items-center gap-3 p-4 hover:bg-felt-soft">
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-semibold">{title}</span>
          {aside && <span className="tabular text-sm text-slate">{aside}</span>}
        </span>
        <span className="block text-sm text-slate">{children}</span>
      </span>
      <ArrowRight className="size-4 shrink-0 text-slate" aria-hidden />
    </Link>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-10">
      <Skeleton className="h-28" />
      <div className="grid gap-10 lg:grid-cols-3">
        <div className="space-y-10 lg:col-span-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-48" />
        </div>
        <div className="space-y-10">
          <Skeleton className="h-64" />
          <Skeleton className="h-48" />
        </div>
      </div>
    </div>
  );
}
