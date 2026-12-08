import "server-only";
import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { DEMO, NIGHT_NAMES, NIGHT_TITLES, TABLES, TIME_ZONE } from "@/config";
import { titleGame } from "./night-title";
import { db, schema } from "@/db";
import type { Night } from "@/db/enums";
import { type Attendee, fillSeats, groupAnswers } from "./rsvp";
import { playOrder } from "./log-post";
import { ruleOf } from "./repeat";
import { byStart, playersNeeded, seatAll, seatCount, tableLength, tableStart } from "./tables";

/** A night stays upcoming until this long after it starts, so it's still there on the night */
const GRACE_MS = 12 * 3_600_000;
/**
 * The demo's night that's on (demo-seed.ts) starts an hour before the daily reset and stays on
 * until the next one, so anyone trying the demo can log it as it happens
 */
const DEMO_GRACE_MS = 26 * 3_600_000;

/** How long after it starts a night is still on */
export const nightGraceMs = () => (DEMO ? DEMO_GRACE_MS : GRACE_MS);

const { game } = schema;

export type PlannedGame = Awaited<ReturnType<typeof loadNights>>[number]["games"][number];
export type NightDetail = Awaited<ReturnType<typeof loadNights>>[number];
export type EventTable = NightDetail["tables"][number];

/** The tables at these events, with their games and who sat down, in the order they did */
async function loadTables(nightIds: number[]) {
  const tables = await db
    .select({
      id: schema.eventTable.id,
      gameNightId: schema.eventTable.gameNightId,
      startTime: schema.eventTable.startTime,
      seats: schema.eventTable.seats,
      note: schema.eventTable.note,
      hostId: schema.eventTable.hostId,
      createdBy: schema.eventTable.createdBy,
      /** The game's prep links, for looking things up at the table */
      links: game.prepLinks,
      game: { id: game.id, name: game.name, thumbnail: game.thumbnail, minPlayers: game.minPlayers, maxPlayers: game.maxPlayers, minPlaytime: game.minPlaytime, maxPlaytime: game.maxPlaytime, weight: game.weight },
    })
    .from(schema.eventTable)
    .leftJoin(game, eq(game.id, schema.eventTable.gameId))
    .where(inArray(schema.eventTable.gameNightId, nightIds));
  const sat = tables.length
    ? await db
        .select({ tableId: schema.tableSeat.tableId, satAt: schema.tableSeat.satAt, playerId: schema.player.id, name: schema.player.name, userId: schema.player.userId, color: schema.player.color })
        .from(schema.tableSeat)
        .innerJoin(schema.player, eq(schema.player.id, schema.tableSeat.playerId))
        .where(inArray(schema.tableSeat.tableId, tables.map((t) => t.id)))
        .orderBy(asc(schema.tableSeat.satAt))
    : [];
  return tables.map((t) => ({ ...t, game: t.game?.id ? t.game : null, sat: sat.filter((s) => s.tableId === t.id) }));
}

async function loadNights(nights: (typeof schema.gameNight.$inferSelect)[]) {
  if (nights.length === 0) return [];
  const ids = nights.map((n) => n.id);
  const [plans, rsvps] = await Promise.all([
    db
      .select({
        id: schema.gamePlan.id,
        gameNightId: schema.gamePlan.gameNightId,
        chosen: schema.gamePlan.chosen,
        bringerId: schema.gamePlan.bringerId,
        askedId: schema.gamePlan.askedId,
        createdBy: schema.gamePlan.createdBy,
        /** The game's prep links, added on any night it was locked in or on its page */
        links: game.prepLinks,
        playedAt: schema.gamePlan.playedAt,
        game: {
          id: game.id,
          name: game.name,
          thumbnail: game.thumbnail,
          minPlayers: game.minPlayers,
          maxPlayers: game.maxPlayers,
          minPlaytime: game.minPlaytime,
          maxPlaytime: game.maxPlaytime,
          weight: game.weight,
        },
      })
      .from(schema.gamePlan)
      .innerJoin(game, eq(game.id, schema.gamePlan.gameId))
      .where(inArray(schema.gamePlan.gameNightId, ids))
      .orderBy(asc(schema.gamePlan.id)),
    db
      .select({
        gameNightId: schema.nightRsvp.gameNightId,
        playerId: schema.nightRsvp.playerId,
        status: schema.nightRsvp.status,
        guests: schema.nightRsvp.guests,
        arrives: schema.nightRsvp.arrives,
        leaves: schema.nightRsvp.leaves,
        respondedAt: schema.nightRsvp.respondedAt,
        name: schema.player.name,
        userId: schema.player.userId,
        discordId: schema.player.discordId,
      })
      .from(schema.nightRsvp)
      .innerJoin(schema.player, eq(schema.player.id, schema.nightRsvp.playerId))
      .where(inArray(schema.nightRsvp.gameNightId, ids)),
  ]);
  // With tables off (Group settings), events have none, so nothing shows them
  const [played, tables] = await Promise.all([getNightPlays(nights), TABLES ? loadTables(ids) : []]);
  const planIds = plans.map((p) => p.id);
  const [votes, ready] = planIds.length
    ? await Promise.all([
        db.select().from(schema.planVote).where(inArray(schema.planVote.planId, planIds)),
        db.select().from(schema.planReady).where(inArray(schema.planReady.planId, planIds)),
      ])
    : [[], []];

  return nights.map((n) => {
    const answers = groupAnswers(rsvps.filter((r) => r.gameNightId === n.id));
    const attendee = (r: (typeof rsvps)[number]): Attendee => ({ name: r.name, playerId: r.playerId, userId: r.userId, guests: r.guests, discordId: r.discordId, arrives: r.arrives, leaves: r.leaves });
    // With a seat limit, whoever said going after it filled is waiting for a seat
    const seats = fillSeats(answers.going.map(attendee), n.capacity, n.guests);
    const going = seats.going;
    const here = new Set(going.map((a) => a.playerId));
    return {
      id: n.id,
      night: n.night,
      /** Still finding its date, with only a name given by hand: it's called its kind of night until it has one */
      title: n.title || NIGHT_NAMES[n.night],
      /** Its name was given by hand, not left for the template to make once it has a date */
      named: n.title !== "",
      /** Its date isn't set yet: people say which of its poll's dates work (poll-store.ts) */
      findingDate: n.findingDate,
      /** Its date; while it's finding one, only the first on offer */
      startsAt: n.startsAt.toISOString(),
      location: n.location,
      /** Its post in Discord */
      url: n.url,
      /** Boardroom posted it to the events channel, with its own thread */
      posted: n.messageId !== null,
      /** Made from logged plays: its start time is a guess, so it isn't shown */
      fromPlays: n.createdBy === null,
      capacity: n.capacity,
      /** How it repeats (the next one's made once it's over), or null */
      rule: ruleOf(n),
      /** Its place in its series: its date, or where it was before it was moved */
      slot: n.slotDate ?? n.date,
      /** Which of its series it is */
      repeatIndex: n.repeatIndex ?? 1,
      /** Dates further on in the series that were skipped or moved */
      repeatChanges: n.repeatChanges ?? {},
      /** The next one in its series, once it's made (-1: the series ended) */
      nextId: n.nextId,
      /** Everyone coming who isn't named: people's guests, and others counted by hand */
      guests: n.guests + going.reduce((sum, a) => sum + (a.guests ?? 0), 0),
      /** Others coming, counted by hand on the night's page */
      othersComing: n.guests,
      cancelled: n.cancelled,
      going,
      maybe: answers.maybe.map(attendee),
      declined: answers.declined.map(attendee),
      /** Said they're going once every seat was taken, in line for one */
      waitlist: [...seats.waitlist, ...answers.waitlist.map(attendee)],
      date: n.date,
      /** It's begun, so its page can log what's played */
      started: !n.findingDate && n.startsAt.getTime() <= Date.now(),
      /** Over: someone said that's everything, or it's long enough since it started */
      past: !n.findingDate && (n.endedAt !== null || n.startsAt.getTime() < Date.now() - nightGraceMs()),
      plays: played.filter((p) => p.night === n.night && p.playedOn === n.date),
      /**
       * Its tables, in the order they're on, with who's sitting and who's waiting for a seat (only
       * people with a seat at the event count). None: it's planned as one table.
       */
      tables: byStart(
        theirTables(tables, n, here)
          .map((t) => {
            const { seats, seated, waiting } = t;
            const host = t.hostId === null ? null : (t.sat.find((s) => s.playerId === t.hostId) ?? [...going, ...answers.maybe.map(attendee)].find((a) => a.playerId === t.hostId) ?? null);
            return {
              id: t.id,
              game: t.game,
              /** Its game's prep links */
              links: (t.game && t.links) || [],
              startTime: t.startTime,
              /** When it starts, as a time of day in the group's time zone ("13:00") */
              time: t.startTime ?? n.startsAt.toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
              start: t.start,
              minutes: t.minutes,
              seats,
              /** The number it was given; null when it's the game's */
              seatsGiven: t.seatsGiven,
              note: t.note,
              hostId: t.hostId,
              hostName: host?.name ?? null,
              createdBy: t.createdBy,
              seated,
              waiting,
              needed: playersNeeded(seated.length, t.game),
            };
          }),
      ).map(({ start, ...t }) => ({ ...t, start: start.toISOString() })),
      games: plans
        .filter((p) => p.gameNightId === n.id)
        .map((p) => ({
          ...p,
          playedAt: p.playedAt?.toISOString() ?? null,
          votes: votes.filter((v) => v.planId === p.id).map((v) => v.userId),
          readyUserIds: ready.filter((r) => r.planId === p.id).map((r) => r.userId),
        })),
    };
  });
}

/** A night's tables with their starts, lengths and seats, and who's sitting and waiting at each (tables.ts seatAll) */
function theirTables(tables: Awaited<ReturnType<typeof loadTables>>, n: typeof schema.gameNight.$inferSelect, going: Set<number>) {
  const timed = tables
    .filter((t) => t.gameNightId === n.id)
    .map((t) => ({ ...t, start: tableStart(n.startsAt, t.startTime, TIME_ZONE), minutes: tableLength(t.game), seats: seatCount(t.seats, t.game), seatsGiven: t.seats }));
  const seating = seatAll(timed, going);
  return timed.map((t) => ({ ...t, ...seating.get(t.id)! }));
}

export function getKnownPlayers() {
  return db
    .select({
      id: schema.player.id,
      name: schema.player.name,
      aliases: schema.player.aliases,
      userId: schema.player.userId,
      memberName: schema.user.name,
    })
    .from(schema.player)
    .leftJoin(schema.user, eq(schema.user.id, schema.player.userId));
}

/** Every night that hasn't happened yet, both kinds, soonest first. Nights still finding their date are poll-store.ts's. */
export async function getUpcomingNights() {
  const rows = await db
    .select()
    .from(schema.gameNight)
    .where(
      and(
        eq(schema.gameNight.cancelled, false),
        eq(schema.gameNight.findingDate, false),
        isNull(schema.gameNight.endedAt),
        gte(schema.gameNight.startsAt, new Date(Date.now() - nightGraceMs())),
      ),
    )
    .orderBy(asc(schema.gameNight.startsAt));
  return loadNights(rows);
}

/** One night, past or upcoming */
export async function loadNight(id: number) {
  const row = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, id) });
  return row ? ((await loadNights([row]))[0] ?? null) : null;
}

/** What was played on these nights: plays on each one's date and kind of night, with who played */
async function getNightPlays(nights: { night: Night; date: string | null }[]) {
  const keys = nights.filter((n) => n.date);
  if (keys.length === 0) return [];
  const rows = await db
    .select({ id: schema.play.id, tableId: schema.play.tableId, night: schema.play.night, playedOn: schema.play.playedOn, gameId: schema.play.gameId, gameName: schema.play.gameName, location: schema.play.location, notes: schema.play.notes, source: schema.play.source, sourceRef: schema.play.sourceRef, createdBy: schema.play.createdBy, outcome: schema.play.outcome, title: game.name, thumbnail: game.thumbnail, image: game.image })
    .from(schema.play)
    .leftJoin(game, eq(game.id, schema.play.gameId))
    .where(or(...keys.map((n) => and(eq(schema.play.night, n.night), eq(schema.play.playedOn, n.date!)))))
    .orderBy(playOrder);
  const seats = rows.length
    ? await db
        .select({ playId: schema.playPlayer.playId, playerId: schema.player.id, name: schema.player.name, color: schema.player.color, userId: schema.player.userId, won: schema.playPlayer.won })
        .from(schema.playPlayer)
        .innerJoin(schema.player, eq(schema.player.id, schema.playPlayer.playerId))
        .where(inArray(schema.playPlayer.playId, rows.map((r) => r.id)))
    : [];
  return rows.map((r) => ({ ...r, name: r.title ?? r.gameName, players: seats.filter((s) => s.playId === r.id) }));
}

/**
 * Nights that have happened, newest first: ones with plays logged, or that were planned
 * (with answers or games on them). A night made from plays that later moved to another
 * date has nothing to show, so it's left out.
 */
export async function getPastNights(limit: number, kind?: Night) {
  const n = schema.gameNight;
  const rows = await db
    .select()
    .from(n)
    .where(
      and(
        eq(n.cancelled, false),
        eq(n.findingDate, false),
        kind ? eq(n.night, kind) : undefined,
        or(isNotNull(n.endedAt), lt(n.startsAt, new Date(Date.now() - nightGraceMs()))),
        or(
          exists(db.select({ x: sql`1` }).from(schema.nightRsvp).where(eq(schema.nightRsvp.gameNightId, n.id))),
          exists(db.select({ x: sql`1` }).from(schema.gamePlan).where(eq(schema.gamePlan.gameNightId, n.id))),
          exists(db.select({ x: sql`1` }).from(schema.play).where(and(eq(schema.play.night, n.night), eq(schema.play.playedOn, n.date)))),
        ),
      ),
    )
    .orderBy(desc(n.startsAt))
    .limit(limit + 1);
  return { nights: await loadNights(rows.slice(0, limit)), more: rows.length > limit };
}

/**
 * Every event with a date from `from` on, of these kinds, for the Events page's calendar: only what
 * a day's mark needs (calendar-marks.ts), canceled ones too
 */
export async function getCalendarNights(from: Date, kinds: Night[]) {
  const n = schema.gameNight;
  const rows = await db
    .select({ id: n.id, night: n.night, title: n.title, startsAt: n.startsAt, cancelled: n.cancelled, repeat: n.repeat, repeatRule: n.repeatRule, slotDate: n.slotDate, repeatIndex: n.repeatIndex, repeatChanges: n.repeatChanges, nextId: n.nextId, createdBy: n.createdBy })
    .from(n)
    .where(and(eq(n.findingDate, false), gte(n.startsAt, from), inArray(n.night, kinds)))
    .orderBy(asc(n.startsAt));
  return rows.map((r) => ({
    id: r.id,
    night: r.night,
    title: r.title || NIGHT_NAMES[r.night],
    // A name the group's template made, so the dates it repeats on are named for their own day
    template: r.title && titleGame(r.title, NIGHT_TITLES[r.night], dateOf(r.startsAt)) !== null ? NIGHT_TITLES[r.night] : null,
    date: dateOf(r.startsAt),
    time: r.startsAt.toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
    fromPlays: r.createdBy === null,
    cancelled: r.cancelled,
    rule: ruleOf(r),
    slot: r.slotDate,
    repeatIndex: r.repeatIndex ?? 1,
    repeatChanges: r.repeatChanges ?? {},
    nextId: r.nextId,
  }));
}

const dateOf = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

/** The days after `date` that a kind of night already has an event on, with each one's id: a repeat that lands on one carries on as it */
export async function laterEventDays(night: Night, date: string): Promise<Record<string, number>> {
  const n = schema.gameNight;
  const rows = await db
    .select({ id: n.id, date: n.date })
    .from(n)
    .where(and(eq(n.night, night), eq(n.cancelled, false), eq(n.findingDate, false), sql`${n.date} > ${date}`));
  return Object.fromEntries(rows.flatMap((r) => (r.date ? [[r.date, r.id] as const] : [])));
}

export type NightSummary = { id: number; title: string; startsAt: string };

/** Each night by its kind and date ("core:2026-10-18"), for linking plays to their night */
export async function getNightsByDate(keys: { night: Night; date: string }[]) {
  if (keys.length === 0) return new Map<string, NightSummary>();
  const rows = await db
    .select({ id: schema.gameNight.id, night: schema.gameNight.night, date: schema.gameNight.date, title: schema.gameNight.title, startsAt: schema.gameNight.startsAt })
    .from(schema.gameNight)
    .where(or(...keys.map((k) => and(eq(schema.gameNight.night, k.night), eq(schema.gameNight.date, k.date)))));
  return new Map(rows.map((r) => [`${r.night}:${r.date}`, { id: r.id, title: r.title, startsAt: r.startsAt.toISOString() }]));
}

/**
 * A fingerprint of everything a night's page (or Events, with no id) shows that can change
 * elsewhere: the night, answers, games, votes and prep, what's been played on a night's page (so
 * a game ticked off at the table shows for everyone), and on Events the polls to find a date.
 * Open pages compare it every few seconds and refresh when it moves, so a change made in
 * Discord shows up without a reload.
 */
export async function nightsVersion(nightId?: number) {
  const only = (col: unknown) => (nightId ? sql`where ${col} = ${nightId}` : sql``);
  const n = schema.gameNight;
  const [row] = await db.all<{ v: string }>(sql`
    select
      (select coalesce(max(${n.updatedAt}), 0) || ':' || count(*) from ${n} ${only(n.id)}) || '|' ||
      (select coalesce(max(responded_at), 0) || ':' || count(*) || ':' || coalesce(sum(guests), 0) from night_rsvp ${only(sql`game_night_id`)}) || '|' ||
      (select coalesce(max(updated_at), 0) || ':' || count(*) || ':' || coalesce(sum(chosen), 0) from game_plan ${only(sql`game_night_id`)}) || '|' ||
      (select count(*) from plan_vote v join game_plan p on p.id = v.plan_id ${only(sql`p.game_night_id`)}) || '|' ||
      (select count(*) from plan_ready r join game_plan p on p.id = r.plan_id ${only(sql`p.game_night_id`)}) || '|' ||
      (select coalesce(max(t.updated_at), 0) || ':' || count(*) || ':' || (select count(*) || ':' || coalesce(max(sat_at), 0) from table_seat s join event_table u on u.id = s.table_id ${only(sql`u.game_night_id`)}) from event_table t ${only(sql`t.game_night_id`)}) ||
      ${nightId ? sql`'|' || (select coalesce(max(updated_at), 0) || ':' || count(*) from date_poll where game_night_id = ${nightId}) || ':' || (select count(*) || ':' || coalesce(max(o.fell_through_at), 0) from date_poll_option o join date_poll d on d.id = o.poll_id where d.game_night_id = ${nightId})` : sql``}${nightId ? sql` || '|' || (select coalesce(max(p.updated_at), 0) || ':' || count(*) || ':' || coalesce(sum(p.position), 0) || ':' || (select count(*) from play_player pp join play q on q.id = pp.play_id join ${n} m on q.night = m.night and q.played_on = m.date where m.id = ${nightId}) from play p join ${n} g on p.night = g.night and p.played_on = g.date where g.id = ${nightId})` : sql`'|' || (select coalesce(max(updated_at), 0) || ':' || count(*) from date_poll) || ':' || (select count(*) || ':' || coalesce(max(fell_through_at), 0) from date_poll_option) || ':' || (select count(*) from date_poll_vote)`} as v
  `);
  return row?.v ?? "";
}
