/**
 * The nudges around a night Boardroom runs: a reminder in its channel a few hours before it
 * starts, pinging whoever's going or a maybe, a DM the morning after asking whoever made it to
 * log what was played, and after a casual night, a DM asking everyone with an account who played
 * to rate the games they haven't. When each is due and what it says; pure, so it's tested. nudge-post.ts
 * sends them.
 */

import type { RsvpStatus } from "@/db/enums";
import { escape } from "./discord-components";
import { andList } from "./text";
import { type TableBrief, showTimes, tableLine } from "./table-text";

const HOUR = 3_600_000;
/** A night's page turns into what was played this long after it starts */
const PAST_AFTER_MS = 12 * HOUR;
/** The morning-after DM goes between these hours in the group's time zone, so it never wakes anyone */
const NUDGE_FROM_HOUR = 10;
const NUDGE_UNTIL_HOUR = 21;
/** Nights longer ago than this aren't nudged about, so turning this on doesn't DM about last month */
const NUDGE_WITHIN_MS = 3 * 24 * HOUR;

export type NudgeNight = { startsAt: Date; date: string | null; createdAt: Date; cancelled: boolean };

/**
 * Whether a night's reminder is due: it starts within `hours`, and it was made before then
 * (a night made an hour before it starts doesn't need reminding about).
 */
export function reminderDue(n: NudgeNight, now: Date, hours: number) {
  if (hours <= 0 || n.cancelled) return false;
  const from = n.startsAt.getTime() - hours * HOUR;
  return now.getTime() >= from && now < n.startsAt && n.createdAt.getTime() < from;
}

/**
 * Whether to ask for a night's plays now: the morning after (in the group's time zone) or
 * later, once its page has turned into what was played, and not long ago. Whether anything's been logged
 * is the caller's to check.
 */
export function logNudgeDue(n: NudgeNight, now: Date, timeZone: string) {
  if (n.cancelled || !n.date) return false;
  const since = now.getTime() - n.startsAt.getTime();
  if (since < PAST_AFTER_MS || since > NUDGE_WITHIN_MS) return false;
  const today = now.toLocaleDateString("en-CA", { timeZone });
  const hour = Number(now.toLocaleString("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }));
  return today > n.date && hour >= NUDGE_FROM_HOUR && hour < NUDGE_UNTIL_HOUR;
}

export type ReminderPerson = { name: string; discordId: string | null };
/** Someone who answered for the night; the reminder pings whoever's going or a maybe */
export type ReminderAnswer = ReminderPerson & { status: RsvpStatus };

const mention = (p: ReminderPerson) => (p.discordId ? `<@${p.discordId}>` : escape(p.name));

/**
 * "⏰ Thursday heavy starts in 3 hours", reminding whoever said they'd bring games to bring them
 * (the post says which), then pinging everyone else going or a maybe who's in Discord, under the
 * symbols the post heads those lists with: "✅ Also going: @Riley · ❔ Maybe: @Sam"
 */
export function reminderMessage(n: { title: string; startsAt: Date; location: string | null; people: ReminderAnswer[]; bringing?: ReminderPerson[]; tables?: TableBrief[] }) {
  const unix = Math.floor(n.startsAt.getTime() / 1000);
  const bringers = [...new Map((n.bringing ?? []).map((b) => [b.discordId ?? b.name, b])).values()];
  const bringerIds = new Set(bringers.flatMap((b) => (b.discordId ? [b.discordId] : [])));
  // Each person in Discord once, and not again if they're bringing games
  const answered = new Map<string, ReminderAnswer>();
  for (const p of n.people) if (p.discordId && !bringerIds.has(p.discordId) && !answered.has(p.discordId)) answered.set(p.discordId, p);
  const going = [...answered.values()].filter((p) => p.status === "going");
  const maybe = [...answered.values()].filter((p) => p.status === "maybe");
  const lines = [
    `⏰ **${escape(n.title)}** starts <t:${unix}:R>, at <t:${unix}:t>${n.location ? ` · 📍 ${escape(n.location)}` : ""}`,
    bringers.length && `🎲 Don't forget your games: ${andList(bringers.map(mention))}`,
    [going.length && `✅ ${bringers.length ? "Also going" : "Going"}: ${andList(going.map(mention))}`, maybe.length && `❔ Maybe: ${andList(maybe.map(mention))}`]
      .filter(Boolean)
      .join(" · "),
    // With tables, where they are, so people know where to sit (or that one needs them)
    n.tables?.length && `🎲 Tables: ${n.tables.map((t) => escape(tableLine(t, showTimes(n.tables!)))).join(" | ")}`,
  ];
  return {
    body: { content: lines.filter(Boolean).join("\n") },
    allowedMentions: { parse: [] as [], users: [...bringerIds, ...answered.keys()] },
  };
}

/** The DM to whoever made a night, once it's over and nothing's been logged for it */
export function logNudgeDm(n: { title: string; url: string | null; siteName: string }) {
  const how = "Who said they were going is filled in: tick the games you played and add any that weren't on the list.";
  return {
    content: [
      `How did **${escape(n.title)}** go? Nothing's logged for it yet.`,
      n.url ? `[Log what you played](<${n.url}>). ${how}` : `Log what you played on its page in ${escape(n.siteName)}. ${how}`,
    ].join("\n"),
  };
}

/**
 * After a casual night, who to ask to rate what they played: everyone with an account at its
 * plays, with the games (each once, in the order played) they haven't rated. Anyone who's rated
 * them all isn't asked. `rated` is each person's games with a rating.
 */
export function rateNudges(plays: { gameId: number | null; name: string; userIds: string[] }[], rated: Map<string, Set<number>>) {
  const asks = new Map<string, Map<number, string>>();
  for (const p of plays) {
    if (p.gameId === null) continue;
    for (const userId of p.userIds) {
      if (rated.get(userId)?.has(p.gameId)) continue;
      const games = asks.get(userId) ?? new Map<number, string>();
      games.set(p.gameId, p.name);
      asks.set(userId, games);
    }
  }
  return [...asks].map(([userId, games]) => ({ userId, games: [...games.values()] }));
}

/** The DM asking someone to rate the games they played at a casual night */
export function rateNudgeDm(n: { title: string; games: string[]; url: string | null; siteName: string }) {
  const them = n.games.length === 1 ? "it" : "them";
  const why = "A tap each, so the next one is planned with what you like in mind.";
  return {
    content: [
      `Thanks for coming to **${escape(n.title)}**. What did you think of ${andList(n.games.map(escape))}?`,
      n.url ? `[Rate ${them}](<${n.url}>). ${why}` : `Rate ${them} on ${escape(n.siteName)}. ${why}`,
    ].join("\n"),
  };
}
