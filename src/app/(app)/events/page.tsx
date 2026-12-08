import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { CalendarSync } from "lucide-react";
import { openCalendarSync } from "@/app/actions";
import { CASUAL_NIGHT, GROUP_NIGHTS, NIGHT_NAMES, NIGHT_TITLES, TIME_ZONE } from "@/config";
import type { Night } from "@/db/enums";
import { Empty, PageHeader, Panel, Section, Skeleton, buttonClass, formatDate, PLAY_DATE } from "@/components/ui";
import { NightRow, PastRow, isOn } from "@/components/night-row";
import { NightSwitch, nightParam } from "@/components/night-switch";
import { LiveRefresh } from "@/components/live-refresh";
import { nightsFor, requireUser, seesNight } from "@/lib/session";
import { getAllGamesForPicker, getMembers, getReviewQueue, getWhichQueue } from "@/lib/queries";
import { canPostToDiscord, commandName, postsNights } from "@/lib/discord";
import { type NightDetail, getCalendarNights, getPastNights, getUpcomingNights, loadNight } from "@/lib/events";
import { calendarMarks } from "@/lib/calendar-marks";
import { EventCalendar } from "@/components/event-calendar";
import { hasBggToken } from "@/lib/bgg";
import { inSentence } from "@/lib/text";
import { lastSyncedAt } from "@/lib/sync";
import { NightForm } from "./night-form";
import { findingPolls } from "@/lib/poll-store";
import { CalledOffPoll, PollCard, PollForm } from "./polls";
import { calendarSetup, pollView, usualTimes } from "./poll-view";
import { LogPlay } from "./log-play";
import { ReviewRow } from "./review-row";
import { WhichRow } from "./which-row";
import { SyncDiscordButton } from "./sync-button";

export const metadata: Metadata = { title: "Events" };

/** Past events shown at first, and how many more each "Show more" adds */
const PAST_STEP = 30;

/**
 * Every night of the kinds someone sees: what's on now, the dates being picked, what's coming
 * up, and then every night that's happened, by month. A night's own page has the rest.
 */
export default function EventsPage(props: PageProps<"/events">) {
  return (
    <>
      <PageHeader title="Events">
        <Suspense fallback={<span className={buttonClass("primary", "invisible")}>Log a play</span>}>
          <LogPlay />
        </Suspense>
        <form action={openCalendarSync}>
          <input type="hidden" name="from" value="events" />
          <button className={buttonClass("secondary")} title="Put the events you're going to in your calendar">
            <CalendarSync className="size-4 shrink-0" /> Sync my events
          </button>
        </form>
      </PageHeader>
      <div className="space-y-12">
        <Suspense fallback={null}>
          <Housekeeping />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Agenda />
        </Suspense>
        <Suspense fallback={<Skeleton className="h-96" />}>
          <History searchParams={props.searchParams} />
        </Suspense>
      </div>
    </>
  );
}

/** Logging what was played, for a night without its page open (or one long gone) */
/** Members' fixes for plays synced from Discord: a game name to match, a name that's two people */
async function Housekeeping() {
  const me = await requireUser();
  if (me.access !== "member") return null;
  const [review, which, games] = await Promise.all([getReviewQueue(), getWhichQueue(), getAllGamesForPicker()]);
  if (!review.length && !which.length) return null;
  return (
    <div className="space-y-8">
      {review.length > 0 && (
        <Section id="review" title="Needs a game match" className="scroll-mt-6" action={<span className="text-sm text-slate">fixing one fixes every play with that name</span>}>
          <Panel className="divide-y divide-line">
            {review.map((r) => (
              <ReviewRow key={r.gameName} gameName={r.gameName} count={r.count} games={games} canSearchBgg={hasBggToken()} />
            ))}
          </Panel>
        </Section>
      )}
      {which.length > 0 && (
        <Section id="which" title="Who was it?" className="scroll-mt-6" action={<span className="text-sm text-slate">more than one player has these names</span>}>
          <Panel className="divide-y divide-line">
            {which.map((w) => (
              <WhichRow
                key={w.key}
                night={w.night}
                playedOn={w.playedOn}
                name={w.name}
                when={[formatDate(w.playedOn, PLAY_DATE), CASUAL_NIGHT && NIGHT_NAMES[w.night], w.location].filter(Boolean).join(" · ")}
                seatedId={w.seatedId}
                choices={w.choices}
              />
            ))}
          </Panel>
        </Section>
      )}
    </div>
  );
}

/**
 * The nights still to come, each planned on its own page: one that's on goes first, then the
 * ones finding a date, then the rest by date. Making events, and reopening one called off, are
 * the members'.
 */
async function Agenda() {
  const me = await requireUser();
  const member = me.access === "member";
  const mine = <T extends { night: Night }>(rows: T[]) => rows.filter((r) => seesNight(me, r.night));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE });
  // The calendar goes back a couple of months, from the 1st
  const [ty, tm] = today.split("-").map(Number);
  const calendarFrom = new Date(Date.UTC(ty, tm - 3, 1));
  const [nights, members, polls, calledOff, calendar, times, calendarNights] = await Promise.all([
    getUpcomingNights().then(mine),
    getMembers(member ? "core" : "casual"),
    findingPolls().then(mine),
    member ? findingPolls({ cancelled: true }) : [],
    calendarSetup(),
    usualTimes(),
    getCalendarNights(calendarFrom, nightsFor(me)),
  ]);
  const setup = { nights: nightsFor(me), names: NIGHT_NAMES, titles: NIGHT_TITLES, discord: nightsFor(me).some(postsNights) };
  const colors = Object.fromEntries(members.map((m) => [m.id, m.color]));
  const names = Object.fromEntries(members.map((m) => [m.id, m.name]));

  // Nights still finding their date, each with the dates on offer
  const finding = await Promise.all(polls.map(async (p) => ({ poll: p, night: await loadNight(p.nightId) })));
  const inSight = finding.flatMap(({ poll, night }) => (night ? [{ poll, night }] : []));
  const pollViews = await Promise.all(inSight.map(({ poll, night }) => pollView(poll, night)));
  const offNights = await Promise.all(calledOff.map((p) => loadNight(p.nightId)));

  const day = (iso: string) => ({
    date: new Date(iso).toLocaleDateString("en-CA", { timeZone: TIME_ZONE }),
    time: new Date(iso).toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
  });
  const marks = calendarMarks({
    today,
    nights: calendarNights,
    polls: inSight.map(({ poll, night }) => ({ nightId: poll.nightId, night: poll.night, title: night.title, dates: poll.dates.filter((d) => !d.fellThrough).map((d) => day(d.startsAt)) })),
  });
  // A key for the colors, when there's more than one kind of night to tell apart
  const shownNights = nightsFor(me);
  const calendarView = (
    <Panel className="p-4">
      <EventCalendar today={today} marks={marks} nightNames={shownNights.length > 1 ? Object.fromEntries(shownNights.map((k) => [k, NIGHT_NAMES[k]])) : null} />
    </Panel>
  );

  const on = nights.filter(isOn);
  const upcoming = nights.filter((n) => !isOn(n));
  const list = (ns: NightDetail[]) => (
    <ul className="space-y-3">
      {ns.map((n) => (
        <li key={n.id}>
          <NightRow n={n} colors={colors} names={names} />
        </li>
      ))}
    </ul>
  );

  return (
    // Wide screens: the calendar beside the list, staying in view; phones: its week above the list
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-10">
      <aside className="lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">{calendarView}</aside>
    <div className="min-w-0 space-y-12 lg:col-start-1 lg:row-start-1">
      <LiveRefresh />
      {on.length > 0 && <Section title="Happening now">{list(on)}</Section>}

      {(pollViews.length > 0 || calledOff.length > 0) && (
        <Section title="Picking a date" id="polls">
          <div className="space-y-3">
            {pollViews.map((p) => (
              <PollCard key={p.id} poll={p} myPlayerId={me.playerId} colors={colors} calendar={calendar} link limited={!member} />
            ))}
          </div>
          {calledOff.length > 0 && (
            <ul className="mt-4 space-y-1.5">
              {calledOff.map((p, i) => (
                <CalledOffPoll key={p.id} id={p.id} nightId={p.nightId} title={offNights[i]?.title ?? NIGHT_NAMES[p.night]} />
              ))}
            </ul>
          )}
        </Section>
      )}

      <Section title="Coming up">
        {upcoming.length ? (
          list(upcoming)
        ) : (
          <Empty>
            {!member
              ? `Nothing coming up yet. The next one shows up here${postsNights("casual") ? ", and in Discord," : ""} once it's planned.`
              : GROUP_NIGHTS.some(postsNights)
                ? `Nothing coming up. Add the next one below, or with /${commandName()} new in Discord.`
                : "Nothing coming up. Add the next one below."}
          </Empty>
        )}
        {member && (
          // Each opens its form in place, so both sit on one line until one's open
          <div className="mt-4 flex flex-wrap items-start gap-3 *:has-[form]:basis-full">
            <NightForm setup={setup} />
            <PollForm setup={setup} calendar={calendar} times={times} />
          </div>
        )}
      </Section>
    </div>
    </div>
  );
}

/** Every event that's happened, newest first, by month; with a casual night, a switch between the two */
async function History({ searchParams }: { searchParams: PageProps<"/events">["searchParams"] }) {
  const me = await requireUser();
  const member = me.access === "member";
  const params = await searchParams;
  const kind = !member ? "casual" : CASUAL_NIGHT ? nightParam(params.night) : undefined;
  const shown = Math.max(PAST_STEP, Math.min(1000, Number(params.past) || PAST_STEP));
  const [past, synced] = await Promise.all([getPastNights(shown, kind), member ? lastSyncedAt() : null]);
  const months = byMonth(past.nights);
  const more = new URLSearchParams({ ...(kind && member ? { night: kind } : {}), past: String(shown + PAST_STEP) });

  return (
    <Section
      title="Past events"
      id="past"
      className="scroll-mt-6"
      action={CASUAL_NIGHT && member && <NightSwitch current={kind} href={(n) => (n ? `/events?night=${n}#past` : "/events#past")} all="All" />}
    >
      {months.length === 0 ? (
        <Empty>
          {kind
            ? `No ${inSentence(NIGHT_NAMES[kind])}s yet.`
            : canPostToDiscord()
              ? "No events yet. Log a play, or sync what's been posted in Discord."
              : "No events yet. Each one shows up here once a play is logged for it."}
        </Empty>
      ) : (
        <div className="space-y-6">
          {months.map(({ label, nights }) => {
            const games = new Set(nights.flatMap((n) => n.plays.map((p) => p.gameId ?? p.name))).size;
            return (
              <section key={label} aria-label={label}>
                <h3 className="mb-2 flex items-baseline justify-between gap-3 px-1">
                  <span className="font-semibold">{label}</span>
                  <span className="tabular text-sm text-slate">
                    {nights.length} {nights.length === 1 ? "event" : "events"} · {games} {games === 1 ? "game" : "games"}
                  </span>
                </h3>
                <Panel className="divide-y divide-line overflow-hidden">
                  {nights.map((n) => (
                    <PastRow key={n.id} n={n} />
                  ))}
                </Panel>
              </section>
            );
          })}
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        {past.more ? (
          <Link href={`/events?${more}#past`} scroll={false} className={buttonClass("secondary")}>
            Show more
          </Link>
        ) : (
          <span />
        )}
        {/* Reading the channel needs the same bot and channel as posting to it */}
        {member && canPostToDiscord() && (
          <div className="flex flex-wrap items-center gap-3">
            {synced && <p className="text-sm text-slate">Discord last checked {synced.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE })}</p>}
            <SyncDiscordButton />
          </div>
        )}
      </div>
    </Section>
  );
}

/** Nights by the month they were in, in the group's time zone, newest first as they came */
function byMonth(nights: NightDetail[]) {
  const months: { label: string; nights: NightDetail[] }[] = [];
  for (const n of nights) {
    const label = new Date(n.startsAt).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: TIME_ZONE });
    const last = months.at(-1);
    if (last?.label === label) last.nights.push(n);
    else months.push({ label, nights: [n] });
  }
  return months;
}
