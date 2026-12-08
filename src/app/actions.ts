"use server";

import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { refresh, updateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { AUTH_SECRET, CASUAL_NIGHT, DEMO, DISCORD_BOT, GROUP_NIGHTS, NIGHT_NAMES, SETTINGS, SITE_NAME, SITE_URL, TABLES, TIME_ZONE, TRACK_WINS } from "@/config";
import { db, schema } from "@/db";
import { ACCESS, type Access, DATE_ANSWERS, MEEPLE_COLORS, MUST_PLAY_LIMIT, NIGHTS, type Night, OUTCOMES, type Outcome, POLL_MAX_DATES, RSVP_STATUSES, type RsvpStatus, SENTIMENTS, TIERS, type Tier } from "@/db/enums";
import { fetchGameDetails, hasBggToken, searchGames } from "@/lib/bgg";
import { canPostToDiscord, discordCode, getServerMember, giveMemberRole, hasInteractions, hasMemberRole, listGuildMembers, registerCommands, sendDirectMessage, takeMemberRole } from "@/lib/discord";
import type { ParsedPlayer } from "@/lib/play-parser";
import { isSyncOrigin } from "@/lib/calendar";
import { feedTokenFor, replaceFeedToken } from "@/lib/calendar-store";
import { addToLog, playOrder, refreshLogPost } from "@/lib/log-post";
import { moveIn } from "@/lib/nights";
import { refreshCatalog } from "@/lib/catalog";
import { type SeatNight, getGameTiers, getPlayerNights } from "@/lib/queries";
import { loadNight, nightsVersion } from "@/lib/events";
import { MAX_NOTE, MAX_SEATS, clashesWith } from "@/lib/tables";
import { MAX_TABLES } from "@/lib/split-tables";
import { replaceTier } from "@/lib/tier";
import { type CurrentUser, PREVIEW_COOKIE, requireAdmin, requireMember, requireUser, seesNight } from "@/lib/session";
import { SETTING_KEYS, type SettingKey, checkSettings } from "@/lib/settings";
import { SETTINGS_TAG, readMailServer, saveMailServer, saveSettings } from "@/lib/settings-store";
import { MAIL_SERVER_FIELDS, type MailServerField, type StoredMailServer, checkMailServer, resolveMail, savedServer, seal } from "@/lib/mail-server";
import { emailReady, tryMailServer } from "@/lib/email";
import { buildEmail, mailServerTest } from "@/lib/email-message";
import { nightWhen, zonedToUtc } from "@/lib/nights";
import { changeSlot, cleanRule, legacyOf, ruleOf, seriesOnEdit, slotsAfter } from "@/lib/repeat";
import { inSentence } from "@/lib/text";
import { normalizeQuery } from "@/lib/shelf-filter";
import { answerBringAsk as saveBringAnswer, cancelNight, reopenNight as saveReopenedNight, createNight, deleteNight as removeNight, editNight, leaveNights, ownNight, playerForDiscordUser, playerForUser, playerNamed, setRsvp as saveRsvp, titleForGame, waitingFor } from "@/lib/night-store";
import { playerLinkedLater, removePost, syncNightPostLater } from "@/lib/night-post";
import { canWelcome, welcomeCandidate, welcomeName, welcomeToGroup as welcome } from "@/lib/welcome";
import { accessChangeRefusal } from "@/lib/access";
import { changeEmail, closeInvite as saveInviteClosed, makeInvite as saveInvite, makePasswordLink as savePasswordLink, sendConfirmation as emailConfirmation } from "@/lib/account-store";
import { EmailInput, isPlaceholderEmail } from "@/lib/join";
import { canEmailAny, emailBeforeDelete, emailBringAsk, emailMadeMember } from "@/lib/event-email";
import { addPollDate, createPoll, dateFellThrough as saveFellThrough, loadPoll, noDatesWork as saveNoDates, nudgeWaiting, ownPoll, setDecideBy, reopenPoll as saveReopened, setDateAnswer as saveDateAnswer, setPollDate as saveDate } from "@/lib/poll-store";
import { announceDateSetLater, announceFellThroughLater, answeredLater, nudgeLater } from "@/lib/poll-post";
import { escape } from "@/lib/discord-components";
import { welcomeSummary } from "@/lib/welcome-message";
import { bringAskDm } from "@/lib/bring-message";
import {
  ensureGame,
  findSamePlay,
  importCollectionCsv,
  rememberDeletedDiscordPlays,
  replacePlay,
  setResult,
  savePlay,
  syncBgaGames,
  syncDiscordPlays,
  syncUserCollection,
  refreshStaleGameDetails,
  upsertGameDetails,
} from "@/lib/sync";

export type ActionResult =
  | { ok: true; message?: string; /** Players it made (someone new on the log form) */ playerIds?: number[]; /** A link it made, shown this once */ link?: string }
  | { ok: false; error: string; duplicate?: boolean };

/**
 * Errors we raise ourselves have readable messages. Anything else (a database or
 * library error) can be long and full of internals, so it's logged for the server
 * logs and people get a plain message instead.
 */
const fail = (err: unknown): ActionResult => {
  const message = err instanceof Error ? err.message : "";
  const internal = !message || message.startsWith("Failed query") || message.length > 200 || /SQLITE_|constraint/i.test(message);
  if (internal) console.error("Action failed", err);
  return { ok: false, error: internal ? "Something went wrong saving that. Try again in a minute." : message };
};

// ---------------------------------------------------------------------------
// Opinions & rankings
// ---------------------------------------------------------------------------

const OpinionPatch = z.object({
  sentiment: z.enum(SENTIMENTS).nullable().optional(),
  wantToPlay: z.boolean().optional(),
  mustPlay: z.boolean().optional(),
  playOnline: z.boolean().optional(),
});

export async function setOpinion(gameId: number, patch: z.infer<typeof OpinionPatch>): Promise<ActionResult> {
  const me = await requireUser();
  const parsed = OpinionPatch.parse(patch);
  // Turning a vote on starts its clock: only a play from then on clears it
  const values = {
    ...parsed,
    ...(parsed.wantToPlay !== undefined && { wantToPlaySince: parsed.wantToPlay ? new Date() : null }),
    ...(parsed.mustPlay !== undefined && { mustPlaySince: parsed.mustPlay ? new Date() : null }),
  };
  if (values.mustPlay) {
    const [held] = await db
      .select({ n: sql<number>`count(*)` })
      .from(schema.opinion)
      .where(and(eq(schema.opinion.userId, me.id), eq(schema.opinion.mustPlay, true), sql`${schema.opinion.gameId} != ${gameId}`));
    if (held.n >= MUST_PLAY_LIMIT) {
      return { ok: false, error: `You've used all ${MUST_PLAY_LIMIT} must-play votes. Take one back first.` };
    }
  }
  await db
    .insert(schema.opinion)
    .values({ userId: me.id, gameId, ...values })
    .onConflictDoUpdate({ target: [schema.opinion.userId, schema.opinion.gameId], set: values });
  refresh();
  return { ok: true };
}

/** "I haven't played it", from Quick rate: it won't be asked about again. `undo` takes that back. */
export async function setNotPlayed(gameId: number, notPlayed: boolean): Promise<ActionResult> {
  const me = await requireUser();
  const id = z.number().int().positive().parse(gameId);
  if (notPlayed) await db.insert(schema.notPlayed).values({ userId: me.id, gameId: id }).onConflictDoNothing();
  else await db.delete(schema.notPlayed).where(and(eq(schema.notPlayed.userId, me.id), eq(schema.notPlayed.gameId, id)));
  return { ok: true };
}

/** Save a member's ranking of one tier's games; their other list stays as it is. */
const BggPicks = z.array(z.object({ gameId: z.number().int(), sentiment: z.enum(SENTIMENTS) })).max(2000);
type BggPicks = z.infer<typeof BggPicks>;

/**
 * Rate the games I picked faces for on Review BGG suggestions (each starts as what my BGG rating
 * suggests, bgg-ratings.ts). Only games still unrated here are rated, so a face picked in another
 * tab stays. `rated` is what changed, for Undo.
 */
export async function acceptBggSuggestions(picks: BggPicks): Promise<ActionResult & { rated?: BggPicks }> {
  const me = await requireUser();
  const rows = BggPicks.parse(picks).map((p) => ({ userId: me.id, ...p }));
  const rated = rows.length
    ? await db
        .insert(schema.opinion)
        .values(rows)
        .onConflictDoUpdate({ target: [schema.opinion.userId, schema.opinion.gameId], set: { sentiment: sql`excluded.sentiment` }, setWhere: isNull(schema.opinion.sentiment) })
        .returning({ gameId: schema.opinion.gameId, sentiment: schema.opinion.sentiment })
    : [];
  refresh();
  return { ok: true, rated: rated.flatMap((r) => (r.sentiment ? [{ gameId: r.gameId, sentiment: r.sentiment }] : [])) };
}

/** Undo for acceptBggSuggestions: unrates those games, unless I've changed one since */
export async function undoBggSuggestions(picks: BggPicks): Promise<ActionResult> {
  const me = await requireUser();
  const parsed = BggPicks.parse(picks);
  // One update per face rather than per game
  await db.transaction(async (tx) => {
    for (const sentiment of SENTIMENTS) {
      const ids = parsed.filter((p) => p.sentiment === sentiment).map((p) => p.gameId);
      if (!ids.length) continue;
      await tx
        .update(schema.opinion)
        .set({ sentiment: null })
        .where(and(eq(schema.opinion.userId, me.id), inArray(schema.opinion.gameId, ids), eq(schema.opinion.sentiment, sentiment)));
    }
  });
  refresh();
  return { ok: true };
}

export async function saveRanking(tier: Tier, gameIds: number[]) {
  const me = await requireUser();
  z.enum(TIERS).parse(tier);
  const ordered = z.array(z.number().int()).max(500).parse([...new Set(gameIds)]);
  const current = (
    await db.select({ gameId: schema.ranking.gameId }).from(schema.ranking).where(eq(schema.ranking.userId, me.id)).orderBy(schema.ranking.position)
  ).map((r) => r.gameId);
  const tiers = await getGameTiers([...new Set([...current, ...ordered])]);
  const inTier = (id: number) => tiers.get(id) === tier;
  // A game that moved to the other tier while this page was open stays where it was
  const ids = replaceTier(current, inTier, ordered.filter(inTier));
  await db.transaction(async (tx) => {
    await tx.delete(schema.ranking).where(eq(schema.ranking.userId, me.id));
    if (ids.length) {
      await tx.insert(schema.ranking).values(ids.map((gameId, position) => ({ userId: me.id, gameId, position })));
    }
  });
  refresh();
}

/** Rank a game with the other tier's games, or (null) let its BGG weight decide again. */
export async function setGameTier(gameId: number, tier: Tier | null): Promise<ActionResult> {
  await requireMember();
  const value = z.enum(TIERS).nullable().parse(tier);
  await db.update(schema.game).set({ tier: value }).where(eq(schema.game.id, gameId));
  refresh();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Plays
// ---------------------------------------------------------------------------

type NightGame = { gameId: number; gameName: string };

/** The log/edit play form, checked. Returns null if something required is missing. */
function readPlayForm(form: FormData) {
  // Each game arrives as its BGG id, whether picked from the list or pasted as a link
  const gameIds = [...new Set(form.getAll("game").map(Number))].filter((id) => Number.isInteger(id) && id > 0).slice(0, 10);
  const playedOn = String(form.get("playedOn") ?? "");
  const playerIds = form.getAll("players").map(Number);
  const names = (field: string) => [...new Set(form.getAll(field).map((g) => String(g).trim().replace(/\s+/g, " ").slice(0, 40)).filter(Boolean))];
  // Guests are matched by name; new guests were said to be someone new though a player has their name
  const guests = names("guests");
  const newGuests = names("newGuests");
  if (gameIds.length === 0 || !/^\d{4}-\d{2}-\d{2}$/.test(playedOn) || playerIds.length + guests.length + newGuests.length === 0) return null;
  return {
    gameIds,
    playedOn,
    night: (form.get("night") === "casual" ? "casual" : "core") as Night,
    playerIds,
    guests,
    newGuests,
    location: String(form.get("location") ?? "").trim() || undefined,
    notes: String(form.get("notes") ?? "").trim() || undefined,
    ...readResult(form, gameIds.length),
  };
}

/**
 * Who won, from the form: `outcome` (won, lost, none, or unknown to clear it) and a `winner` for
 * each, "p:<player id>" or "g:<name>" for someone typed in. Only for one game, and only while the
 * group tracks it; otherwise it isn't said, and an edited play keeps the result it had.
 */
function readResult(form: FormData, games: number): { outcome?: Outcome | null; winners: Set<string> } {
  const raw = form.get("outcome");
  if (!TRACK_WINS || games !== 1 || typeof raw !== "string") return { winners: new Set() };
  const outcome = (OUTCOMES as readonly string[]).includes(raw) ? (raw as Outcome) : null;
  // A typed-in name is cut down as the guests' names are, so it still finds them
  const key = (w: FormDataEntryValue) => {
    const k = String(w).toLowerCase();
    return k.startsWith("g:") ? `g:${k.slice(2).trim().replace(/\s+/g, " ").slice(0, 40)}` : k;
  };
  return { outcome, winners: new Set(outcome === "won" ? form.getAll("winner").map(key) : []) };
}

const MISSING_PLAY_FIELDS = "Pick a game (or find it on BGG), a date, and who played.";

/** The games from the form (fetching any new to us from BGG) and the details they share. */
async function nightFromForm(f: NonNullable<ReturnType<typeof readPlayForm>>) {
  const games: NightGame[] = [];
  for (const id of f.gameIds) {
    const gameId = await ensureGame(id, `BGG #${id}`);
    const [g] = await db.select({ name: schema.game.name }).from(schema.game).where(eq(schema.game.id, gameId));
    games.push({ gameId, gameName: g?.name ?? "Unknown" });
  }
  const players: ParsedPlayer[] = [
    ...(f.playerIds.length ? await db.select().from(schema.player).where(inArray(schema.player.id, f.playerIds)) : []).map((p) => ({
      name: p.name,
      discordId: p.discordId ?? undefined,
      playerId: p.id,
      won: f.winners.has(`p:${p.id}`),
    })),
    ...f.guests.map((name) => ({ name, won: f.winners.has(`g:${name.toLowerCase()}`) })),
  ];
  const shared = { playedOn: f.playedOn, location: f.location, notes: f.notes, players, ...(f.outcome !== undefined ? { outcome: f.outcome } : {}) };
  return { games, shared };
}

/** The night with its new guests made players, once for all its games. Only when it's being saved. */
async function withNewGuests<T extends { players: ParsedPlayer[] }>(shared: T, newGuests: string[], winners = new Set<string>()): Promise<T> {
  if (newGuests.length === 0) return shared;
  const made = await db.insert(schema.player).values(newGuests.map((name) => ({ name }))).returning({ id: schema.player.id, name: schema.player.name });
  return { ...shared, players: [...shared.players, ...made.map((p) => ({ name: p.name, playerId: p.id, won: winners.has(`g:${p.name.toLowerCase()}`) }))] };
}

/** "A", "A and B", "A, B and C" */
const listNames = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * A casual account logs plays on the casual night, and changes or deletes only the ones it
 * logged; the core group's nights and other people's plays are the members'.
 */
function casualMayChange(me: CurrentUser, p: { night: Night; createdBy: string | null }, { own = true } = {}) {
  return me.access === "member" || (p.night === "casual" && (!own || p.createdBy === me.id));
}

/** Log one game, or a whole night of them with the same date, place and people. */
export async function logPlay(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const me = await requireUser();
  const f = readPlayForm(form);
  if (!f) return { ok: false, error: MISSING_PLAY_FIELDS };
  if (!casualMayChange(me, { night: f.night, createdBy: me.id })) return { ok: false, error: "That event is gone." };

  try {
    const { games, shared } = await nightFromForm(f);
    const names = listNames(games.map((g) => g.gameName));

    // Catch plays someone already posted in Discord by hand before logging them twice
    if (form.get("allowDuplicate") !== "1") {
      if (canPostToDiscord()) await syncDiscordPlays().catch((err) => console.error("Pre-log Discord sync failed", err));
      const twins = [];
      for (const g of games) {
        const twin = await findSamePlay(g.gameId, shared.playedOn);
        if (twin) twins.push({ ...g, fromDiscord: twin.source === "discord" });
      }
      if (twins.length) {
        return {
          ok: false,
          duplicate: true,
          error: `${listNames(twins.map((t) => t.gameName))} ${twins.length === 1 ? "is" : "are"} already logged for that day${twins.some((t) => t.fromDiscord) ? " (from Discord)" : ""}.`,
        };
      }
    }

    const seated = await withNewGuests(shared, f.newGuests, f.winners);
    const playIds: number[] = [];
    for (const g of games) {
      const { playId } = await savePlay(
        { ...seated, gameName: g.gameName, bggId: g.gameId },
        { source: "manual", createdBy: me.id, gameId: g.gameId, night: f.night },
      );
      playIds.push(playId);
    }
    // Played at one of the event's tables
    const tableId = Number(form.get("table"));
    if (TABLES && Number.isInteger(tableId) && tableId > 0) {
      const [t] = await db
        .select({ id: schema.eventTable.id })
        .from(schema.eventTable)
        .innerJoin(schema.gameNight, eq(schema.gameNight.id, schema.eventTable.gameNightId))
        .where(and(eq(schema.eventTable.id, tableId), eq(schema.gameNight.night, f.night), eq(schema.gameNight.date, f.playedOn)));
      if (t) await db.update(schema.play).set({ tableId: t.id }).where(inArray(schema.play.id, playIds));
    }

    let posted = "";
    if (form.get("postToDiscord") === "on" && canPostToDiscord(f.night)) {
      try {
        // On the night's log post: added to the one it has, or a new one
        await addToLog(f.night, f.playedOn, playIds);
        posted = " and posted it to Discord";
      } catch (err) {
        console.error("Posting play to Discord failed", err);
        posted = ", but posting to Discord failed";
      }
    }
    refresh();
    const made = seated.players.flatMap((p) => (p.playerId && !f.playerIds.includes(p.playerId) ? [p.playerId] : []));
    return { ok: true, message: `Logged ${names}${posted}.`, playerIds: made };
  } catch (err) {
    return fail(err);
  }
}

/** Correct a logged play. If the app posted it to Discord, the post is rewritten to match. */
export async function updatePlay(playId: number, form: FormData): Promise<ActionResult> {
  const me = await requireUser();
  const existing = await db.query.play.findFirst({ where: eq(schema.play.id, playId) });
  if (!existing) return { ok: false, error: "That play is gone." };
  const f = readPlayForm(form);
  if (!f) return { ok: false, error: MISSING_PLAY_FIELDS };
  // Their own play, staying on the casual night
  if (!casualMayChange(me, existing) || !casualMayChange(me, { night: f.night, createdBy: existing.createdBy })) {
    return { ok: false, error: "You can only change plays you logged." };
  }
  if (f.gameIds.length > 1) return { ok: false, error: "A play is one game. Log the others as new plays." };

  try {
    const { games: [game], shared } = await nightFromForm(f);
    // A play posted in Discord belongs to the night of the channel it's in
    const night = existing.sourceRef ? existing.night : f.night;
    await replacePlay(playId, { ...(await withNewGuests(shared, f.newGuests, f.winners)), gameName: game.gameName, bggId: game.gameId }, game.gameId, night);

    let discord = "";
    if (existing.source === "manual" && existing.sourceRef && canPostToDiscord(night)) {
      try {
        await refreshLogPost(existing.sourceRef.split(":")[0], night);
        discord = " and updated its Discord post";
      } catch (err) {
        console.error("Editing Discord post failed", err);
        discord = ", but updating its Discord post failed";
      }
    }
    refresh();
    return { ok: true, message: `Saved ${game.gameName}${discord}.` };
  } catch (err) {
    return fail(err);
  }
}

export async function deletePlay(id: number) {
  const me = await requireUser();
  if (me.access !== "member") {
    const p = await db.query.play.findFirst({ where: eq(schema.play.id, id), columns: { night: true, createdBy: true } });
    if (!p || !casualMayChange(me, p)) throw new Error("You can only delete plays you logged.");
  }
  const [deleted] = await db.delete(schema.play).where(eq(schema.play.id, id)).returning();
  if (deleted?.source === "discord") await rememberDeletedDiscordPlays([deleted.sourceRef]);
  // Take the play out of the message the app posted for it (or the whole message, if it was the only one)
  if (deleted?.source === "manual" && deleted.sourceRef && canPostToDiscord(deleted.night)) {
    await refreshLogPost(deleted.sourceRef.split(":")[0], deleted.night, deleted.playedOn).catch((err) => console.error("Updating Discord post failed", err));
  }
  refresh();
}

/**
 * Say who won a play (`winners`, player ids, for "won"), that everyone lost, that nobody won, or
 * null to clear it. Its log post in Discord says so too. Anyone logging the night can, like its order.
 */
export async function setPlayResult(id: number, outcome: Outcome | null, winners: number[]): Promise<ActionResult> {
  const me = await requireUser();
  if (!TRACK_WINS) return { ok: false, error: "This group doesn't track who won." };
  const p = await db.query.play.findFirst({ where: eq(schema.play.id, id) });
  if (!p || !casualMayChange(me, p, { own: false })) return { ok: false, error: "That play is gone." };
  const parsed = z.object({ outcome: z.enum(OUTCOMES).nullable(), winners: z.array(z.number().int()).max(100) }).safeParse({ outcome, winners });
  if (!parsed.success) return { ok: false, error: "That doesn't look right." };
  try {
    const changed = await setResult(id, parsed.data.outcome, parsed.data.winners);
    if (changed && p.source === "manual" && p.sourceRef && canPostToDiscord(p.night)) {
      await refreshLogPost(p.sourceRef.split(":")[0], p.night).catch((err) => console.error("Updating Discord post failed", err));
    }
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** Move a play up or down its night's order, and its log post in Discord with it */
export async function movePlay(id: number, by: -1 | 1): Promise<ActionResult> {
  const me = await requireUser();
  const p = await db.query.play.findFirst({ where: eq(schema.play.id, id) });
  if (!p) return { ok: false, error: "That play is gone." };
  // The order is the night's, so anyone logging the casual night can fix it
  if (!casualMayChange(me, p, { own: false })) return { ok: false, error: "That play is gone." };
  try {
    const night = await db
      .select({ id: schema.play.id, source: schema.play.source, sourceRef: schema.play.sourceRef })
      .from(schema.play)
      .where(and(eq(schema.play.night, p.night), eq(schema.play.playedOn, p.playedOn)))
      .orderBy(playOrder);
    const order = moveIn(night, night.findIndex((n) => n.id === id), by);
    if (order === night) return { ok: true };
    // Each takes one of the night's ids as its place, so plays logged later still go last
    const places = night.map((n) => n.id).sort((a, b) => a - b);
    for (const [i, n] of order.entries()) await db.update(schema.play).set({ position: places[i] }).where(eq(schema.play.id, n.id));
    const posts = new Set(night.flatMap((n) => (n.source === "manual" && n.sourceRef ? [n.sourceRef.split(":")[0]] : [])));
    if (posts.size && canPostToDiscord(p.night)) {
      for (const messageId of posts) await refreshLogPost(messageId, p.night).catch((err) => console.error("Updating Discord post failed", err));
    }
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/**
 * That's everything played: the night is over now rather than the morning after, so its page
 * shows what was played and how it went against the plan, and it leaves the nights coming up.
 */
export async function endNight(id: number): Promise<ActionResult> {
  const me = await requireUser();
  // Everyone trying the demo shares its night that's on
  if (DEMO) return { ok: false, error: "The night can't be ended on the demo, so it's still on for the next person." };
  const n = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, id) });
  if (!n || (me.access !== "member" && n.night !== "casual")) return { ok: false, error: "That's gone: it was deleted." };
  if (n.startsAt.getTime() > Date.now()) return { ok: false, error: "It hasn't started yet." };
  await db.update(schema.gameNight).set({ endedAt: new Date() }).where(and(eq(schema.gameNight.id, id), isNull(schema.gameNight.endedAt)));
  refresh();
  return { ok: true };
}

/** Point every unmatched play logged as `gameName` at a BGG game. */
export async function resolveGameName(gameName: string, gameIdOrUrl: string): Promise<ActionResult> {
  await requireMember();
  const id = Number(/(\d+)/.exec(gameIdOrUrl)?.[1]);
  if (!id) return { ok: false, error: "Pick a game or paste a BGG link." };
  try {
    const exists = await db.query.game.findFirst({ where: eq(schema.game.id, id) });
    if (!exists) {
      if (!hasBggToken()) return { ok: false, error: "That game isn't on anyone's shelf yet, and BGG lookups need an API token." };
      await upsertGameDetails(await fetchGameDetails([id]));
    }
    await db
      .update(schema.play)
      .set({ gameId: id, needsReview: false })
      .where(and(eq(schema.play.gameName, gameName), eq(schema.play.needsReview, true)));
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function ignoreGameName(gameName: string) {
  await requireMember();
  const deleted = await db
    .delete(schema.play)
    .where(and(eq(schema.play.gameName, gameName), eq(schema.play.needsReview, true)))
    .returning({ sourceRef: schema.play.sourceRef });
  await rememberDeletedDiscordPlays(deleted.map((d) => d.sourceRef));
  refresh();
}

export async function syncDiscordNow(): Promise<ActionResult> {
  await requireMember();
  try {
    const r = await syncDiscordPlays();
    refresh();
    const parts = [`${r.imported + r.needsReview} new plays`];
    if (r.corrected) parts.push(`${r.corrected} corrected`);
    if (r.needsReview) parts.push(`${r.needsReview} need a game match`);
    return { ok: true, message: parts.join(", ") };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

export async function saveBggUsername(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const me = await requireUser();
  const username = String(form.get("bggUsername") ?? "").trim() || null;
  await db.update(schema.user).set({ bggUsername: username }).where(eq(schema.user.id, me.id));
  if (!username || !hasBggToken()) {
    refresh();
    return { ok: true, message: username ? "Saved. Collections sync once the BGG token is set up." : "Removed." };
  }
  try {
    const entries = await syncUserCollection(me.id, username);
    await refreshStaleGameDetails(120);
    refresh();
    return { ok: true, message: `Synced ${entries.length} games from BGG.` };
  } catch (err) {
    return fail(err);
  }
}

export async function importCsv(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const me = await requireUser();
  const file = form.get("csv");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose your BGG collection CSV first." };
  if (file.size > 5_000_000) return { ok: false, error: "That file is too big to be a collection export." };
  try {
    const n = await importCollectionCsv(me.id, await file.text());
    refresh();
    return { ok: true, message: `Imported ${n} games.` };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Board Game Arena
// ---------------------------------------------------------------------------

export async function saveBgaProfile(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const me = await requireUser();
  const username = String(form.get("bgaUsername") ?? "").trim() || null;
  if (username && username.length > 40) return { ok: false, error: "That's longer than a BGA name can be." };
  const premium = Boolean(username) && form.get("bgaPremium") === "on";
  await db.update(schema.user).set({ bgaUsername: username, bgaPremium: premium }).where(eq(schema.user.id, me.id));
  refresh();
  return { ok: true, message: username ? "Saved." : "Removed." };
}

/** Plenty for anyone; it keeps the row of saved searches on Shelf from growing without end */
const SAVED_FILTER_LIMIT = 30;

/** Save a search of the Shelf under a name, or replace the one saved under that name */
export async function saveShelfFilter(rawName: string, rawQuery: string): Promise<ActionResult> {
  const me = await requireUser();
  const name = String(rawName).trim().replace(/\s+/g, " ");
  if (!name) return { ok: false, error: "Give it a name." };
  if (name.length > 40) return { ok: false, error: "Keep the name to 40 characters." };
  const query = normalizeQuery(String(rawQuery).slice(0, 2000));
  if (!query) return { ok: false, error: "Pick a filter or sort to save first." };
  const mine = await db.select({ name: schema.savedFilter.name }).from(schema.savedFilter).where(eq(schema.savedFilter.userId, me.id));
  if (!mine.some((f) => f.name === name) && mine.length >= SAVED_FILTER_LIMIT) {
    return { ok: false, error: `You have ${SAVED_FILTER_LIMIT} saved already. Delete one to save this.` };
  }
  await db
    .insert(schema.savedFilter)
    .values({ userId: me.id, name, query })
    .onConflictDoUpdate({ target: [schema.savedFilter.userId, schema.savedFilter.name], set: { query } });
  refresh();
  return { ok: true, message: "Saved." };
}

export async function deleteShelfFilter(id: number): Promise<ActionResult> {
  const me = await requireUser();
  await db.delete(schema.savedFilter).where(and(eq(schema.savedFilter.id, id), eq(schema.savedFilter.userId, me.id)));
  refresh();
  return { ok: true };
}

/** Load BGA's game list now rather than waiting for the nightly sync. */
export async function loadBgaGames(): Promise<ActionResult> {
  await requireMember();
  try {
    const { games } = await syncBgaGames();
    refresh();
    return { ok: true, message: `Loaded ${games} games from Board Game Arena.` };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Group settings and admins
// ---------------------------------------------------------------------------

export type GroupSettingsResult = ActionResult | { ok: false; error: string; fields: Partial<Record<SettingKey, string>> };

/** Save Group settings. Fields the form didn't show (the casual night's, with it off) keep what they were. */
export async function saveGroupSettings(_prev: GroupSettingsResult | null, form: FormData): Promise<GroupSettingsResult> {
  try {
    await requireAdmin();
    const input = Object.fromEntries(SETTING_KEYS.filter((key) => form.has(key)).map((key) => [key, form.get(key)]));
    const checked = checkSettings(input, SETTINGS);
    if (!checked.ok) return { ok: false, error: "Some of those need fixing first.", fields: checked.errors };

    const welcomeBefore = welcomeName();
    await saveSettings(checked.settings);
    updateTag(SETTINGS_TAG);

    // The Invite to … command on Discord's right-click menu is named for the site or the core night
    if (welcomeName() !== welcomeBefore && canWelcome() && hasInteractions()) {
      try {
        await registerCommands(welcomeName());
      } catch (err) {
        console.error("Couldn't rename the Invite command", err);
        return { ok: true, message: "Saved. Discord's right-click Invite command kept its old name: run pnpm discord:commands to rename it." };
      }
    }
    return { ok: true, message: "Saved." };
  } catch (err) {
    return fail(err);
  }
}

export type MailServerResult = ActionResult | { ok: false; error: string; fields: Partial<Record<MailServerField, string>> };

/**
 * Save the mail server from Group settings. It's tried first, with a test email to the admin
 * saving it, and only saved if that works. The password is sealed with the site's secret.
 */
export async function saveMailServerSettings(_prev: MailServerResult | null, form: FormData): Promise<MailServerResult> {
  try {
    const me = await requireAdmin();
    if (!AUTH_SECRET) return { ok: false, error: "The site needs BETTER_AUTH_SECRET set before it can keep a password." };
    if (!SITE_URL) return { ok: false, error: "The site needs its address (BETTER_AUTH_URL) before it can send email, for the links in them." };

    const input = Object.fromEntries(MAIL_SERVER_FIELDS.map((k) => [k, form.get(k)]));
    const checked = checkMailServer(input, savedServer(await readMailServer(), AUTH_SECRET));
    if (!checked.ok) return { ok: false, error: "Some of those need fixing first.", fields: checked.errors };

    const server = checked.server;
    const sealed: StoredMailServer = { ...server, pass: seal(server.pass, AUTH_SECRET) };
    const mail = resolveMail(sealed, {}, { secret: AUTH_SECRET, siteUrl: SITE_URL, siteName: SITE_NAME })!;

    const [u] = await db.select({ name: schema.user.name, email: schema.user.email }).from(schema.user).where(eq(schema.user.id, me.id));
    const to = u && !isPlaceholderEmail(u.email) ? u.email : null;
    const problem = await tryMailServer(
      mail,
      to ? { address: to, email: buildEmail(mailServerTest({ name: u.name, siteName: SITE_NAME }, { url: `${SITE_URL}/settings#mail-server` }), { siteName: SITE_NAME }) } : null,
    );
    if (problem) return { ok: false, error: `Not saved. ${problem}` };

    await saveMailServer(sealed);
    updateTag(SETTINGS_TAG);
    return { ok: true, message: to ? `Saved. A test email is on its way to ${to}.` : "Saved. The server signed you in fine." };
  } catch (err) {
    return fail(err);
  }
}

/** Stop using the mail server saved on Group settings. With SMTP_URL set, the site goes back to that */
export async function removeMailServer(): Promise<ActionResult> {
  try {
    await requireAdmin();
    await saveMailServer(null);
    updateTag(SETTINGS_TAG);
    return { ok: true, message: emailReady() ? "Removed. The site's back to SMTP_URL." : "Removed. The site won't email anyone." };
  } catch (err) {
    return fail(err);
  }
}

/** Make a member an admin, or stop them being one. The last admin stays one, so the settings never fall open by accident. */
export async function setAdmin(userId: string, admin: boolean): Promise<ActionResult> {
  try {
    await requireAdmin();
    if (!admin) {
      const admins = await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.isAdmin, true));
      if (admins.length === 1 && admins[0].id === userId) return { ok: false, error: "Make someone else an admin first." };
    }
    // Only a member can be an admin
    const [row] = await db
      .update(schema.user)
      .set({ isAdmin: admin })
      .where(and(eq(schema.user.id, userId), eq(schema.user.access, "member")))
      .returning({ name: schema.user.name });
    if (!row) return { ok: false, error: "They aren't a member." };
    refresh();
    return { ok: true, message: admin ? `${row.name} is an admin.` : `${row.name} isn't an admin anymore.` };
  } catch (err) {
    return fail(err);
  }
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

/**
 * A member sees the site as a casual account would, and back: the same pages and the same limits,
 * so what the group checks is what casual players get. It's a cookie, so it's only their browser.
 */
export async function previewCasual(on: boolean) {
  const me = await requireUser();
  if (me.access !== "member" && !me.previewing) throw new Error("That isn't something you can do here.");
  const jar = await cookies();
  if (on) jar.set(PREVIEW_COOKIE, "on", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  else jar.delete(PREVIEW_COOKIE);
  redirect(on ? "/" : "/settings");
}

export async function setMyColor(color: string) {
  const me = await requireUser();
  const c = z.enum(MEEPLE_COLORS).parse(color);
  if (!me.playerId) return;
  await db.update(schema.player).set({ color: c }).where(eq(schema.player.id, me.playerId));
  refresh();
}

/** The email I sign in with, and hear about events at. Changing it takes my password */
export async function saveEmail(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const me = await requireUser();
  if (DEMO) return { ok: false, error: "The demo's members don't have emails." };
  const parsed = EmailInput.safeParse({ email: form.get("email") ?? "" });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  try {
    await changeEmail(me.id, parsed.data.email, String(form.get("password") ?? ""));
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true, message: "Saved." };
}

/** Another email to confirm my address with */
export async function sendConfirmation(): Promise<ActionResult> {
  const me = await requireUser();
  const sent = await emailConfirmation(me.id);
  if (sent === "confirmed") refresh();
  return {
    sent: { ok: true, message: "Sent. Check your inbox, including spam." },
    recently: { ok: false, error: "A confirmation email was sent a few minutes ago. Check your inbox, including spam." },
    confirmed: { ok: true, message: "Your email is already confirmed." },
    "no email": { ok: false, error: "This site isn't sending email right now." },
    "no address": { ok: false, error: "Add an email address first." },
    failed: { ok: false, error: "The email didn't send. Try again in a few minutes." },
  }[sent] as ActionResult;
}

export type EmailChoice = "discord" | "both" | "off";

/** Whether I get emails about events: only what Discord doesn't tell me, all of them, or none (reach.ts) */
export async function setEmailChoice(choice: EmailChoice): Promise<ActionResult> {
  const me = await requireUser();
  if (!["discord", "both", "off"].includes(choice)) return { ok: false, error: "Pick one." };
  await db.update(schema.user).set({ emailUpdates: choice !== "off", emailToo: choice === "both" }).where(eq(schema.user.id, me.id));
  refresh();
  return { ok: true };
}

/** Off to the page for subscribing to their events, making their feed's secret if it's the first time */
export async function openCalendarSync(form: FormData) {
  const me = await requireUser();
  if (!me.playerId) redirect("/settings");
  const from = form.get("from");
  redirect(`/calendar/sync/${await feedTokenFor(me.playerId)}${isSyncOrigin(from) ? `?from=${from}` : ""}`);
}

/** Their calendar link got out: a new one, which stops the old one working */
export async function newCalendarLink(): Promise<ActionResult> {
  const me = await requireUser();
  if (!me.playerId) return { ok: false, error: "You don't have a calendar link yet." };
  await replaceFeedToken(me.playerId);
  refresh();
  return { ok: true, message: "Done. Your old link has stopped working, so subscribe again with Sync my events." };
}

/** Tie a player to a Discord account so posts from the app can @-tag them. */
export async function setPlayerDiscord(playerId: number, discordId: string | null): Promise<ActionResult> {
  await requireMember();
  const id = discordId?.trim() || null;
  if (id && !/^\d{15,21}$/.test(id)) return { ok: false, error: "That doesn't look like a Discord user id." };
  const p = await db.query.player.findFirst({ where: eq(schema.player.id, playerId) });
  if (!p) return { ok: false, error: "Player not found." };
  if (p.userId) return { ok: false, error: "Members are linked automatically when they sign in." };
  if (id) {
    const other = await db.query.player.findFirst({ where: eq(schema.player.discordId, id) });
    if (other && other.id !== playerId) return { ok: false, error: `That account is already linked to ${other.name}. Merge the two instead.` };
  }
  await db.update(schema.player).set({ discordId: id }).where(eq(schema.player.id, playerId));
  if (id !== p.discordId) playerLinkedLater(playerId);
  refresh();
  return { ok: true };
}

/** Fold one player into another — for "Sammy" vs "Sam" in old logs, or claiming yourself. */
/** Members rename themselves; anyone can tidy up a non-member's name. A casual account only renames themselves. */
export async function renamePlayer(playerId: number, rawName: string): Promise<ActionResult> {
  const me = await requireUser();
  if (me.access !== "member" && playerId !== me.playerId) return { ok: false, error: "You can only change your own name." };
  const name = rawName.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return { ok: false, error: "Enter a name." };
  const target = await db.query.player.findFirst({ where: eq(schema.player.id, playerId) });
  if (!target) return { ok: false, error: "Player not found." };
  if (target.userId && target.userId !== me.id) return { ok: false, error: `Only ${target.name} can rename themselves.` };

  // Two people can share a name; the site tells them apart by when each started playing
  const clash = await db.query.player.findFirst({
    where: sql`lower(${schema.player.name}) = ${name.toLowerCase()} and ${schema.player.id} != ${playerId}`,
  });

  await db
    .update(schema.player)
    .set({
      name,
      // Old play logs that use the previous name still match this person
      aliases: [...new Set([...target.aliases, target.name.toLowerCase()])].filter((a) => a !== name.toLowerCase()),
    })
    .where(eq(schema.player.id, playerId));
  if (target.userId) {
    // Saving their own name, even unchanged, is the first step of getting set up
    await db
      .update(schema.user)
      .set({ name, ...(target.userId === me.id && { nameChosenAt: new Date() }) })
      .where(eq(schema.user.id, target.userId));
  }
  refresh();
  return { ok: true, message: `${name === target.name ? "Saved" : `Renamed to ${name}`}.${clash ? sharedName(clash.name) : ""}` };
}

const sharedName = (name: string) =>
  ` Someone else is called ${name} too: lists say when each started playing. If they're the same person, merge them.`;

/** The nights a player is in the plays for, for splitting off the ones that were someone else */
export async function playerNightsFor(playerId: number): Promise<SeatNight[]> {
  await requireMember();
  return getPlayerNights(Number(playerId));
}

/**
 * Two people logged under one name: the nights picked (`night:date` keys) become a new player's,
 * with their plays and their answers for those nights. The undo for a name matched to the
 * wrong person.
 */
export async function splitPlayer(fromId: number, nightKeys: string[], rawName: string): Promise<ActionResult> {
  await requireMember();
  const name = rawName.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return { ok: false, error: "Give the other person's name." };
  const from = await db.query.player.findFirst({ where: eq(schema.player.id, fromId) });
  if (!from) return { ok: false, error: "Player not found." };
  const nights = await getPlayerNights(from.id);
  const picked = nights.filter((n) => nightKeys.includes(n.key));
  if (picked.length === 0) return { ok: false, error: "Tick the nights that were someone else." };
  if (picked.length === nights.length) return { ok: false, error: `That's every night ${from.name} played. Rename them instead.` };

  const clash = await db.query.player.findFirst({ where: sql`lower(${schema.player.name}) = ${name.toLowerCase()}` });
  const onPicked = (dateColumn: string) =>
    sql.join(picked.map((n) => sql`(night = ${n.night} and ${sql.raw(dateColumn)} = ${n.playedOn})`), sql` or `);
  await db.transaction(async (tx) => {
    const [other] = await tx.insert(schema.player).values({ name }).returning({ id: schema.player.id });
    await tx.run(sql`
      update play_player set player_id = ${other.id}, ambiguous_name = null
      where player_id = ${from.id} and play_id in (select id from play where ${onPicked("played_on")})`);
    await tx.run(sql`
      update night_rsvp set player_id = ${other.id}
      where player_id = ${from.id} and game_night_id in (select id from game_night where ${onPicked("date")})`);
  });
  refresh();
  return {
    ok: true,
    message: `${picked.length === 1 ? "That night is" : `Those ${picked.length} nights are`} the new ${name}'s now.${clash ? sharedName(clash.name) : ""}`,
  };
}

/**
 * Say who a name two players share was on a night ("Which Lee?"): every game that night with
 * that name is theirs.
 */
export async function settleWhich(night: Night, playedOn: string, name: string, playerId: number): Promise<ActionResult> {
  await requireMember();
  const to = await db.query.player.findFirst({ where: eq(schema.player.id, playerId) });
  if (!to) return { ok: false, error: "Pick who it was." };
  const seats = await db
    .select({ playId: schema.playPlayer.playId, playerId: schema.playPlayer.playerId })
    .from(schema.playPlayer)
    .innerJoin(schema.play, eq(schema.play.id, schema.playPlayer.playId))
    .where(and(eq(schema.play.night, night), eq(schema.play.playedOn, playedOn), sql`lower(${schema.playPlayer.ambiguousName}) = ${name.toLowerCase()}`));
  await db.transaction(async (tx) => {
    for (const seat of seats) {
      const where = and(eq(schema.playPlayer.playId, seat.playId), eq(schema.playPlayer.playerId, seat.playerId));
      // Already at that play under their own name: one seat is enough
      const there = seat.playerId !== to.id && (await tx.query.playPlayer.findFirst({ where: and(eq(schema.playPlayer.playId, seat.playId), eq(schema.playPlayer.playerId, to.id)) }));
      if (there) {
        // Their win goes with them to the seat they keep
        const won = await tx.query.playPlayer.findFirst({ where, columns: { won: true } });
        if (won?.won) await tx.update(schema.playPlayer).set({ won: true }).where(and(eq(schema.playPlayer.playId, seat.playId), eq(schema.playPlayer.playerId, to.id)));
        await tx.delete(schema.playPlayer).where(where);
      }
      else await tx.update(schema.playPlayer).set({ playerId: to.id, ambiguousName: null }).where(where);
    }
  });
  refresh();
  return { ok: true, message: `That was ${to.name}.` };
}

export async function mergePlayers(fromId: number, intoId: number): Promise<ActionResult> {
  await requireMember();
  if (fromId === intoId) return { ok: false, error: "Pick two different players." };
  const [from, into] = await Promise.all([
    db.query.player.findFirst({ where: eq(schema.player.id, fromId) }),
    db.query.player.findFirst({ where: eq(schema.player.id, intoId) }),
  ]);
  if (!from || !into) return { ok: false, error: "Player not found." };
  if (from.userId && into.userId) return { ok: false, error: "Both players are signed-in members; they can't be merged." };

  await db.transaction(async (tx) => {
    // Seats where both appear in the same play would collide on the primary key. A win either had is kept.
    await tx.run(sql`
      update play_player set won = 1 where player_id = ${intoId}
      and play_id in (select play_id from play_player where player_id = ${fromId} and won = 1)`);
    await tx.run(sql`
      delete from play_player where player_id = ${fromId}
      and play_id in (select play_id from play_player where player_id = ${intoId})`);
    await tx.update(schema.playPlayer).set({ playerId: intoId }).where(eq(schema.playPlayer.playerId, fromId));
    // Dates they said work for them; one both already said works stays as it is
    await tx.run(sql`update or ignore date_poll_vote set player_id = ${intoId} where player_id = ${fromId}`);
    // Their seats at tables, and the tables they're running
    await tx.run(sql`update or ignore table_seat set player_id = ${intoId} where player_id = ${fromId}`);
    await tx.update(schema.eventTable).set({ hostId: intoId }).where(eq(schema.eventTable.hostId, fromId));
    await tx.delete(schema.player).where(eq(schema.player.id, fromId));
    await tx
      .update(schema.player)
      .set({
        aliases: [...new Set([...into.aliases, ...from.aliases, from.name.toLowerCase()])],
        userId: into.userId ?? from.userId,
        color: into.color ?? from.color,
        discordId: into.discordId ?? from.discordId,
        welcomedAt: into.welcomedAt ?? from.welcomedAt,
        welcomedBy: into.welcomedBy ?? from.welcomedBy,
        calendarToken: into.calendarToken ?? from.calendarToken,
      })
      .where(eq(schema.player.id, intoId));
  });
  refresh();
  return { ok: true, message: `Merged ${from.name} into ${into.name}.` };
}

/** Bring someone from the Discord server into the group: the member role, a hello and a DM with how to get set up */
export async function welcomeToGroup(discordId: string): Promise<ActionResult> {
  // Who's a member is the admins' to decide
  const me = await requireAdmin();
  const id = z.string().regex(/^\d{15,20}$/).safeParse(discordId);
  if (!id.success) return { ok: false, error: "Pick someone from the list." };
  try {
    const row = await db.query.user.findFirst({ where: eq(schema.user.id, me.id), columns: { discordId: true } });
    const result = await welcome(id.data, { name: me.name, userId: me.id, discordId: row?.discordId ?? null });
    refresh();
    return { ok: true, message: welcomeSummary(result, () => "Discord") };
  } catch (err) {
    return fail(err);
  }
}

/**
 * An admin moves someone up to member, down to casual, or off the site (src/lib/access.ts), and
 * Discord's member role follows. Moving down takes them off the core group's upcoming events (their
 * answers, the dates they said work, their votes), and off the site takes them off every upcoming
 * event and ends their sessions. Moving up someone without the role is an invite: the role, the
 * hello in the channel and the DM. Boardroom changes first; if Discord won't, the message says so
 * and People and access shows it until it's settled.
 */
export async function setAccess(userId: string, to: Access): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    if (!ACCESS.includes(to)) return { ok: false, error: "Pick member, casual or removed." };
    if (to === "casual" && !CASUAL_NIGHT) return { ok: false, error: 'Turn on "A casual night too" on Group settings → Events first: without it, there\'s nothing for them to see.' };
    const target = await db.query.user.findFirst({ where: eq(schema.user.id, userId) });
    if (!target) return { ok: false, error: "They're not on the site." };
    const refusal = accessChangeRefusal(me.id, target, to);
    if (refusal) return { ok: false, error: refusal };
    if (target.access === to) return { ok: true };

    await db
      .update(schema.user)
      .set({ access: to, ...(to === "removed" && { isAdmin: false }) })
      .where(eq(schema.user.id, userId));
    // Off the site means now, not when their session runs out
    if (to === "removed") await db.delete(schema.session).where(eq(schema.session.userId, userId));
    // Someone no longer a member isn't coming to the core group's nights; someone off the site, to any
    const left = to === "member" ? [] : await leaveNights(userId, { offSite: to === "removed" });
    for (const { nightId, waiting } of left) syncNightPostLater(nightId, { waiting });
    refresh();

    const names = { core: inSentence(NIGHT_NAMES.core), casual: inSentence(NIGHT_NAMES.casual) };
    const said = {
      member: `${target.name} is a member.`,
      casual: `${target.name} now sees only the ${names.casual}.`,
      removed: `${target.name} is off the site.`,
    }[to];
    const events = left.length ? ` Took them off ${left.length} upcoming ${left.length === 1 ? "event" : "events"}.` : "";

    // Moving up someone without the role invites them, as People's invite does
    if (to === "member" && target.discordId && canWelcome()) {
      const candidate = await welcomeCandidate(target.discordId).catch(() => null);
      if (candidate && !candidate.already) {
        const row = await db.query.user.findFirst({ where: eq(schema.user.id, me.id), columns: { discordId: true } });
        try {
          const result = await welcome(target.discordId, { name: me.name, userId: me.id, discordId: row?.discordId ?? null });
          return { ok: true, message: welcomeSummary(result, () => "Discord") };
        } catch (err) {
          console.error(`Couldn't invite ${target.discordId}`, err);
          return { ok: true, message: `${said} Discord didn't give them the member role: try Match Discord in a minute.` };
        }
      }
    }

    const discord = await matchRole(target.discordId, to, me.name);
    // Nobody welcomed them in Discord, so they hear it by email if they can
    const emailed = to === "member" && target.access === "casual" && (await emailMadeMember(userId, me.name));
    return { ok: true, message: [said + events, emailed && "They've been notified by email.", discord].filter(Boolean).join(" ") };
  } catch (err) {
    return fail(err);
  }
}

const InviteInput = z.object({
  access: z.enum(["member", "casual"]),
  /** One link for everyone in a chat, rather than for one person */
  group: z.boolean(),
  label: z.string().trim().max(60),
  playerId: z.number().int().nullable(),
});

/** A link someone can make an account from, without Discord. Shown once, for the admin to send however the group talks */
export async function makeInvite(input: z.infer<typeof InviteInput>): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    const parsed = InviteInput.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Keep who it's for under 61 characters." };
    const { label, ...rest } = parsed.data;
    const path = await saveInvite({ ...rest, label: label || null }, me.id);
    refresh();
    return { ok: true, link: `${SITE_URL ?? ""}${path}` };
  } catch (err) {
    return fail(err);
  }
}

/** Turn an invite off. Accounts already made from it stay */
export async function closeInvite(id: number): Promise<ActionResult> {
  try {
    await requireAdmin();
    await saveInviteClosed(id);
    refresh();
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** A link for someone who's forgotten their password, or only ever used Discord, to choose one. Shown once */
export async function makePasswordLink(userId: string): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    const path = await savePasswordLink(userId, me.id);
    return { ok: true, link: `${SITE_URL ?? ""}${path}` };
  } catch (err) {
    return fail(err);
  }
}

/**
 * A first password for someone who signs in with Discord, on a site that uses them: the same link an
 * admin would make, opened straight away, since they're signed in already
 */
export async function setMyPassword(): Promise<ActionResult> {
  let path: string;
  try {
    const me = await requireUser();
    if (DEMO) return { ok: false, error: "The demo's members don't have passwords." };
    const has = await db.query.account.findFirst({ where: and(eq(schema.account.userId, me.id), eq(schema.account.providerId, "credential")), columns: { id: true } });
    if (has) return { ok: false, error: "You have a password already. Change it above." };
    path = await savePasswordLink(me.id, me.id);
  } catch (err) {
    return fail(err);
  }
  redirect(path);
}

/** Give or take Discord's member role to match someone's access here, for a mismatch on People and access */
export async function matchDiscordRole(userId: string): Promise<ActionResult> {
  try {
    const me = await requireAdmin();
    const target = await db.query.user.findFirst({ where: eq(schema.user.id, userId), columns: { name: true, discordId: true, access: true } });
    if (!target) return { ok: false, error: "They're not on the site." };
    const discord = await matchRole(target.discordId, target.access, me.name);
    refresh();
    return discord ? { ok: false, error: discord } : { ok: true, message: `Discord matches for ${target.name}.` };
  } catch (err) {
    return fail(err);
  }
}

/** Make Discord's member role match `access`; a sentence when it couldn't, null when it's done or there's no role */
async function matchRole(discordId: string | null, access: Access, by: string): Promise<string | null> {
  if (!discordId || !hasMemberRole() || !process.env.DISCORD_BOT_TOKEN) return null;
  try {
    const member = await getServerMember(discordId);
    if (!member) return null;
    const reason = `${access === "member" ? "Made a member" : access === "casual" ? "Made casual" : "Taken off"} by ${by} on ${SITE_NAME}`;
    if (access === "member" && !member.hasRole) await giveMemberRole(discordId, reason);
    if (access !== "member" && member.hasRole) await takeMemberRole(discordId, reason);
    return null;
  } catch (err) {
    console.error(`Couldn't match ${discordId}'s member role`, err);
    return discordCode(err) === 50013 || /→ 403/.test(String(err))
      ? "The bot can't change their role in Discord: give its role Manage Roles, above the member role."
      : "Discord didn't change their role. Try Match Discord in a minute.";
  }
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

// Nights: they change here or in Discord, and their posts follow

const NightInput = z.object({
  night: z.enum(NIGHTS),
  title: z.string().trim().min(1).max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  location: z.string().trim().max(200).nullable(),
  /** Seats; null for no limit */
  capacity: z.number().int().min(1).max(100).nullable(),
  /** How it repeats (repeat.ts cleanRule), or null for once */
  rule: z.unknown().optional(),
  /** Moving a repeating event: only this one, or this one and the ones after */
  scope: z.enum(["one", "after"]).optional(),
});

const NIGHT_INPUT_ERROR = "It needs a name, a date and a time, and seats (if any) between 1 and 100.";

export async function addNight(input: z.infer<typeof NightInput>): Promise<ActionResult> {
  const me = await requireMember();
  const parsed = NightInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: NIGHT_INPUT_ERROR };
  const { night, title, date, time, location, capacity, rule } = parsed.data;
  const repeatRule = cleanRule(rule);
  let id: number;
  try {
    const series = repeatRule ? { repeatRule, repeat: legacyOf(repeatRule, date), repeatIndex: 1 } : {};
    ({ id } = await createNight({ night, title, startsAt: zonedToUtc(date, time, TIME_ZONE), location, capacity, ...series }, me.id));
    // Not marked going, but added to the thread to follow it
    syncNightPostLater(id, { creator: await playerForUser(me), news: { what: "new", by: { name: me.name, userId: me.id } } });
  } catch (err) {
    return fail(err);
  }
  redirect(`/events/${id}`);
}

export async function updateNight(id: number, input: z.infer<typeof NightInput>): Promise<ActionResult> {
  const me = await requireMember();
  const parsed = NightInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: NIGHT_INPUT_ERROR };
  try {
    const { night, title, date, time, location, capacity, rule, scope = "after" } = parsed.data;
    const old = await ownNight(id);
    const series = seriesOnEdit(
      { repeatRule: ruleOf(old), slotDate: old.slotDate, repeatIndex: old.repeatIndex, repeatChanges: old.repeatChanges, date: old.date ?? date, time: nightWhen(old.startsAt.toISOString(), TIME_ZONE).clock },
      { rule: cleanRule(rule), date, time, scope },
    );
    const repeat = series.repeatRule ? legacyOf(series.repeatRule, series.slotDate ?? date) : null;
    const waiting = await waitingFor(id);
    const before = await editNight(id, { night, title, startsAt: zonedToUtc(date, time, TIME_ZONE), location, capacity, ...series, repeat });
    const discordId = (await db.query.user.findFirst({ where: eq(schema.user.id, me.id), columns: { discordId: true } }))?.discordId;
    syncNightPostLater(id, { note: { before, by: { name: me.name, discordId }, userId: me.id }, waiting });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true, message: "Saved." };
}

/** A day to decide by (YYYY-MM-DD), or none: whoever started it is pinged at noon that day */
const DecideBy = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional();
const decideAt = (day: string | undefined) => (day ? zonedToUtc(day, "12:00", TIME_ZONE) : null);

const DetailsInput = z.object({ title: z.string().trim().max(100), location: z.string().trim().max(200).nullable(), decideBy: DecideBy });

/** A night finding its date: its name (or none yet, for the template's once it has a date) and place */
export async function updateNightDetails(id: number, input: z.infer<typeof DetailsInput>): Promise<ActionResult> {
  await requireMember();
  const parsed = DetailsInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The name fits 100 characters, and the place 200." };
  try {
    const { decideBy, ...fields } = parsed.data;
    const before = await editNight(id, fields);
    if (decideBy !== undefined) await setDecideBy(id, decideAt(decideBy));
    syncNightPostLater(id, { renamed: before.title !== fields.title });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true, message: "Saved." };
}

const SlotChangeInput = z.union([
  z.object({ skip: z.literal(true) }),
  z.object({ move: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) }) }),
  z.object({ undo: z.literal(true) }),
]);

/** Skip one event ahead in a series, move it to another date or time, or put it back as it was */
export async function changeSeriesDate(id: number, slot: string, change: z.infer<typeof SlotChangeInput>): Promise<ActionResult> {
  await requireMember();
  const parsed = SlotChangeInput.safeParse(change);
  if (!parsed.success) return { ok: false, error: "That needs a date and a time." };
  try {
    const n = await ownNight(id);
    const rule = ruleOf(n);
    if (!rule || n.nextId !== null || !n.date) return { ok: false, error: "That's no longer the latest in its series." };
    const ahead = slotsAfter(rule, { slot: n.slotDate ?? n.date, index: n.repeatIndex ?? 1, time: nightWhen(n.startsAt.toISOString(), TIME_ZONE).clock }, n.repeatChanges ?? {}, { max: 60 });
    if (!ahead.some((s) => s.slot === slot)) return { ok: false, error: "That isn't one of its dates ahead." };
    if ("move" in parsed.data && parsed.data.move.date <= n.date) return { ok: false, error: `Move it to a day after ${n.title}.` };
    await db.update(schema.gameNight).set({ repeatChanges: changeSlot(n.repeatChanges, slot, parsed.data) }).where(eq(schema.gameNight.id, id));
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

export async function deleteNight(id: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    const tell = await emailBeforeDelete(id, { name: me.name, userId: me.id });
    const n = await removeNight(id);
    after(async () => {
      await removePost(n).catch((err) => console.error("Couldn't take the night's post down", err));
      await tell();
    });
  } catch (err) {
    return fail(err);
  }
  redirect("/events");
}

/** Called off for everyone. Its answers stay, so it can be reopened as it was. A night finding its date calls off its poll instead */
export async function cancelEvent(nightId: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    const n = await ownNight(nightId);
    if (n.cancelled) return { ok: true };
    if (n.findingDate) return { ok: false, error: "It's still finding a date. Call off its date poll instead." };
    if (n.startsAt.getTime() <= Date.now()) return { ok: false, error: "It's already started." };
    await cancelNight(nightId);
    syncNightPostLater(nightId, { say: `❌ ${await mentionMe(me)} canceled the event.`, news: { what: "off", by: { name: me.name, userId: me.id } } });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** Back on after being canceled, answers and all */
export async function reopenEvent(nightId: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    await saveReopenedNight(nightId);
    syncNightPostLater(nightId, { say: `↩️ ${await mentionMe(me)} reopened it.`, news: { what: "on", by: { name: me.name, userId: me.id } } });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

// Finding a night's date: it changes here or in Discord, and its post follows

const DateTime = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) });

const PollInput = z.object({
  night: z.enum(NIGHTS),
  title: z.string().trim().max(100),
  location: z.string().trim().max(200).nullable(),
  dates: z.array(DateTime).min(1).max(POLL_MAX_DATES),
  decideBy: DecideBy,
});

/** How the thread names me: a mention when I'm linked to Discord */
async function mentionMe(me: { id: string; name: string }) {
  const discordId = (await db.query.user.findFirst({ where: eq(schema.user.id, me.id), columns: { discordId: true } }))?.discordId;
  return discordId ? `<@${discordId}>` : `**${escape(me.name)}**`;
}

/** A night without a date yet, offering a few: its page opens, where everyone says which work */
export async function startPoll(input: z.infer<typeof PollInput>): Promise<ActionResult> {
  const me = await requireMember();
  const parsed = PollInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: `Give between one and ${POLL_MAX_DATES} dates, each with a time.` };
  const { night, title, location, dates, decideBy } = parsed.data;
  let nightId: number;
  try {
    ({ nightId } = await createPoll({ night: GROUP_NIGHTS.includes(night) ? night : "core", title: title || null, location, dates: dates.map((d) => zonedToUtc(d.date, d.time, TIME_ZONE)), decideBy: decideAt(decideBy) }, me.id));
    syncNightPostLater(nightId, { creator: await playerForUser(me), news: { what: "new", by: { name: me.name, userId: me.id } } });
  } catch (err) {
    return fail(err);
  }
  redirect(`/events/${nightId}`);
}

/**
 * The signed-in person, if they can take part in a night of this kind: members in any, casual
 * accounts only in the casual night's. The core group's nights don't exist for a casual account,
 * so it's answered as if the night were gone.
 */
/** The signed-in person, on a kind of night they see (seesNight): anything else answers as if it were gone */
async function requireNight(night: Night | null | undefined): Promise<CurrentUser> {
  const me = await requireUser();
  if (!seesNight(me, night)) throw new Error("That event is gone.");
  return me;
}

const planKind = async (planId: number) =>
  (await db.query.gamePlan.findFirst({ where: eq(schema.gamePlan.id, planId), columns: { night: true } }))?.night;

const nightKind = async (nightId: number) =>
  (await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, nightId), columns: { night: true } }))?.night;

const pollKind = async (pollId: number) =>
  (await db.query.datePoll.findFirst({ where: eq(schema.datePoll.id, pollId), columns: { night: true } }))?.night;

async function optionKind(optionId: number) {
  const option = await db.query.datePollOption.findFirst({ where: eq(schema.datePollOption.id, optionId), columns: { pollId: true } });
  return option ? pollKind(option.pollId) : undefined;
}

const Answer = z.enum(DATE_ANSWERS).nullable();

/** My answer to one of the dates on offer: it works, it does if I have to, I can't, or none (null) */
export async function answerDate(optionId: number, answer: z.infer<typeof Answer>): Promise<ActionResult> {
  const me = await requireNight(await optionKind(optionId));
  const parsed = Answer.safeParse(answer);
  if (!parsed.success) return { ok: false, error: "That isn't an answer." };
  try {
    const playerId = await playerForUser(me);
    const { nightId, pollId } = await saveDateAnswer(optionId, playerId, parsed.data);
    answeredLater(nightId, pollId, parsed.data === "yes" || parsed.data === "maybe" ? playerId : undefined);
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** None of the dates on offer work for me */
export async function noDatesWork(pollId: number): Promise<ActionResult> {
  const me = await requireNight(await pollKind(pollId));
  try {
    const { nightId } = await saveNoDates(pollId, await playerForUser(me));
    answeredLater(nightId, pollId);
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

export async function suggestPollDate(pollId: number, input: z.infer<typeof DateTime>): Promise<ActionResult> {
  // Adding a date to choose from is anyone's on a night they see; setting one is the members'
  const me = await requireNight(await pollKind(pollId));
  const parsed = DateTime.safeParse(input);
  if (!parsed.success) return { ok: false, error: "It needs a date and a time." };
  try {
    const startsAt = zonedToUtc(parsed.data.date, parsed.data.time, TIME_ZONE);
    const n = await addPollDate(pollId, startsAt);
    syncNightPostLater(n.id, { say: `📅 ${await mentionMe(me)} suggested <t:${Math.floor(startsAt.getTime() / 1000)}:F>. Say if it works on the post.` });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

const NewDates = z.array(DateTime).max(POLL_MAX_DATES);

/** A night whose date fell through goes back to finding one, with every answer and its games kept */
export async function findNewDate(nightId: number, dates: z.infer<typeof NewDates>): Promise<ActionResult> {
  const me = await requireMember();
  const parsed = NewDates.safeParse(dates);
  if (!parsed.success) return { ok: false, error: `Give up to ${POLL_MAX_DATES} dates, each with a time.` };
  try {
    const found = await saveFellThrough(nightId, parsed.data.map((d) => zonedToUtc(d.date, d.time, TIME_ZONE)), me.id);
    announceFellThroughLater(nightId, { by: await mentionMe(me), was: found.was.toISOString(), going: found.going }, { going: found.going.map((g) => g.playerId), by: { name: me.name, userId: me.id } });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** Set the night's date to one on offer: everyone's down as they answered it */
export async function setNightDate(pollId: number, optionId: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    const { night, going, maybe } = await saveDate(pollId, optionId);
    const card = (x: { name: string; discordId: string | null }) => ({ name: x.name, discordId: x.discordId });
    announceDateSetLater(night.id, { going: going.map(card), maybe: maybe.map(card) }, { playerId: await playerForUser(me) });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** Ping the members who haven't said which dates work, in the night's thread */
export async function nudgeForDates(pollId: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    const poll = await ownPoll(pollId);
    const n = await ownNight(poll.gameNightId);
    const { waiting: late = [] } = (await loadPoll(pollId)) ?? {};
    if (!n.threadId && !(await canEmailAny(late.map((w) => w.userId), false))) {
      return { ok: false, error: DISCORD_BOT ? "It isn't posted in Discord, so there's nowhere to nudge them." : "None of them get emails from the site, so there's nowhere to nudge them." };
    }
    const { nightId, waiting } = await nudgeWaiting(pollId);
    nudgeLater(nightId, waiting, await mentionMe(me), { name: me.name, userId: me.id });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true, message: "Nudged them." };
}

/** Call off a night that's finding its date */
export async function callOffPoll(pollId: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    const poll = await ownPoll(pollId);
    await cancelNight(poll.gameNightId);
    syncNightPostLater(poll.gameNightId, { say: `❌ ${await mentionMe(me)} called it off.`, news: { what: "off", by: { name: me.name, userId: me.id } } });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** Back on after being called off, answers and all */
export async function reopenPoll(pollId: number): Promise<ActionResult> {
  const me = await requireMember();
  try {
    const n = await saveReopened(pollId);
    syncNightPostLater(n.id, { say: `↩️ ${await mentionMe(me)} reopened it.`, news: { what: "on", by: { name: me.name, userId: me.id } } });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/** What the open page compares to notice changes made elsewhere (in Discord, or by someone else) */
export async function getNightsVersion(nightId?: number): Promise<string> {
  await requireUser();
  return nightsVersion(Number.isInteger(nightId) ? nightId : undefined);
}

const ClockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();

/** When I get there and leave, for a long event with tables; null for the whole time */
export async function setMyTimes(nightId: number, times: { arrives: string | null; leaves: string | null }): Promise<ActionResult> {
  const me = await requireNight(await nightKind(nightId));
  try {
    const arrives = ClockTime.parse(times.arrives || null);
    const leaves = ClockTime.parse(times.leaves || null);
    if (arrives && leaves && leaves <= arrives) throw new Error("Leaving has to be after getting there.");
    const n = await loadNight(nightId);
    if (!n || n.cancelled || n.past) throw new Error("That's been and gone.");
    const playerId = await playerForUser(me);
    const [row] = await db
      .update(schema.nightRsvp)
      .set({ arrives, leaves })
      .where(and(eq(schema.nightRsvp.gameNightId, n.id), eq(schema.nightRsvp.playerId, playerId)))
      .returning({ playerId: schema.nightRsvp.playerId });
    if (!row) throw new Error("Say you're going first.");
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/**
 * Someone's answer for a night Boardroom runs: mine, or anyone's (there are no admins, so
 * anyone can say a member told them in chat), or someone new by `name`, who needn't be in
 * Discord yet (`isNew` when a player has that name already and it's someone else). `status`
 * null takes the answer back.
 */
export async function setRsvp(
  nightId: number,
  status: RsvpStatus | null,
  opts: { guests?: number; playerId?: number; name?: string; isNew?: boolean; discordId?: string } = {},
): Promise<ActionResult> {
  // Anyone on a night they see can answer for themselves or for someone they're bringing
  const me = await requireNight(await nightKind(nightId));
  if (status !== null && !RSVP_STATUSES.includes(status)) return { ok: false, error: "Pick going, maybe or can't." };
  try {
    const inDiscord = opts.discordId !== undefined ? await serverPerson(String(opts.discordId)) : null;
    const playerId =
      opts.playerId ??
      (inDiscord
        ? inDiscord.playerId
        : opts.name !== undefined
          ? await playerNamed(String(opts.name), { isNew: opts.isNew === true })
          : await playerForUser(me));
    const waiting = await waitingFor(nightId);
    await saveRsvp({ nightId, playerId, status, guests: opts.guests, via: "site" });
    syncNightPostLater(nightId, { join: playerId, waiting });
    // A name already on the list who's now linked shows by their account on their other nights too
    if (inDiscord?.linked) playerLinkedLater(playerId, { except: nightId });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/**
 * Someone picked from the group's Discord server: their player, found or made as the bot's
 * buttons would (by their account, their member account, or the one unlinked player with their
 * server name), so posts tag them and threads add them. `linked` when no player had their
 * account before (one just made has no other nights, so updating those finds none).
 */
async function serverPerson(discordId: string) {
  if (!/^\d{15,21}$/.test(discordId)) throw new Error("That doesn't look like a Discord account.");
  const member = await getServerMember(discordId);
  if (!member || member.bot) throw new Error("They aren't in the Discord server anymore.");
  const had = await db.query.player.findFirst({ where: eq(schema.player.discordId, discordId), columns: { id: true } });
  const player = await playerForDiscordUser(discordId, member.name);
  return { playerId: player.id, linked: !had };
}

/** People in the group's Discord server who aren't on the list yet, to answer a night for */
export async function serverPeopleFor(nightId: number): Promise<{ id: string; name: string; username: string }[]> {
  await requireNight(await nightKind(nightId));
  const [server, players, users] = await Promise.all([
    listGuildMembers(),
    db.select({ id: schema.player.discordId }).from(schema.player).where(isNotNull(schema.player.discordId)),
    db.select({ id: schema.user.discordId }).from(schema.user).where(isNotNull(schema.user.discordId)),
  ]);
  const listed = new Set([...players, ...users].map((p) => p.id));
  return server.filter((m) => !listed.has(m.id)).map(({ id, name, username }) => ({ id, name, username }));
}

/** Others coming to a night added here who aren't named, counted by hand */
export async function setOthersComing(id: number, others: number): Promise<ActionResult> {
  await requireNight(await nightKind(id));
  try {
    const n = await ownNight(id);
    const waiting = await waitingFor(n.id);
    await db.update(schema.gameNight).set({ guests: Math.max(0, Math.min(20, Math.trunc(others) || 0)) }).where(eq(schema.gameNight.id, n.id));
    syncNightPostLater(n.id, { waiting });
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true };
}

/**
 * Put a game on a night. On a core night it's a proposal, with the proposer's vote; on a
 * casual night it's on the bring list, with me bringing my copy.
 */
export async function addGameToNight(nightId: number, gameId: number): Promise<ActionResult> {
  const me = await requireUser();
  const n = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, nightId) });
  if (!n || !seesNight(me, n.night)) return { ok: false, error: "That event is gone." };
  // A game found on BGG that the site hasn't seen yet (nobody here owns it or has played it)
  await ensureGame(gameId, `BGG #${gameId}`);
  const existing = await db.query.gamePlan.findFirst({
    where: and(eq(schema.gamePlan.gameNightId, n.id), eq(schema.gamePlan.gameId, gameId)),
  });

  if (n.night === "core") {
    const planId =
      existing?.id ??
      (await db.insert(schema.gamePlan).values({ gameId, night: n.night, gameNightId: n.id, createdBy: me.id }).returning({ id: schema.gamePlan.id }))[0].id;
    await db.insert(schema.planVote).values({ planId, userId: me.id }).onConflictDoNothing();
    syncNightPostLater(n.id);
    refresh();
    return { ok: true, message: existing ? "Already proposed. Your vote's on it." : "Proposed." };
  }

  if (existing?.bringerId && existing.bringerId !== me.id) {
    const other = await db.query.user.findFirst({ where: eq(schema.user.id, existing.bringerId) });
    return { ok: false, error: `${other?.name ?? "Someone"}'s already bringing it.` };
  }
  // Only a copy someone has can come. One nobody here owns (a friend's, or one just bought) is whoever says they'll bring it.
  if (!(await owns(me.id, gameId)) && (await ownedByAnyone(gameId))) return { ok: false, error: "You don't own it. Ask someone who does to bring it." };
  // Saying I'll bring mine answers anyone else's ask
  if (existing) await db.update(schema.gamePlan).set({ bringerId: me.id, askedId: null }).where(eq(schema.gamePlan.id, existing.id));
  else await db.insert(schema.gamePlan).values({ gameId, night: n.night, gameNightId: n.id, bringerId: me.id, createdBy: me.id });
  syncNightPostLater(n.id);
  refresh();
  return { ok: true, message: "On the bring list." };
}

async function ownedByAnyone(gameId: number) {
  const copy = await db.query.collectionItem.findFirst({
    where: and(eq(schema.collectionItem.gameId, gameId), eq(schema.collectionItem.own, true)),
    columns: { gameId: true },
  });
  return Boolean(copy);
}

async function owns(userId: string, gameId: number) {
  const copy = await db.query.collectionItem.findFirst({
    where: and(eq(schema.collectionItem.userId, userId), eq(schema.collectionItem.gameId, gameId), eq(schema.collectionItem.own, true)),
  });
  return Boolean(copy);
}

/**
 * Ask someone who owns a game to bring it to a casual night. It goes on the bring list as
 * asked, and they get a DM with buttons to answer (or answer on the event's page).
 */
export async function askToBring(nightId: number, gameId: number, ownerId: string): Promise<ActionResult> {
  const me = await requireUser();
  const [n, owner, g, existing] = await Promise.all([
    db.query.gameNight.findFirst({ where: eq(schema.gameNight.id, nightId) }),
    db.query.user.findFirst({ where: eq(schema.user.id, ownerId) }),
    db.query.game.findFirst({ where: eq(schema.game.id, gameId), columns: { name: true } }),
    db.query.gamePlan.findFirst({ where: and(eq(schema.gamePlan.gameNightId, nightId), eq(schema.gamePlan.gameId, gameId)) }),
  ]);
  if (!n || n.night !== "casual" || !g) return { ok: false, error: "That event is gone." };
  if (!owner || !(await owns(owner.id, gameId))) return { ok: false, error: `${owner?.name ?? "That person"} doesn't own it.` };
  if (owner.id === me.id) return addGameToNight(nightId, gameId);
  if (existing?.bringerId) {
    const other = await db.query.user.findFirst({ where: eq(schema.user.id, existing.bringerId) });
    return { ok: false, error: `${other?.name ?? "Someone"}'s already bringing it.` };
  }
  if (existing?.askedId) {
    const other = await db.query.user.findFirst({ where: eq(schema.user.id, existing.askedId) });
    return { ok: false, error: `${other?.name ?? "Someone"}'s already been asked.` };
  }
  const planId = existing
    ? (await db.update(schema.gamePlan).set({ askedId: owner.id, createdBy: me.id }).where(eq(schema.gamePlan.id, existing.id)).returning({ id: schema.gamePlan.id }))[0].id
    : (await db.insert(schema.gamePlan).values({ gameId, night: n.night, gameNightId: n.id, askedId: owner.id, createdBy: me.id }).returning({ id: schema.gamePlan.id }))[0].id;
  syncNightPostLater(n.id);
  refresh();

  // Without the bot (or their Discord account), they get an email, or see it on the event's page
  if (!owner.discordId || !DISCORD_BOT || !hasInteractions()) {
    // No DM goes out, so Discord hasn't told them: they're emailed whatever they chose
    const emailed = await emailBringAsk(owner.id, n, g.name, me.name, { noDm: true });
    return { ok: true, message: emailed ? `Asked ${owner.name} by email.` : `Asked ${owner.name}. They'll see it on the event's page.` };
  }
  try {
    await sendDirectMessage(
      owner.discordId,
      bringAskDm({ planId, game: g.name, night: { title: n.title, startsAt: n.startsAt.toISOString() }, by: me.name, url: SITE_URL ? `${SITE_URL}/events/${n.id}` : null }),
    );
    // Asked for email as well
    await emailBringAsk(owner.id, n, g.name, me.name);
    return { ok: true, message: `Asked ${owner.name}. They've got a DM to answer.` };
  } catch (err) {
    if (discordCode(err) !== 50007) console.error(`Couldn't DM ${owner.id} about bringing ${gameId}`, err);
    if (await emailBringAsk(owner.id, n, g.name, me.name, { noDm: true })) return { ok: true, message: `Asked ${owner.name} by email, since Discord couldn't deliver the DM.` };
    const why = discordCode(err) === 50007 ? "they don't take DMs" : "the DM didn't go through";
    return { ok: true, message: `Asked ${owner.name}, but ${why}. It's on the event's page, but you might want to nudge them.` };
  }
}

/** My answer to being asked to bring a game, on the event's page */
export async function answerBringAsk(planId: number, yes: boolean): Promise<ActionResult> {
  const me = await requireUser();
  const answered = await saveBringAnswer(planId, me.id, yes);
  if (!answered) return { ok: false, error: "That's not open anymore." };
  syncNightPostLater(answered.nightId);
  refresh();
  return { ok: true };
}

/** "I'd play this" on a core night's proposal */
export async function setPlanVote(planId: number, on: boolean) {
  const me = await requireNight(await planKind(planId));
  if (on) await db.insert(schema.planVote).values({ planId, userId: me.id }).onConflictDoNothing();
  else await db.delete(schema.planVote).where(and(eq(schema.planVote.planId, planId), eq(schema.planVote.userId, me.id)));
  await syncPlanNight(planId);
  refresh();
}

/** A plan's night gets its post updated: proposals, votes, the locked-in game and the bring list are on it */
async function syncPlanNight(planId: number) {
  const plan = await db.query.gamePlan.findFirst({ where: eq(schema.gamePlan.id, planId), columns: { gameNightId: true } });
  if (plan?.gameNightId) syncNightPostLater(plan.gameNightId);
}

/** Lock in a core night's game (one per night), or unlock it */
export async function choosePlan(planId: number, chosen: boolean) {
  await requireMember();
  const plan = await db.query.gamePlan.findFirst({ where: eq(schema.gamePlan.id, planId) });
  if (!plan?.gameNightId) return;
  await db.transaction(async (tx) => {
    if (chosen) await tx.update(schema.gamePlan).set({ chosen: false }).where(eq(schema.gamePlan.gameNightId, plan.gameNightId!));
    await tx.update(schema.gamePlan).set({ chosen }).where(eq(schema.gamePlan.id, plan.id));
  });
  syncNightPostLater(plan.gameNightId, { renamed: await titleForGame(plan.gameNightId) });
  refresh();
}

async function dropPlanRows(ids: number[]) {
  await db.transaction(async (tx) => {
    await tx.delete(schema.planVote).where(inArray(schema.planVote.planId, ids));
    await tx.delete(schema.planReady).where(inArray(schema.planReady.planId, ids));
    await tx.delete(schema.gamePlan).where(inArray(schema.gamePlan.id, ids));
  });
}

/** On a demo, a link one visitor adds is one every visitor sees until the reset, so prep links stay as seeded */
const DEMO_LINKS = "You can't add or remove prep links on the demo.";

/** A prep link is the game's, so it's there on the game's page and for every night it's locked in */
export async function addPrepLink(gameId: number, rawUrl: string, rawLabel: string): Promise<ActionResult> {
  // Adding is anyone's; links aren't kept by who added them, so taking one off is the members'
  await requireUser();
  if (DEMO) return { ok: false, error: DEMO_LINKS };
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error();
  } catch {
    return { ok: false, error: "That doesn't look like a link." };
  }
  const game = await db.query.game.findFirst({ where: eq(schema.game.id, gameId), columns: { prepLinks: true } });
  if (!game) return { ok: false, error: "That game is gone." };
  if (game.prepLinks.some((l) => l.url === url.toString())) return { ok: false, error: "That link's already there." };
  const label = rawLabel.trim().slice(0, 80) || url.hostname.replace(/^www\./, "");
  await db.update(schema.game).set({ prepLinks: [...game.prepLinks, { label, url: url.toString() }] }).where(eq(schema.game.id, gameId));
  refresh();
  return { ok: true };
}

export async function removePrepLink(gameId: number, url: string) {
  await requireMember();
  if (DEMO) throw new Error(DEMO_LINKS);
  const game = await db.query.game.findFirst({ where: eq(schema.game.id, gameId), columns: { prepLinks: true } });
  if (!game) return;
  await db.update(schema.game).set({ prepLinks: game.prepLinks.filter((l) => l.url !== url) }).where(eq(schema.game.id, gameId));
  refresh();
}

export async function setPrepped(planId: number, ready: boolean) {
  const me = await requireNight(await planKind(planId));
  if (ready) await db.insert(schema.planReady).values({ planId, userId: me.id }).onConflictDoNothing();
  else await db.delete(schema.planReady).where(and(eq(schema.planReady.planId, planId), eq(schema.planReady.userId, me.id)));
  refresh();
}

/** Take a game off a night: a proposal withdrawn, or no longer bringing it */
export async function dropPlan(id: number) {
  const me = await requireUser();
  const plan = await db.query.gamePlan.findFirst({
    where: eq(schema.gamePlan.id, id),
    columns: { gameNightId: true, chosen: true, night: true, bringerId: true, askedId: true, createdBy: true },
  });
  // A casual account takes back only their own: a game they said they'd bring, or someone they asked
  if (me.access !== "member") {
    const own = plan?.bringerId === me.id || (plan?.askedId && plan.createdBy === me.id);
    if (plan?.night !== "casual" || !own) throw new Error("That isn't something you can do here.");
  }
  await dropPlanRows([id]);
  // Dropping the locked-in game unlocks it, which a title with the game in it follows
  if (plan?.gameNightId) syncNightPostLater(plan.gameNightId, { renamed: plan.chosen && (await titleForGame(plan.gameNightId)) });
  refresh();
}

// ---------------------------------------------------------------------------
// Tables at an event
// ---------------------------------------------------------------------------

const TableInput = z.object({
  /** Its game (a BGG id), or none while the people at it decide */
  gameId: z.number().int().positive().nullable(),
  /** "16:00" in the group's time zone, or none to start with the event */
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  /** None for the game's most players */
  seats: z.number().int().min(1).max(MAX_SEATS).nullable(),
  note: z.string().nullable(),
});

const TABLES_OFF = "The group doesn't use tables at events.";

/** A table's event gets its post updated, since it lists the tables (night-post.ts) */
async function syncTablePostLater(tableId: number) {
  const t = await db.query.eventTable.findFirst({ where: eq(schema.eventTable.id, tableId), columns: { gameNightId: true } });
  if (t) syncNightPostLater(t.gameNightId);
}

const tableKind = async (tableId: number) =>
  (
    await db
      .select({ night: schema.gameNight.night })
      .from(schema.eventTable)
      .innerJoin(schema.gameNight, eq(schema.gameNight.id, schema.eventTable.gameNightId))
      .where(eq(schema.eventTable.id, tableId))
  )[0]?.night;

/** A table and its event, refusing one on an event that's canceled or over, or one someone can't see */
async function tableFor(me: CurrentUser, tableId: number) {
  if (!TABLES) throw new Error(TABLES_OFF);
  const t = await db.query.eventTable.findFirst({ where: eq(schema.eventTable.id, tableId) });
  const n = t && (await loadNight(t.gameNightId));
  if (!t || !n || !seesNight(me, n.night)) throw new Error("That table is gone.");
  if (n.cancelled) throw new Error("That event was canceled.");
  if (n.past) throw new Error("That's been and gone.");
  return { t, n };
}

/** Its host, whoever added it, or a member (who runs events) can change a table; anyone else only sits at it */
function mayChangeTable(me: CurrentUser, t: { hostId: number | null; createdBy: string | null }) {
  return me.access === "member" || t.createdBy === me.id || (t.hostId !== null && t.hostId === me.playerId);
}

async function readTable(input: z.infer<typeof TableInput>) {
  const v = TableInput.parse(input);
  const note = v.note?.trim().replace(/\s+/g, " ").slice(0, MAX_NOTE) || null;
  // A game found on BGG that the site hasn't seen yet
  const gameId = v.gameId === null ? null : await ensureGame(v.gameId, `BGG #${v.gameId}`);
  return { gameId, startTime: v.startTime, seats: v.seats, note };
}

/**
 * Add a table to an event: anyone going can, and runs it, sitting at it first. A member can set
 * one up without going, for the people who are, and it has no host until someone takes it.
 */
export async function addTable(nightId: number, input: z.infer<typeof TableInput>): Promise<ActionResult> {
  const me = await requireNight(await nightKind(nightId));
  try {
    if (!TABLES) throw new Error(TABLES_OFF);
    const n = await loadNight(nightId);
    if (!n) throw new Error("That event is gone.");
    if (n.cancelled) throw new Error("That event was canceled.");
    if (n.findingDate) throw new Error("Tables come once its date is set.");
    if (n.past) throw new Error("That's been and gone.");
    const playerId = await playerForUser(me);
    const going = n.going.some((a) => a.playerId === playerId);
    if (!going && me.access !== "member") throw new Error("Say you're going first.");
    const v = await readTable(input);
    // A game night's first table: the game locked in is a table too, with everyone going at it,
    // since that's where they were all sitting. Whoever adds one moves to theirs below.
    const locked = n.night === "core" && n.tables.length === 0 ? n.games.find((g) => g.chosen) : null;
    if (locked && locked.game.id !== v.gameId && n.going.length) {
      const [first] = await db.insert(schema.eventTable).values({ gameNightId: n.id, gameId: locked.game.id, createdBy: me.id }).returning({ id: schema.eventTable.id });
      const now = Date.now();
      // In the order they said they're going, so the seats fill as the event's did
      await db.insert(schema.tableSeat).values(n.going.map((a, i) => ({ tableId: first.id, playerId: a.playerId, satAt: new Date(now + i) })));
    }
    const [t] = await db
      .insert(schema.eventTable)
      .values({ gameNightId: n.id, ...v, hostId: going ? playerId : null, createdBy: me.id })
      .returning({ id: schema.eventTable.id });
    if (going) {
      // Running it means sitting at it, and not at another that's on at the same time
      const now = await loadNight(n.id);
      const added = now?.tables.find((x) => x.id === t.id);
      await db.transaction(async (tx) => {
        if (now && added) await leaveClashing(tx, now, added, playerId);
        await tx.insert(schema.tableSeat).values({ tableId: t.id, playerId, satAt: new Date() });
      });
    }
  } catch (err) {
    return fail(err);
  }
  // Its post lists the tables
  syncNightPostLater(nightId);
  refresh();
  return { ok: true, message: "Table added." };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Take someone off the tables they're at that are on when `target` is */
async function leaveClashing(tx: Tx, n: NonNullable<Awaited<ReturnType<typeof loadNight>>>, target: { id: number; start: string; minutes: number | null }, playerId: number) {
  const timed = (x: { id: number; start: string; minutes: number | null }) => ({ ...x, start: new Date(x.start) });
  const mine = n.tables.filter((x) => [...x.seated, ...x.waiting].some((s) => s.playerId === playerId));
  const leaving = clashesWith(timed(target), mine.map(timed));
  if (leaving.length === 0) return;
  await tx.delete(schema.tableSeat).where(and(eq(schema.tableSeat.playerId, playerId), inArray(schema.tableSeat.tableId, leaving.map((x) => x.id))));
  // Running a table means being at it: leaving it leaves it without a host
  await tx.update(schema.eventTable).set({ hostId: null }).where(and(eq(schema.eventTable.hostId, playerId), inArray(schema.eventTable.id, leaving.map((x) => x.id))));
}

export async function updateTable(tableId: number, input: z.infer<typeof TableInput>): Promise<ActionResult> {
  const me = await requireUser();
  try {
    const { t } = await tableFor(me, tableId);
    if (!mayChangeTable(me, t)) throw new Error("Only its host can change it.");
    await db.update(schema.eventTable).set(await readTable(input)).where(eq(schema.eventTable.id, t.id));
  } catch (err) {
    return fail(err);
  }
  await syncTablePostLater(tableId);
  refresh();
  return { ok: true, message: "Saved." };
}

const SuggestedTables = z
  .array(z.object({ gameId: z.number().int().positive(), playerIds: z.array(z.number().int().positive()).min(1).max(MAX_SEATS), hostId: z.number().int().positive().nullable() }))
  .min(1)
  .max(MAX_TABLES);

/**
 * Add the tables suggested for the people going who aren't at one yet, each with its game, and sit
 * them there. Seating other people is running the event, so it's the members'; anyone can move after.
 */
export async function addSuggestedTables(nightId: number, input: z.infer<typeof SuggestedTables>): Promise<ActionResult> {
  const me = await requireMember();
  try {
    if (!TABLES) throw new Error(TABLES_OFF);
    const tables = SuggestedTables.parse(input);
    const n = await loadNight(nightId);
    if (!n) throw new Error("That event is gone.");
    if (n.cancelled || n.findingDate || n.past) throw new Error("That event can't have tables now.");
    // Only people going who aren't at a table: anyone who's sat down since keeps their seat
    const going = new Set(n.going.map((a) => a.playerId));
    const seated = new Set(n.tables.flatMap((t) => [...t.seated, ...t.waiting].map((s) => s.playerId)));
    const now = Date.now();
    let order = 0;
    await db.transaction(async (tx) => {
      for (const t of tables) {
        const who = t.playerIds.filter((id) => going.has(id) && !seated.has(id));
        if (!who.length) continue;
        const [row] = await tx
          .insert(schema.eventTable)
          .values({ gameNightId: n.id, gameId: t.gameId, hostId: t.hostId && who.includes(t.hostId) ? t.hostId : null, createdBy: me.id })
          .returning({ id: schema.eventTable.id });
        await tx.insert(schema.tableSeat).values(who.map((playerId) => ({ tableId: row.id, playerId, satAt: new Date(now + order++) })));
        for (const id of who) seated.add(id);
      }
    });
    syncNightPostLater(n.id);
  } catch (err) {
    return fail(err);
  }
  refresh();
  return { ok: true, message: "Tables added." };
}

/** Pick the game for a table that hasn't got one: from the recommendations for the people at it */
export async function setTableGame(tableId: number, gameId: number): Promise<ActionResult> {
  const me = await requireUser();
  try {
    const { t } = await tableFor(me, tableId);
    if (!mayChangeTable(me, t)) throw new Error("Only its host can change it.");
    const id = await ensureGame(z.number().int().positive().parse(gameId), `BGG #${gameId}`);
    await db.update(schema.eventTable).set({ gameId: id }).where(eq(schema.eventTable.id, t.id));
  } catch (err) {
    return fail(err);
  }
  await syncTablePostLater(tableId);
  refresh();
  return { ok: true };
}

/** Take a table away; anything played at it stays played, at no table */
export async function removeTable(tableId: number): Promise<ActionResult> {
  const me = await requireUser();
  let nightId: number;
  try {
    const { t } = await tableFor(me, tableId);
    nightId = t.gameNightId;
    if (!mayChangeTable(me, t)) throw new Error("Only its host can take it away.");
    await db.transaction(async (tx) => {
      await tx.update(schema.play).set({ tableId: null }).where(eq(schema.play.tableId, t.id));
      await tx.delete(schema.eventTable).where(eq(schema.eventTable.id, t.id));
    });
  } catch (err) {
    return fail(err);
  }
  syncNightPostLater(nightId);
  refresh();
  return { ok: true, message: "Table taken away." };
}

/**
 * Sit at a table, leaving any I'm at that's on at the same time. Someone who hasn't said they're
 * going is going now, since sitting down is coming; past the table's seats, they wait for one.
 */
export async function sitAtTable(tableId: number): Promise<ActionResult> {
  const me = await requireNight(await tableKind(tableId));
  try {
    const { t, n } = await tableFor(me, tableId);
    const playerId = await playerForUser(me);
    let night = n;
    if (!n.going.some((a) => a.playerId === playerId)) {
      const waiting = await waitingFor(n.id);
      await saveRsvp({ nightId: n.id, playerId, status: "going", via: "site" });
      syncNightPostLater(n.id, { join: playerId, waiting });
      night = (await loadNight(n.id)) ?? n;
      if (!night.going.some((a) => a.playerId === playerId)) {
        refresh();
        return { ok: false, error: "The event's full, so you're waiting for a seat there first." };
      }
    }
    const target = night.tables.find((x) => x.id === t.id);
    if (!target) throw new Error("That table is gone.");
    // Taking a seat leaves a table on at the same time; waiting for one doesn't
    const others = target.seated.filter((s) => s.playerId !== playerId).length;
    const free = target.seats === null || others < target.seats;
    await db.transaction(async (tx) => {
      if (free) await leaveClashing(tx, night, target, playerId);
      await tx.insert(schema.tableSeat).values({ tableId: t.id, playerId, satAt: new Date() }).onConflictDoNothing();
    });
  } catch (err) {
    return fail(err);
  }
  await syncTablePostLater(tableId);
  refresh();
  return { ok: true };
}

/** Get up from a table, or stop waiting for a seat at it; whoever ran it leaves it without a host */
export async function leaveTable(tableId: number): Promise<ActionResult> {
  const me = await requireNight(await tableKind(tableId));
  try {
    const { t } = await tableFor(me, tableId);
    const playerId = await playerForUser(me);
    await db.transaction(async (tx) => {
      await tx.delete(schema.tableSeat).where(and(eq(schema.tableSeat.tableId, t.id), eq(schema.tableSeat.playerId, playerId)));
      if (t.hostId === playerId) await tx.update(schema.eventTable).set({ hostId: null }).where(eq(schema.eventTable.id, t.id));
    });
  } catch (err) {
    return fail(err);
  }
  await syncTablePostLater(tableId);
  refresh();
  return { ok: true };
}

/** Host a table nobody's hosting, from a seat at it */
export async function hostTable(tableId: number): Promise<ActionResult> {
  const me = await requireNight(await tableKind(tableId));
  try {
    const { t, n } = await tableFor(me, tableId);
    const playerId = await playerForUser(me);
    if (t.hostId !== null) throw new Error("Someone's hosting it already.");
    if (!n.tables.find((x) => x.id === t.id)?.seated.some((s) => s.playerId === playerId)) throw new Error("Sit at it first.");
    await db.update(schema.eventTable).set({ hostId: playerId }).where(eq(schema.eventTable.id, t.id));
  } catch (err) {
    return fail(err);
  }
  await syncTablePostLater(tableId);
  refresh();
  return { ok: true };
}

/** Fill the discovery catalog now rather than waiting for the nightly sync. */
export async function loadCatalog(): Promise<ActionResult> {
  await requireMember();
  if (!hasBggToken()) return { ok: false, error: "This needs the site's BGG API token." };
  try {
    const { hot, top } = await refreshCatalog();
    refresh();
    return { ok: true, message: `Loaded ${hot + top} games from BGG.` };
  } catch (err) {
    return fail(err);
  }
}

/** "I'd buy this": puts a game on the buy list with my vote. */
export async function wantGame(gameId: number): Promise<ActionResult> {
  const me = await requireMember();
  const g = await db.query.game.findFirst({ where: eq(schema.game.id, gameId) });
  if (!g) return { ok: false, error: "Game not found." };
  let s = await db.query.suggestion.findFirst({ where: eq(schema.suggestion.bggId, gameId) });
  if (!s) {
    [s] = await db
      .insert(schema.suggestion)
      .values({ name: g.name, year: g.year, bggId: g.id, thumbnail: g.thumbnail, source: "member", addedBy: me.id })
      .onConflictDoUpdate({ target: schema.suggestion.name, set: { bggId: g.id, dismissed: false, source: "member", forUserId: null, night: null } })
      .returning();
  } else if (s.source !== "member") {
    // Left from before the buy list was members' only (an old deploy's last minute): it's mine now
    await db.update(schema.suggestion).set({ source: "member", addedBy: me.id, reason: null, forUserId: null, night: null, dismissed: false }).where(eq(schema.suggestion.id, s.id));
  } else if (s.dismissed) {
    await db.update(schema.suggestion).set({ dismissed: false }).where(eq(schema.suggestion.id, s.id));
  }
  await db
    .insert(schema.suggestionVote)
    .values({ suggestionId: s.id, userId: me.id, value: 1 })
    .onConflictDoUpdate({ target: [schema.suggestionVote.suggestionId, schema.suggestionVote.userId], set: { value: 1 } });
  refresh();
  return { ok: true, message: `${g.name} is on the buy list.` };
}

/** Take back my "Want it". Once nobody wants a game, it comes off the buy list. */
export async function unwantGame(gameId: number): Promise<ActionResult> {
  const me = await requireMember();
  const s = await db.query.suggestion.findFirst({ where: eq(schema.suggestion.bggId, gameId) });
  if (!s) return { ok: true };
  await db.delete(schema.suggestionVote).where(and(eq(schema.suggestionVote.suggestionId, s.id), eq(schema.suggestionVote.userId, me.id)));
  const stillWanted = await db.$count(schema.suggestionVote, and(eq(schema.suggestionVote.suggestionId, s.id), eq(schema.suggestionVote.value, 1)));
  if (!stillWanted) await db.update(schema.suggestion).set({ dismissed: true }).where(eq(schema.suggestion.id, s.id));
  refresh();
  return { ok: true, message: stillWanted ? "Your vote's off it." : "Off the buy list." };
}

/** Take a game off the buy list for everyone: its votes go, and it comes off the list. */
export async function takeOffBuyList(suggestionId: number): Promise<ActionResult> {
  await requireMember();
  const s = await db.query.suggestion.findFirst({ where: eq(schema.suggestion.id, suggestionId) });
  if (!s) return { ok: true };
  await db.transaction(async (tx) => {
    await tx.delete(schema.suggestionVote).where(eq(schema.suggestionVote.suggestionId, s.id));
    await tx.update(schema.suggestion).set({ dismissed: true }).where(eq(schema.suggestion.id, s.id));
  });
  refresh();
  return { ok: true, message: `${s.name} is off the buy list.` };
}

async function findOnBgg(name: string) {
  try {
    const [hit] = await searchGames(name);
    if (!hit) return null;
    const [d] = await fetchGameDetails([hit.id]);
    if (!d) return null;
    // Stored so the game can be scored against everyone's taste
    await upsertGameDetails([d]);
    return { id: hit.id, name: d.name, year: d.year, thumbnail: d.thumbnail };
  } catch {
    return null;
  }
}

export async function addSuggestion(_prev: ActionResult | null, form: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const name = String(form.get("name") ?? "").trim();
  const reason = String(form.get("reason") ?? "").trim() || null;
  if (!name) return { ok: false, error: "Which game?" };
  const match = hasBggToken() ? await findOnBgg(name) : null;
  const [row] = await db
    .insert(schema.suggestion)
    .values({
      name: match?.name ?? name,
      year: match?.year,
      bggId: match?.id,
      thumbnail: match?.thumbnail,
      reason,
      source: "member",
      addedBy: me.id,
    })
    .onConflictDoNothing()
    .returning({ id: schema.suggestion.id });
  if (!row) return { ok: false, error: `${match?.name ?? name} is already on the list.` };
  await db.insert(schema.suggestionVote).values({ suggestionId: row.id, userId: me.id, value: 1 });
  refresh();
  return { ok: true, message: `Added ${match?.name ?? name}.` };
}
