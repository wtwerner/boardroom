import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumb } from "@/components/breadcrumb";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import clsx from "clsx";
import { ArrowLeft, CalendarPlus, Clock, ExternalLink, MapPin, Repeat } from "lucide-react";
import { type RepeatRule, ruleLabel } from "@/lib/repeat";
import { SeriesDates } from "./series-dates";
import { DEMO, GROUP_NIGHTS, GUESS_SHOWN, NIGHT_NAMES, NIGHT_TITLES, TABLES, TIME_ZONE, TRACK_WINS } from "@/config";
import { db, schema } from "@/db";
import { DateBadge, NightTag, NightWhen, OnNow, isOn, nightName } from "@/components/night-row";
import { LiveRefresh } from "@/components/live-refresh";
import { discordAppUrl, listNames } from "@/lib/discord-components";
import { bggPrepLinks } from "@/lib/bgg-links";
import { nightKey } from "@/lib/calendar-store";
import { Empty, GameCover, Panel, Section, Skeleton, TextLink, buttonClass } from "@/components/ui";
import { type CurrentUser, requireUser, seesNight } from "@/lib/session";
import { and, eq, inArray } from "drizzle-orm";
import { getAllGamesForPicker, getBggFacts, getPlayCounts, getMembers, getPlayedBy, getPlayers, getShelf, getTieredRankingLists } from "@/lib/queries";
import { canListServer, canPostToDiscord, postsNights } from "@/lib/discord";
import { isLegacy } from "@/lib/night";
import { getPlannerTaste } from "@/lib/recommend";
import { type EventTable, type NightDetail, laterEventDays, loadNight } from "@/lib/events";
import { clashesWith, currentTable, knowhow } from "@/lib/tables";
import { missesStart } from "@/lib/clock";
import { datesStaying, pollForNight } from "@/lib/poll-store";
import { dateChoiceLabel } from "@/lib/poll-message";
import { PollCard } from "../polls";
import type { CalendarSetup } from "../date-picker";
import { calendarSetup, pollView } from "../poll-view";
import { localDate, nightWhen, soonLabel, tableFor } from "@/lib/nights";
import { GamePicker, GameSearch } from "../game-picker";
import { CasualGames } from "./casual-games";
import { CoreGames } from "./core-games";
import { NightActions, ReopenEvent } from "./night-actions";
import { type LogTable, LiveLog } from "./live-log";
import { hasBggToken } from "@/lib/bgg";
import { PastNight, PlayedSection } from "./past-night";
import { inSentence } from "@/lib/text";
import { People } from "./people";
import { AddTable, type TableFormProps, type TableView, Tables } from "./tables";
import { type PickerChoice, PickerFor } from "./picker-for";
import { SuggestTables } from "./suggest-tables";
import { tableChoices } from "@/lib/split-tables";

export const metadata: Metadata = { title: "Event" };

export default function EventPage(props: PageProps<"/events/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96" />}>
      <NightPlan params={props.params} />
    </Suspense>
  );
}

async function NightPlan({ params }: { params: PageProps<"/events/[id]">["params"] }) {
  const me = await requireUser();
  const id = Number((await params).id);
  const n = Number.isInteger(id) ? await loadNight(id) : null;
  // The core group's nights aren't there for a casual account, and on theirs they do what's theirs to do
  const limited = me.access !== "member";
  if (!n || !seesNight(me, n.night)) notFound();

  if (n.past) {
    const [members, log] = await Promise.all([getMembers(n.night), nightLog(n, limited, me)]);
    return (
      <div className="space-y-10">
        <div className="space-y-4">
          <BackLink />
          <NightHeader n={n} limited={limited} />
        </div>
        <LiveRefresh nightId={n.id} />
        <PastNight n={n} members={members.map((m) => ({ id: m.id, name: m.name, color: m.color, image: m.image, playerId: m.playerId }))} log={log} />
      </div>
    );
  }

  // On now: answering, planning and the recommendations are behind it, so it's only what's played
  if (n.started) {
    const [log, tables] = await Promise.all([nightLog(n, limited, me), n.tables.length ? tablesOnNow(n, me, limited) : null]);
    return (
      <div className="space-y-10">
        <LiveRefresh nightId={n.id} />
        <div className="space-y-4">
          <BackLink />
          <NightHeader n={n} limited={limited} />
        </div>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <div className="min-w-0 space-y-10">
            {tables}
            <PlayedSection n={n} log={log} title="What's been played" />
          </div>
          <aside className="lg:sticky lg:top-6">
            <RulesAndTeach n={n} />
          </aside>
        </div>
      </div>
    );
  }

  const addToCalendar = n.findingDate || n.cancelled ? null : `/calendar/${await nightKey(n.id)}`;
  const table = tableFor(n.going, n.guests);
  const [[everything, shelf, taste, bgg, members], rankings, opinions, playedBy, players, stayingDates, poll, calendar, pickerGames, know] = await Promise.all([
    // Every account's games, with recency and "never played" from this kind of night's plays only,
    // kept to the night's people (below): its crowd, and anyone with an account who's coming
    Promise.all([getShelf({ night: n.night, everyone: true }), getMembers(n.night), getMembers("casual")]).then(async ([all, crowd, accounts]) => {
      const ids = new Set([...crowd.map((m) => m.id), ...table.memberIds]);
      const theirs = all.flatMap((g) => {
        const ownerIds = g.ownerIds.filter((id) => ids.has(id));
        return ownerIds.length ? [{ ...g, ownerIds }] : [];
      });
      const s = theirs.filter((g) => !isLegacy(g));
      // Everyone's taste: the planner scores for whoever's coming, whatever their account
      const gameIds = s.map((g) => g.id);
      const [taste, bgg] = await Promise.all([getPlannerTaste(gameIds, "casual"), getBggFacts(gameIds)]);
      return [theirs, s, taste, bgg, accounts.filter((m) => ids.has(m.id))] as const;
    }),
    // Whoever's coming counts, whatever their account; the planner keeps to the ones coming
    getTieredRankingLists("casual"),
    db.select().from(schema.opinion),
    getPlayedBy(),
    db.select({ id: schema.player.id, name: schema.player.name }).from(schema.player).orderBy(schema.player.name),
    datesStaying(n.id),
    n.findingDate ? pollForNight(n.id) : null,
    calendarSetup(),
    getAllGamesForPicker(),
    tableKnowhow(n),
  ]);
  // What Find a new date keeps: the other dates on the poll it was picked from
  const staying = stayingDates.map((d) => dateChoiceLabel(d.startsAt, d.votes, TIME_ZONE));
  const people = members.map((m) => ({ id: m.id, name: m.name, image: m.image, color: m.color }));
  const byId = new Map(people.map((p) => [p.id, p]));
  const going = table.memberIds.flatMap((uid) => byId.get(uid) ?? []);
  const headcount = table.memberIds.length + table.others;
  // Where a game on the bring list stands, for the recommendations and search
  const bringStatus = (g: { bringerId: string | null; askedId: string | null }) => {
    if (g.bringerId === me.id) return "You're bringing it";
    if (g.bringerId) return `${byId.get(g.bringerId)?.name ?? "Someone"}'s bringing it`;
    if (g.askedId === me.id) return "You've been asked";
    if (g.askedId) return `Asked ${byId.get(g.askedId)?.name ?? "someone"}`;
    return "On the list";
  };
  const onNight = Object.fromEntries(n.games.map((g) => [g.game.id, n.night === "core" ? (g.chosen ? "Locked in" : "Proposed") : bringStatus(g)]));

  // Tables: anyone going can add one, and a member can for the people who are
  const imGoing = n.going.some((a) => a.playerId === me.playerId);
  const tableForm: TableFormProps = { nightId: n.id, games: pickerGames, canSearchBgg: hasBggToken(), eventTime: timeOfDay(n.startsAt) };
  // With tables on (Group settings): off, events have none and nothing offers them
  const canAddTable = TABLES && (imGoing || !limited);
  const tableViews = viewTables(n, me, limited, know);
  const faces = Object.fromEntries(members.flatMap((m) => (m.playerId ? [[m.playerId, { image: m.image, color: m.color }]] : [])));
  const locked = n.night === "core" ? n.games.find((g) => g.chosen) : undefined;
  // Recommendations for everyone going, or the people at a table that hasn't picked its game
  const openTables = n.tables.filter((t) => !t.game);
  const myTable = openTables.find((t) => t.seated.some((s) => s.playerId === me.playerId));
  const seatedIds = new Set(n.tables.flatMap((t) => t.seated.map((s) => s.playerId)));
  const unseated = n.going.filter((a) => !seatedIds.has(a.playerId));
  const pickerChoices: PickerChoice[] = [
    { key: "all", label: "Everyone going", going: table },
    ...(n.tables.length && unseated.length ? [{ key: "free", label: "Not at a table yet", going: tableFor(unseated, 0) }] : []),
    ...openTables.map((t, i) => ({
      key: `t${t.id}`,
      label: t.hostName ? `${t.hostName}'s table` : openTables.length > 1 ? `Table without a game ${i + 1}` : "Table without a game",
      going: { memberIds: t.seated.flatMap((s) => (s.userId ? [s.userId] : [])), others: t.seated.filter((s) => !s.userId).length },
      tableId: tableViews.find((v) => v.id === t.id)?.canChange ? t.id : undefined,
    })),
  ];
  // More going than the game locked in can seat: the nudge to split up
  const overflow = !n.tables.length && canAddTable && locked?.game.maxPlayers && headcount > locked.game.maxPlayers ? locked.game : null;

  // The recommendations, for everyone going or (with tables) one table
  const picker = {
    night: n.night,
    nightName: NIGHT_NAMES[n.night],
    nightId: n.id,
    onNight: onNight,
    meId: me.id,
    members: people,
    games: shelf.map((g) => ({
      id: g.id,
      name: g.name,
      thumbnail: g.thumbnail,
      minPlayers: g.minPlayers,
      maxPlayers: g.maxPlayers,
      bestPlayers: g.bestPlayers,
      notRecommendedPlayers: g.notRecommendedPlayers,
      minPlaytime: g.minPlaytime,
      maxPlaytime: g.maxPlaytime,
      weight: g.weight,
      ownerIds: g.ownerIds,
      lastPlayedOn: g.lastPlayed,
      playCount: g.plays,
      playedBy: playedBy.get(g.id) ?? [],
      added: g.added,
    })),
    opinions: opinions.map((o) => ({
      userId: o.userId,
      gameId: o.gameId,
      sentiment: o.sentiment,
      wantToPlay: o.wantToPlay,
      mustPlay: o.mustPlay,
    })),
    rankings: [rankings.heavy, rankings.light],
    taste: taste,
    shown: GUESS_SHOWN,
    bggRatings: bgg.ratings,
    bggPlays: bgg.plays,
    today: new Date().toLocaleDateString("en-CA", { timeZone: TIME_ZONE }),
    explain: true,
  };
  const pickerKey = `${n.id}-${table.memberIds.join(",")}-${table.others}`;

  // Tables suggested for everyone going who isn't at one yet, once there are enough for two
  const sitting = new Set(n.tables.flatMap((t) => [...t.seated, ...t.waiting].map((s) => s.playerId)));
  const toSeat = n.going.filter((a) => !sitting.has(a.playerId)).map((a) => ({ playerId: a.playerId, userId: a.userId, name: a.name }));
  const suggest =
    TABLES && !n.findingDate && tableChoices(toSeat.length).choices.length > 0 ? (
      <SuggestTables
        nightId={n.id}
        night={n.night}
        nightName={NIGHT_NAMES[n.night]}
        members={people}
        games={picker.games}
        opinions={picker.opinions}
        rankings={picker.rankings}
        taste={picker.taste}
        bggRatings={picker.bggRatings}
        bggPlays={picker.bggPlays}
        today={picker.today}
        unseated={toSeat}
        canAdd={!limited}
        className={buttonClass("secondary")}
      />
    ) : null;

  const gameSection = (
    <Section
      title={n.night === "core" ? (n.tables.length ? "Games proposed" : "The game") : "What people are bringing"}
      action={!n.tables.length && canAddTable && !n.findingDate && !overflow && <AddTable form={tableForm} className={buttonClass("ghost", "-my-1 px-2 py-1")} />}
    >
      {overflow && (
        <Panel className="mb-4 flex flex-wrap items-center justify-between gap-3 border-accent/40 bg-accent/5 p-4 text-sm">
          <p className="min-w-0">
            {headcount} going, and {overflow.name} seats {overflow.maxPlayers}. Split into tables?
          </p>
          <span className="flex flex-wrap gap-2">
            {suggest}
            <AddTable form={tableForm} className={buttonClass("secondary", "px-3 py-1.5")} />
          </span>
        </Panel>
      )}
      {n.night === "core" ? (
        <CoreGames
          games={n.games}
          going={going.length ? going : people}
          meId={me.id}
          lockLinks={DEMO}
          tables={n.tables.length ? { form: tableForm, tabled: n.tables.flatMap((t) => (t.game ? [t.game.id] : [])), canAdd: canAddTable } : undefined}
        />
      ) : (
        <CasualGames
          nightId={n.id}
          limited={limited}
          games={n.games}
          members={people}
          meId={me.id}
          headcount={headcount}
          owners={Object.fromEntries(
            n.games.map((g) => [
              g.game.id,
              (everything.find((s) => s.id === g.game.id)?.ownerIds ?? []).flatMap((uid) => {
                const p = byId.get(uid);
                return p ? [{ id: p.id, name: p.name, coming: table.memberIds.includes(uid) }] : [];
              }),
            ]),
          )}
        />
      )}
      {everything.length > 0 && (
        <div className="mt-4">
          <GameSearch
            night={n.night}
            nightId={n.id}
            onNight={onNight}
            members={people}
            comingIds={table.memberIds}
            meId={me.id}
            canSearchBgg={hasBggToken()}
            games={everything.map((g) => ({
              id: g.id,
              name: g.name,
              thumbnail: g.thumbnail,
              minPlayers: g.minPlayers,
              maxPlayers: g.maxPlayers,
              minPlaytime: g.minPlaytime,
              maxPlaytime: g.maxPlaytime,
              ownerIds: g.ownerIds,
            }))}
          />
        </div>
      )}
    </Section>
  );

  return (
    <div className="space-y-10">
      <LiveRefresh nightId={n.id} />
      <div className="space-y-4">
        <BackLink />
        <NightHeader n={n} limited={limited} staying={staying} decideBy={poll?.decideBy ? localDate(new Date(poll.decideBy)) : null} calendar={calendar} addToCalendar={addToCalendar} />
        {poll ? (
          // Finding its date: everyone says which dates work, and their answers are who's coming once one's set
          <PollCard poll={await pollView(poll, n)} myPlayerId={me.playerId} colors={Object.fromEntries(members.map((m) => [m.id, m.color]))} calendar={calendar} limited={limited} />
        ) : (
          n.cancelled && (
          // Nothing to answer or plan: setRsvp and the rest refuse a canceled event
          <Panel className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
            <div className="min-w-0 space-y-1">
              <p className="font-medium">This event was canceled.</p>
              {n.going.length > 0 && <p className="text-slate">Going when it was canceled: {listNames(n.going.map((a) => a.name))}.</p>}
            </div>
            {/* Back on with everyone's answers as they were; everyone who'd answered is told */}
            {!limited && !n.past && <ReopenEvent id={n.id} />}
          </Panel>
          )
        )}
      </div>

      {!n.cancelled &&
        (poll ? (
          gameSection
        ) : (
          // Wide screens: the game beside who's coming, which stays in view; phones: your answer first
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            <aside className="lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">
              <Panel className="p-4 sm:p-5">
                <People
                  nightId={n.id}
                  going={n.going}
                  maybe={n.maybe}
                  declined={n.declined}
                  waitlist={n.waitlist}
                  guests={n.guests}
                  othersComing={n.othersComing}
                  capacity={n.capacity}
                  myPlayerId={me.playerId}
                  members={members.map((m) => ({ id: m.id, name: m.name, image: m.image, color: m.color, playerName: players.find((p) => p.id === m.playerId)?.name ?? null }))}
                  players={players}
                  inDiscord={canListServer()}
                  askTimes={n.tables.length > 0}
                />
              </Panel>
            </aside>
            <div className="min-w-0 space-y-10 lg:col-start-1 lg:row-start-1">
              {n.tables.length > 0 && (
                <Section title="Tables" id="tables" className="scroll-mt-6">
                  <Tables tables={tableViews} myPlayerId={me.playerId} people={faces} canAdd={canAddTable} form={tableForm} suggest={suggest} />
                </Section>
              )}
              {gameSection}
            </div>
          </div>
        ))}

      {!n.cancelled && (
        <>
          <Section title={n.night === "core" ? "Recommendations to propose" : "Recommendations to bring"}>
            {shelf.length === 0 ? (
              <Empty>
                Nothing on the shelf to pick from yet. <TextLink href="/settings#bgg">Add a BGG collection</TextLink> first.
              </Empty>
            ) : (
              n.tables.length ? (
                <PickerFor key={pickerKey} {...picker} choices={pickerChoices} start={myTable ? `t${myTable.id}` : unseated.length && !seatedIds.has(me.playerId ?? -1) ? "free" : "all"} />
              ) : (
                <GamePicker key={pickerKey} {...picker} going={n.going.length + n.guests > 0 ? table : null} />
              )
            )}
          </Section>
        </>
      )}
    </div>
  );
}

/** While it's on: its tables, for anyone arriving to find a seat */
async function tablesOnNow(n: NightDetail, me: CurrentUser, limited: boolean) {
  const [members, games, know] = await Promise.all([getMembers(n.night), getAllGamesForPicker(), tableKnowhow(n)]);
  const faces = Object.fromEntries(members.flatMap((m) => (m.playerId ? [[m.playerId, { image: m.image, color: m.color }]] : [])));
  const going = n.going.some((a) => a.playerId === me.playerId);
  return (
    <Section title="Tables" id="tables" className="scroll-mt-6">
      <Tables
        tables={viewTables(n, me, limited, know)}
        myPlayerId={me.playerId}
        people={faces}
        canAdd={going || !limited}
        form={{ nightId: n.id, games, canSearchBgg: hasBggToken(), eventTime: timeOfDay(n.startsAt) }}
      />
    </Section>
  );
}

/** A time as a time input has it, in the group's time zone ("19:00") */
function timeOfDay(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** A table as I see it: its start when they don't all start with the event, what sitting there would take me from, and whether I can change it */
/** For each table with a game: who sitting there knows it, and who's new to it */
async function tableKnowhow(n: NightDetail) {
  const gameIds = [...new Set(n.tables.flatMap((t) => (t.game ? [t.game.id] : [])))];
  if (gameIds.length === 0) return new Map<number, ReturnType<typeof knowhow>>();
  const [counts, bgg] = await Promise.all([getPlayCounts(gameIds), getBggFacts(gameIds)]);
  return new Map(n.tables.flatMap((t) => (t.game ? [[t.id, knowhow(t.seated, counts.get(t.game.id) ?? new Map(), bgg.plays[t.game.id] ?? {})] as const] : [])));
}

function viewTables(n: NightDetail, me: CurrentUser, limited: boolean, know: Map<number, ReturnType<typeof knowhow>>): TableView[] {
  const timed = (t: EventTable) => ({ id: t.id, start: new Date(t.start), minutes: t.minutes });
  const mine = n.tables.filter((t) => [...t.seated, ...t.waiting].some((s) => s.playerId === me.playerId));
  const showTimes = n.tables.some((t) => t.start !== n.startsAt);
  const label = (t: EventTable) => t.game?.name ?? "the table without a game";
  const myTimes = n.going.find((a) => a.playerId === me.playerId);
  return n.tables.map((t) => ({
    ...t,
    timeLabel: showTimes ? new Date(t.start).toLocaleTimeString("en-US", { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit" }) : null,
    leaves: clashesWith(timed(t), mine.map(timed)).map((x) => label(n.tables.find((y) => y.id === x.id)!)),
    canChange: !limited || t.createdBy === me.id || (t.hostId !== null && t.hostId === me.playerId),
    knows: know.get(t.id)?.knows ?? null,
    // Me as "you", so I can see it's my first time
    newTo: (know.get(t.id)?.newTo ?? []).map((name) => (name === t.seated.find((s) => s.playerId === me.playerId)?.name ? "you" : name)),
    // A table that starts before I get there or after I've gone, by the times I gave
    misses: myTimes ? missesStart(t.startTime ?? timeOfDay(n.startsAt), myTimes.arrives, myTimes.leaves) : null,
  }));
}

/**
 * Logging what's played from the night's page, as it's played: the games planned or brought to
 * tap, with whoever's playing (the last game's table, or before anything is logged, who said
 * they were going)
 */
async function nightLog(n: NightDetail, limited: boolean, me: CurrentUser) {
  if (!n.date || n.cancelled) return null;
  const playedIds = [...new Set(n.plays.flatMap((p) => (p.gameId ? [p.gameId] : [])))];
  const [games, players, members, faces] = await Promise.all([
    getAllGamesForPicker(),
    getPlayers(),
    n.night === "casual" ? getMembers("casual") : [],
    // My face for each game played, so the ones I played ask how they were
    playedIds.length
      ? db
          .select({ gameId: schema.opinion.gameId, sentiment: schema.opinion.sentiment })
          .from(schema.opinion)
          .where(and(eq(schema.opinion.userId, me.id), inArray(schema.opinion.gameId, playedIds)))
      : [],
  ]);
  const bringers = new Map(members.map((m) => [m.id, m.name]));
  const played = new Set(n.plays.flatMap((p) => (p.gameId ? [p.gameId] : [])));
  const last = n.plays.at(-1);
  // With tables, logging starts at mine that's on now, with whoever's sitting there
  const logTables: LogTable[] = n.tables.map((t, i) => {
    const label = t.game?.name ?? (t.hostName ? `${t.hostName}'s table` : n.tables.length > 1 ? `Table ${i + 1}` : "The table");
    return { id: t.id, label, at: t.game ? `At the ${t.game.name} table` : t.hostName ? `At ${t.hostName}'s table` : `At ${inSentence(label)}`, gameId: t.game?.id ?? null, playerIds: t.seated.map((s) => s.playerId) };
  });
  const mine = new Set(n.tables.filter((t) => t.seated.some((s) => s.playerId === me.playerId)).map((t) => t.id));
  const startTable = currentTable(
    n.tables.map((t) => ({ id: t.id, start: new Date(t.start), minutes: t.minutes })),
    mine,
    new Date(),
  );
  const seated = startTable
    ? (logTables.find((t) => t.id === startTable.id)?.playerIds ?? [])
    : last
      ? last.players.map((s) => s.playerId)
      : n.going.map((a) => a.playerId);
  // A table's game is one to tap, planned or not
  const tableGames = n.tables.flatMap((t) => (t.game && !played.has(t.game.id) && !n.games.some((g) => g.game.id === t.game!.id) ? [t.game] : []));
  // Once a game night's game is locked in, that's what's being played: the other proposals were
  // only ideas, nobody's bringing them, so they aren't offered (the search still finds them)
  const lockedIn = n.night === "core" && n.games.some((g) => g.chosen);
  const atATable = (id: number) => n.tables.some((t) => t.game?.id === id);
  return (
    <LiveLog
      nightId={n.id}
      night={n.night}
      playedOn={n.date}
      location={n.location}
      plays={n.plays}
      planned={n.games
        .filter((g) => !played.has(g.game.id) && (!lockedIn || g.chosen || atATable(g.game.id)))
        // The game locked in first, then the most wanted
        .sort((a, b) => Number(b.chosen) - Number(a.chosen) || b.votes.length - a.votes.length)
        .map((g) => ({ id: g.game.id, name: g.game.name, thumbnail: g.game.thumbnail, note: n.tables.some((t) => t.game?.id === g.game.id) ? "At a table" : n.night === "core" ? (g.chosen ? "Locked in" : "Proposed") : g.bringerId ? `${bringers.get(g.bringerId) ?? "Someone"}'s bringing it` : null }))
        .concat([...new Map(tableGames.map((g) => [g.id, g])).values()].map((g) => ({ id: g.id, name: g.name, thumbnail: g.thumbnail, note: "At a table" })))}
      games={games}
      players={players}
      seated={seated}
      // A casual account only has its own night: editing a play doesn't offer to move it to the core group's
      canPost={Object.fromEntries((limited ? (["casual"] as const) : GROUP_NIGHTS).map((k) => [k, canPostToDiscord(k)]))}
      // What's sent to the browser is readable there: a casual account's page doesn't carry the core group's night's name
      nightNames={limited ? { core: "", casual: NIGHT_NAMES.casual } : NIGHT_NAMES}
      postLabel={`Post it to ${GROUP_NIGHTS.length > 1 ? `the ${inSentence(NIGHT_NAMES[n.night])}'s` : "the"} Discord plays channel${n.posted ? " and the event's thread" : ""}`}
      canEnd={n.started && !n.past && n.plays.length > 0}
      demo={DEMO}
      collapsed={n.past && n.plays.length > 0}
      limited={limited}
      meId={me.id}
      myPlayerId={me.playerId}
      myFaces={Object.fromEntries(faces.map((f) => [f.gameId, f.sentiment]))}
      canSearchBgg={hasBggToken()}
      tables={logTables}
      startTable={startTable?.id ?? null}
      trackWins={TRACK_WINS}
    />
  );
}

/**
 * Rules and teach videos for the night that's on, to look things up at the table: the game locked
 * in on a core night, or on a casual night the games brought that haven't been played yet. BGG's
 * rules and how-to-play videos, plus any links added for the game's prep.
 */
function RulesAndTeach({ n }: { n: NightDetail }) {
  const played = new Set(n.plays.flatMap((p) => (p.gameId ? [p.gameId] : [])));
  // With tables, each table's game, once
  const atTables = [...new Map(n.tables.flatMap((t) => (t.game ? [[t.game.id, { id: -t.id, game: t.game, links: t.links }] as const] : []))).values()];
  const games = n.tables.length ? atTables : n.night === "core" ? n.games.filter((g) => g.chosen) : n.games.filter((g) => !played.has(g.game.id));
  if (games.length === 0) return null;
  return (
    <Section title="Rules and how-to-play videos">
      <ul className="space-y-3">
        {games.map((g) => {
          const links = [...bggPrepLinks(g.game.id, g.game.name), ...g.links];
          return (
            <li key={g.id} className="rounded-xl border border-line bg-card p-3">
              <div className="mb-2 flex items-center gap-3">
                <GameCover src={g.game.thumbnail} name={g.game.name} size="sm" />
                <Link href={`/games/${g.game.id}`} className="font-semibold hover:underline">
                  {g.game.name}
                </Link>
              </div>
              <ul className="space-y-1 text-sm">
                {links.map((l) => (
                  <li key={l.url}>
                    <a href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 rounded-md px-1 py-1 text-accent hover:bg-felt-soft">
                      <ExternalLink className="size-3.5 shrink-0" />
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** Back to every night, as the events page was left */
function BackLink() {
  return (
    <Breadcrumb href="/events">
      <ArrowLeft className="size-3.5" /> All events
    </Breadcrumb>
  );
}

/** Where the date badge goes, for a night whose date isn't set yet */
function TbdBadge({ night }: { night: NightDetail["night"] }) {
  return (
    <span
      className={clsx(
        "grid size-18 shrink-0 place-items-center content-center rounded-lg border-t-4 bg-table text-center leading-none ring-1 ring-line",
        night === "casual" ? "border-night-casual" : "border-night-core",
      )}
    >
      <span className="text-[0.65rem] font-semibold tracking-wider text-slate">DATE</span>
      <span className="font-display text-2xl">TBD</span>
    </span>
  );
}

/** When and where, its post in Discord, and edit and delete */
function NightHeader({
  n,
  limited,
  staying = [],
  decideBy,
  calendar,
  addToCalendar,
}: {
  n: NightDetail;
  /** A casual account: no editing, moving or deleting it, which are the members' */
  limited: boolean;
  staying?: string[];
  /** The day its date should be decided by (YYYY-MM-DD) */
  decideBy?: string | null;
  /** For picking new dates when its date falls through; none on a night that's on or over */
  calendar?: CalendarSetup;
  /** Its page for adding it to someone's calendar; none until it has a date, or once it's on or over */
  addToCalendar?: string | null;
}) {
  const when = nightWhen(n.startsAt, TIME_ZONE);
  // How far off it is, past tomorrow: "In 5 days"
  const days = n.findingDate || n.started ? null : Math.round((Date.parse(when.date) - Date.parse(localDate(new Date()))) / 86_400_000);
  return (
    <header className="flex flex-wrap items-start gap-x-5 gap-y-4">
      {n.findingDate ? <TbdBadge night={n.night} /> : <DateBadge iso={n.startsAt} night={n.night} size="lg" />}
      <div className="min-w-48 flex-1 basis-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-3xl leading-tight sm:text-4xl">{nightName(n)}</h1>
          {nightName(n) !== NIGHT_NAMES[n.night] && <NightTag night={n.night} />}
          {n.cancelled && <span className="rounded-full bg-meeple-red/12 px-2 py-0.5 text-xs font-medium">Canceled</span>}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-4 shrink-0" aria-hidden />
            {n.findingDate ? (
              "Date TBD"
            ) : n.fromPlays ? (
              when.label
            ) : isOn(n) ? (
              <>
                <OnNow className="mr-0.5" />
                since {when.time}
              </>
            ) : (
              <NightWhen iso={n.startsAt} soon={n.past ? null : soonLabel(n.startsAt, TIME_ZONE)} date={`${when.label},`} keepDate />
            )}
            {days !== null && days > 1 && days <= 60 && <span className="rounded-full bg-felt-soft px-2 py-0.5 text-xs font-medium text-ink">In {days} days</span>}
          </span>
          {n.location && (
            <span className="inline-flex items-center gap-1.5">
              <MapPin className="size-4 shrink-0" aria-hidden />
              {n.location}
            </span>
          )}
          {n.rule && n.slot && !n.past && n.nextId === null && !n.findingDate ? (
            <Suspense
              fallback={
                <span className="inline-flex items-center gap-1.5">
                  <Repeat className="size-4 shrink-0" aria-hidden />
                  {ruleLabel(n.rule, n.slot)}
                </span>
              }
            >
              <SeriesLine n={n} rule={n.rule} slot={n.slot} time={when.clock} canChange={!limited} />
            </Suspense>
          ) : n.rule && n.slot && !n.past && (n.nextId === null || n.nextId > 0) && (
            <span className="inline-flex items-center gap-1.5">
              <Repeat className="size-4 shrink-0" aria-hidden />
              {ruleLabel(n.rule, n.slot)}
            </span>
          )}
        </div>
      </div>
      {/* Phones: a row of their own under the name when there's more than the ⋯ */}
      <div className={clsx("flex max-w-full shrink-0 flex-wrap items-center gap-3", (addToCalendar || (n.posted && n.url)) && "max-sm:basis-full")}>
        {addToCalendar && (
          <a href={addToCalendar} className={buttonClass("secondary", "py-1.5")}>
            <CalendarPlus className="size-4" /> Add to calendar
          </a>
        )}
        {n.posted && n.url && (
          <a href={discordAppUrl(n.url) ?? n.url} className="inline-flex items-center gap-1.5 text-sm font-medium text-accent underline-offset-4 hover:underline">
            <ExternalLink className="size-3.5" /> Open in Discord
          </a>
        )}
        {(!n.cancelled || n.findingDate) && !limited && (
          <NightActions
            id={n.id}
            initial={{ night: n.night, title: n.title, date: when.date, time: when.clock, location: n.location ?? "", capacity: n.capacity, rule: n.rule, slot: n.slot }}
            findingDate={n.findingDate ? { named: n.named, decideBy: decideBy ?? "" } : null}
            canDelete={n.plays.length === 0}
            canCancel={!n.findingDate && !n.cancelled && !n.started}
            canFindNewDate={!n.started && !n.findingDate && Boolean(calendar)}
            calendar={calendar ?? null}
            staying={staying}
            posted={n.posted}
            setup={{ nights: GROUP_NIGHTS, names: NIGHT_NAMES, titles: NIGHT_TITLES, discord: postsNights(n.night) }}
          />
        )}
      </div>
    </header>
  );
}

/** A series' next dates, knowing the days that kind of night already has an event on */
async function SeriesLine({ n, rule, slot, time, canChange }: { n: NightDetail; rule: RepeatRule; slot: string; time: string; canChange: boolean }) {
  const made = await laterEventDays(n.night, n.date ?? slot);
  return <SeriesDates id={n.id} rule={rule} slot={slot} index={n.repeatIndex ?? 1} time={time} changes={n.repeatChanges ?? {}} made={made} canChange={canChange} />;
}
