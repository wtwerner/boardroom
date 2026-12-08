import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { NIGHT_TITLES, TIME_ZONE } from "@/config";
import { db, schema } from "@/db";
import type { Night, Repeat, RsvpStatus } from "@/db/enums";
import { fillTitle, retitle, titleGame } from "./night-title";
import { type RepeatChanges, type RepeatRule, changesAfter, legacyOf, ruleOf, slotsAfter } from "./repeat";
import { zonedToUtc } from "./nights";
import { matchByName } from "./players";
import { getKnownPlayers, nightGraceMs } from "./events";
import { fillSeats, nextAnswer } from "./rsvp";

/**
 * Writes for the nights Boardroom runs, shared by the site's actions and the Discord handlers
 * so a night made or answered in either place ends up the same. Errors are plain sentences,
 * shown to people as they are.
 */

/** A night, as stored */
export async function ownNight(id: number) {
  const n = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, id) });
  if (!n) throw new Error("That's gone: it was deleted.");
  return n;
}

export type NightFields = {
  night: Night;
  title: string;
  startsAt: Date;
  location: string | null;
  /** Seats; null for no limit */
  capacity?: number | null;
  /** It repeats; null when it doesn't. The older kind, kept in step with the rule */
  repeat?: Repeat | null;
  repeatRule?: RepeatRule | null;
  /** Its place in its series when it isn't on it, its number in it, and the series' changes ahead */
  slotDate?: string | null;
  repeatIndex?: number | null;
  repeatChanges?: RepeatChanges | null;
};

const dateOf = (at: Date) => at.toLocaleDateString("en-CA", { timeZone: TIME_ZONE });

/**
 * A new night. Whoever made it answers on its post like everyone else: making a night for the
 * group doesn't always mean going. Its post goes up after (night-post.ts).
 */
export async function createNight(fields: NightFields, createdBy: string | null) {
  const [row] = await db
    .insert(schema.gameNight)
    .values({ ...fields, location: fields.location || null, date: dateOf(fields.startsAt), createdBy })
    .returning();
  return row;
}

const timeOf = (at: Date) => at.toLocaleTimeString("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** A series' skips and moves, without the ones up to `slot`, which are done with */

/**
 * The next of each repeating event that's over (ended, or past its grace), canceled or not, so a
 * week off doesn't stop it. It follows the series, not this event: from this one's place in it
 * (where it would have been before it was moved), by its rule, past the dates someone skipped, on
 * the date and time someone moved it to, and not once the series has ended. Same kind, place and
 * seats. A name the group's template made follows the new date; one typed in stays. An event
 * already on that date (someone made it by hand) carries the series on instead, so there are never
 * two. Each is claimed before it's made, so two ticks at once make one. Returns the events made, for
 * their posts and emails.
 */
export async function makeNextEvents(now = new Date()) {
  const n = schema.gameNight;
  const due = await db
    .select()
    .from(n)
    .where(and(or(isNotNull(n.repeatRule), isNotNull(n.repeat)), isNull(n.nextId), eq(n.findingDate, false), or(isNotNull(n.endedAt), lt(n.startsAt, new Date(now.getTime() - nightGraceMs())))));
  const made: { id: number; createdBy: string | null }[] = [];
  for (const row of due) {
    // Claimed first; one whose series has ended keeps the claim, so it's never looked at again
    const [claimed] = await db.update(n).set({ nextId: -1 }).where(and(eq(n.id, row.id), isNull(n.nextId))).returning({ id: n.id });
    const rule = ruleOf(row);
    if (!claimed || !rule) continue;
    const slot = row.slotDate ?? dateOf(row.startsAt);
    // The first one still to come that wasn't skipped (more than one, if the tick was down a while)
    const next = slotsAfter(rule, { slot, index: row.repeatIndex ?? 1, time: timeOf(row.startsAt) }, row.repeatChanges ?? {}, { max: 1000 }).find(
      (s) => !s.skipped && zonedToUtc(s.date, s.time, TIME_ZONE).getTime() >= now.getTime(),
    );
    if (!next) continue;
    // A moved one keeps the series' time for the ones after it
    const seriesRule = next.moved && !rule.time ? { ...rule, time: timeOf(row.startsAt) } : rule;
    const series = { repeatRule: seriesRule, repeat: legacyOf(rule, next.slot), repeatIndex: next.index, slotDate: next.moved ? next.slot : null, repeatChanges: changesAfter(row.repeatChanges, next.slot) };
    const there = await db.query.gameNight.findFirst({ where: and(eq(n.night, row.night), eq(n.date, next.date), eq(n.cancelled, false), eq(n.findingDate, false)) });
    if (there) {
      if (!ruleOf(there)) await db.update(n).set(series).where(eq(n.id, there.id));
      await db.update(n).set({ nextId: there.id }).where(eq(n.id, row.id));
      continue;
    }
    const template = NIGHT_TITLES[row.night];
    const title = row.date && titleGame(row.title, template, row.date) !== null ? fillTitle(template, next.date, null) : row.title;
    const made1 = await createNight(
      { night: row.night, title, startsAt: zonedToUtc(next.date, next.time, TIME_ZONE), location: row.location, capacity: row.capacity, ...series },
      // Whoever made the first one made this one, so its time shows and they can change it
      row.createdBy,
    );
    await db.update(n).set({ nextId: made1.id }).where(eq(n.id, row.id));
    made.push({ id: made1.id, createdBy: row.createdBy });
  }
  return made;
}

/** The latest night of a kind someone made with a date, whose time and place a new one starts with */
export async function lastMadeNight(night: Night) {
  const n = schema.gameNight;
  return db.query.gameNight.findFirst({
    where: and(eq(n.night, night), eq(n.cancelled, false), eq(n.findingDate, false), isNotNull(n.createdBy)),
    orderBy: desc(n.startsAt),
    columns: { startsAt: true, location: true },
  });
}

const isPast = (n: { startsAt: Date }) => n.startsAt.getTime() < Date.now() - nightGraceMs();

/** Change a night's details. Returns how it was, so the thread can be told what moved. */
export async function editNight(id: number, fields: Partial<NightFields>) {
  const n = await ownNight(id);
  if (n.cancelled) throw new Error("That was canceled.");
  // Its date's set from its poll (poll-store.ts), so only its other details change here
  if (n.findingDate && fields.startsAt) throw new Error("Its date isn't set yet. Set it from the dates on offer, or suggest another.");
  const next = {
    ...fields,
    // A night that moves gets its reminder and morning-after nudge again, for the new time
    ...(fields.startsAt ? { date: dateOf(fields.startsAt) } : {}),
    ...(fields.startsAt && fields.startsAt.getTime() !== n.startsAt.getTime() ? { remindedAt: null, logNudgedAt: null } : {}),
    ...(fields.location !== undefined ? { location: fields.location || null } : {}),
  };
  await db.transaction(async (tx) => {
    await tx.update(schema.gameNight).set(next).where(eq(schema.gameNight.id, n.id));
    // Its games follow it, so a play on the new kind of night still completes them
    if (fields.night && fields.night !== n.night) await tx.update(schema.gamePlan).set({ night: fields.night }).where(eq(schema.gamePlan.gameNightId, n.id));
  });
  return n;
}

/**
 * A night named by the group's template follows the game locked in for it ("10/29 Game Night —
 * TBD" becomes "10/29 Game Night — Root", and back to TBD when it's unlocked). A title named
 * by hand stays. Returns whether it changed.
 */
export async function titleForGame(nightId: number) {
  const n = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, nightId), columns: { title: true, startsAt: true, night: true, findingDate: true } });
  // Without a date, the template has nothing to make a title from yet
  if (!n || n.findingDate) return false;
  const [chosen] = await db
    .select({ name: schema.game.name })
    .from(schema.gamePlan)
    .innerJoin(schema.game, eq(schema.game.id, schema.gamePlan.gameId))
    .where(and(eq(schema.gamePlan.gameNightId, nightId), eq(schema.gamePlan.chosen, true)));
  const title = retitle(n.title, NIGHT_TITLES[n.night], dateOf(n.startsAt), chosen?.name ?? null);
  if (title === n.title) return false;
  await db.update(schema.gameNight).set({ title }).where(eq(schema.gameNight.id, nightId));
  return true;
}

/**
 * Who's waiting for a seat at a night with a seat limit, by player: taken before a change that
 * could open one (an answer, the seats, the others counted by hand), so whoever got one can be
 * told (night-post.ts)
 */
export async function waitingFor(nightId: number) {
  const n = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, nightId), columns: { capacity: true, guests: true } });
  if (!n?.capacity) return [];
  const going = await db
    .select({ playerId: schema.nightRsvp.playerId, guests: schema.nightRsvp.guests })
    .from(schema.nightRsvp)
    .where(and(eq(schema.nightRsvp.gameNightId, nightId), eq(schema.nightRsvp.status, "going")))
    .orderBy(schema.nightRsvp.respondedAt);
  return fillSeats(going, n.capacity, n.guests).waitlist.map((a) => a.playerId);
}

/** Called off: it stays (so its post can say so) but leaves the list of nights */
export async function cancelNight(id: number) {
  const n = await ownNight(id);
  await db.update(schema.gameNight).set({ cancelled: true }).where(eq(schema.gameNight.id, n.id));
  return n;
}

/** Back on after being canceled, with everyone's answers as they were. One still finding its date reopens its poll instead */
export async function reopenNight(id: number) {
  const n = await ownNight(id);
  if (!n.cancelled) throw new Error("It isn't canceled.");
  if (n.findingDate) throw new Error("Reopen its date poll instead.");
  if (isPast(n)) throw new Error("That's been and gone.");
  await db.update(schema.gameNight).set({ cancelled: false }).where(eq(schema.gameNight.id, n.id));
  return n;
}

/** Gone entirely, with the games planned for it. Returns it, so its post can be taken down too. */
export async function deleteNight(id: number) {
  const n = await ownNight(id);
  await db.transaction(async (tx) => {
    const plans = tx.select({ id: schema.gamePlan.id }).from(schema.gamePlan).where(eq(schema.gamePlan.gameNightId, n.id));
    await tx.delete(schema.planVote).where(inArray(schema.planVote.planId, plans));
    await tx.delete(schema.planReady).where(inArray(schema.planReady.planId, plans));
    await tx.delete(schema.gamePlan).where(eq(schema.gamePlan.gameNightId, n.id));
    await tx.delete(schema.nightRsvp).where(eq(schema.nightRsvp.gameNightId, n.id));
    // Its dates and their answers go with its poll
    await tx.delete(schema.datePoll).where(eq(schema.datePoll.gameNightId, n.id));
    await tx.delete(schema.gameNight).where(eq(schema.gameNight.id, n.id));
  });
  return n;
}

/**
 * Takes someone off upcoming nights, for an admin moving them down (the core group's nights) or
 * off the site (every night): their answers, the dates they said work, their votes and prep, and
 * off the site, the games they said they'd bring or were asked to. Nights that have started keep
 * everything: they're history, or they're there tonight. Returns each night changed, with who was
 * waiting for a seat before, for its post.
 */
export async function leaveNights(userId: string, { offSite }: { offSite: boolean }) {
  const nights: Night[] = offSite ? ["core", "casual"] : ["core"];
  const n = schema.gameNight;
  const [players, upcoming] = await Promise.all([
    db.select({ id: schema.player.id }).from(schema.player).where(eq(schema.player.userId, userId)),
    db.select({ id: n.id, startsAt: n.startsAt, findingDate: n.findingDate }).from(n).where(and(inArray(n.night, nights), eq(n.cancelled, false))),
  ]);
  const playerIds = players.map((p) => p.id);
  const changed: { nightId: number; waiting: number[] }[] = [];
  const now = Date.now();
  for (const night of upcoming.filter((x) => x.findingDate || x.startsAt.getTime() > now)) {
    const waiting = await waitingFor(night.id);
    const plans = db.select({ id: schema.gamePlan.id }).from(schema.gamePlan).where(eq(schema.gamePlan.gameNightId, night.id));
    const options = db
      .select({ id: schema.datePollOption.id })
      .from(schema.datePollOption)
      .innerJoin(schema.datePoll, eq(schema.datePoll.id, schema.datePollOption.pollId))
      .where(eq(schema.datePoll.gameNightId, night.id));
    const removed = await db.transaction(async (tx) => {
      const counts: unknown[][] = [];
      if (playerIds.length) {
        counts.push(await tx.delete(schema.nightRsvp).where(and(eq(schema.nightRsvp.gameNightId, night.id), inArray(schema.nightRsvp.playerId, playerIds))).returning());
        counts.push(await tx.delete(schema.datePollVote).where(and(inArray(schema.datePollVote.optionId, options), inArray(schema.datePollVote.playerId, playerIds))).returning());
      }
      counts.push(await tx.delete(schema.planVote).where(and(inArray(schema.planVote.planId, plans), eq(schema.planVote.userId, userId))).returning());
      counts.push(await tx.delete(schema.planReady).where(and(inArray(schema.planReady.planId, plans), eq(schema.planReady.userId, userId))).returning());
      // Off the site: a game they'd bring isn't coming, and nobody's waiting on their answer
      if (offSite) {
        const theirs = await tx
          .select({ id: schema.gamePlan.id })
          .from(schema.gamePlan)
          .where(and(eq(schema.gamePlan.gameNightId, night.id), or(eq(schema.gamePlan.bringerId, userId), eq(schema.gamePlan.askedId, userId))));
        if (theirs.length) {
          const ids = theirs.map((t) => t.id);
          await tx.delete(schema.planVote).where(inArray(schema.planVote.planId, ids));
          await tx.delete(schema.planReady).where(inArray(schema.planReady.planId, ids));
          await tx.delete(schema.gamePlan).where(inArray(schema.gamePlan.id, ids));
          counts.push(theirs);
        }
      }
      return counts.some((c) => c.length);
    });
    if (removed) changed.push({ nightId: night.id, waiting });
  }
  return changed;
}

/**
 * Someone's answer for a night, or none (`status` null) to take it back. Guests are kept
 * when only the status changes.
 */
export async function setRsvp(input: { nightId: number; playerId: number; status: RsvpStatus | null; guests?: number; via: "site" | "discord" }) {
  const n = await ownNight(input.nightId);
  if (n.cancelled) throw new Error("That was canceled.");
  if (n.findingDate) throw new Error("Its date isn't set yet. Say which dates work instead.");
  if (isPast(n)) throw new Error("That's been and gone.");
  const key = and(eq(schema.nightRsvp.gameNightId, n.id), eq(schema.nightRsvp.playerId, input.playerId));
  // Not going anymore: they get up from the event's tables, and a table they ran has no host
  if (input.status !== "going") {
    const tables = db.select({ id: schema.eventTable.id }).from(schema.eventTable).where(eq(schema.eventTable.gameNightId, n.id));
    await db.delete(schema.tableSeat).where(and(eq(schema.tableSeat.playerId, input.playerId), inArray(schema.tableSeat.tableId, tables)));
    await db.update(schema.eventTable).set({ hostId: null }).where(and(eq(schema.eventTable.gameNightId, n.id), eq(schema.eventTable.hostId, input.playerId)));
  }
  if (!input.status) {
    await db.delete(schema.nightRsvp).where(key);
    return n;
  }
  const current = await db.query.nightRsvp.findFirst({ where: key });
  const answer = nextAnswer(current ?? null, input.status, input.guests);
  // Only a change of status moves someone in the list; adding a guest doesn't
  const respondedAt = current && current.status === answer.status ? current.respondedAt : new Date();
  await db
    .insert(schema.nightRsvp)
    .values({ gameNightId: n.id, playerId: input.playerId, ...answer, via: input.via, respondedAt })
    .onConflictDoUpdate({ target: [schema.nightRsvp.gameNightId, schema.nightRsvp.playerId], set: { ...answer, via: input.via, respondedAt } });
  return n;
}

/**
 * The player for someone using the bot: by their Discord id, a member's account with that id,
 * or someone named on the site before they were in Discord (a player with that name and no
 * Discord or account yet), or else a new player with the name the server shows for them. Like
 * the play import does for @-mentions, so their answers and their plays are the same person.
 */
/**
 * Someone asked to bring a game answers: yes puts it under their name, no takes it off the list.
 * Null when the ask isn't theirs to answer anymore (someone else is bringing it, or it's gone).
 */
export async function answerBringAsk(planId: number, userId: string, yes: boolean) {
  const [plan] = await db
    .select({ askedId: schema.gamePlan.askedId, nightId: schema.gamePlan.gameNightId, game: schema.game.name, night: schema.gameNight.title })
    .from(schema.gamePlan)
    .innerJoin(schema.game, eq(schema.game.id, schema.gamePlan.gameId))
    .innerJoin(schema.gameNight, eq(schema.gameNight.id, schema.gamePlan.gameNightId))
    .where(eq(schema.gamePlan.id, planId));
  if (!plan || plan.askedId !== userId) return null;
  if (yes) {
    await db.update(schema.gamePlan).set({ bringerId: userId, askedId: null }).where(eq(schema.gamePlan.id, planId));
  } else {
    await db.transaction(async (tx) => {
      await tx.delete(schema.planVote).where(eq(schema.planVote.planId, planId));
      await tx.delete(schema.planReady).where(eq(schema.planReady.planId, planId));
      await tx.delete(schema.gamePlan).where(eq(schema.gamePlan.id, planId));
    });
  }
  return { nightId: plan.nightId!, game: plan.game, night: plan.night };
}

export async function playerForDiscordUser(discordId: string, name: string) {
  const byDiscord = await db.query.player.findFirst({ where: eq(schema.player.discordId, discordId) });
  if (byDiscord) return byDiscord;
  const member = await db.query.user.findFirst({ where: eq(schema.user.discordId, discordId), columns: { id: true } });
  if (member) {
    const own = await db.query.player.findFirst({ where: eq(schema.player.userId, member.id) });
    if (own) {
      await db.update(schema.player).set({ discordId }).where(eq(schema.player.id, own.id));
      return { ...own, discordId };
    }
  }
  const unclaimed = await db.select().from(schema.player).where(and(isNull(schema.player.discordId), isNull(schema.player.userId)));
  // Only the one player with their name: of two, either could be them
  const named = matchByName(unclaimed, name);
  if (named && "player" in named) {
    const claimed = { discordId, userId: member?.id ?? null };
    await db.update(schema.player).set(claimed).where(eq(schema.player.id, named.player.id));
    return { ...named.player, ...claimed };
  }
  const [created] = await db.insert(schema.player).values({ name: name.trim().slice(0, 40) || "Someone", discordId, userId: member?.id ?? null }).returning();
  return created;
}

/**
 * Someone named on the site, who may not be in Discord or have an account yet: the one player
 * with that name or alias (a member's account name counts too), or a new one. `isNew` when
 * whoever named them said it's someone new, though a player has the name already. Signing in,
 * the bot's buttons and the play import all find them by name later.
 */
export async function playerNamed(rawName: string, opts: { isNew?: boolean } = {}) {
  const name = rawName.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) throw new Error("Give their name.");
  if (!opts.isNew) {
    const match = matchByName(await getKnownPlayers(), name);
    if (match && "ambiguous" in match) throw new Error(`${match.ambiguous.length} players are called ${name}. Pick which one from the list on the site.`);
    if (match) return match.player.id;
  }
  const [created] = await db.insert(schema.player).values({ name }).returning({ id: schema.player.id });
  return created.id;
}

/** The signed-in member's player, made if they somehow have none */
export async function playerForUser(user: { id: string; name: string; playerId: number | null }) {
  if (user.playerId) return user.playerId;
  const existing = await db.query.player.findFirst({ where: eq(schema.player.userId, user.id), columns: { id: true } });
  if (existing) return existing.id;
  const [created] = await db.insert(schema.player).values({ name: user.name, userId: user.id }).returning({ id: schema.player.id });
  return created.id;
}
