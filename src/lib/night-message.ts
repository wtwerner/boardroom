/**
 * A night's post in its events channel, as a Components V2 message: when and where, who's
 * coming, the plan so far, and buttons to answer or edit it. Discord shows each person the
 * time in their own time zone. Pure so it can be tested; night-post.ts sends it.
 */

import type { Night } from "@/db/enums";
import { type AppEmoji, buttonEmoji, icon } from "./icons";
import { type TableBrief, showTimes, tableLine } from "./table-text";
import { type Action, actionId } from "./interactions";
import {
  ACTION_ROW,
  BUTTON,
  COMPONENTS_V2,
  CONTAINER,
  type Component,
  LINK_BUTTON_STYLE,
  NIGHT_ACCENT,
  SECONDARY,
  SECTION,
  SEPARATOR,
  TEXT,
  THUMBNAIL,
  escape,
} from "./discord-components";

/** Grey for a night that was cancelled */
export const CANCELLED_ACCENT = 0x8a8f98;

export type CardPerson = { name: string; discordId?: string | null; guests?: number };
export type CardGame = { name: string; bggId?: number | null; imageUrl?: string | null };

export type NightCard = {
  id: number;
  title: string;
  /** ISO timestamp */
  startsAt: string;
  location: string | null;
  /** How it repeats ("Every week"), or nothing when it doesn't */
  repeats?: string | null;
  capacity: number | null;
  cancelled: boolean;
  kind: Night;
  /** What this kind of night is called, when the group has more than one kind */
  kindName: string | null;
  going: CardPerson[];
  maybe: CardPerson[];
  declined: CardPerson[];
  /** Said they're going once the seats were full, in line for one */
  waitlist?: CardPerson[];
  /** Others coming who aren't named, counted on the site */
  others: number;
  plan:
    | { kind: "vote"; lockedIn: CardGame | null; proposals: (CardGame & { votes: number })[] }
    /** asked: someone asked to bring it who hasn't answered yet */
    | { kind: "bring"; games: (CardGame & { bringer: CardPerson | null; asked?: CardPerson | null })[] };
  /** Its tables, when the group uses them and it has some: they stand in for the game voted on */
  tables?: TableBrief[];
  /** The night's page, for the Plan it button. Left off where most people can't open the site. */
  planUrl: string | null;
  siteName: string;
  /** The bot's own emoji, once uploaded; plain emoji without them */
  emoji?: AppEmoji;
  /** Posted in a forum, whose post title is the night's title already */
  inForum?: boolean;
};

export function buildNightMessage(n: NightCard, ping?: NightPing | null): { flags: number; components: Component[] } {
  const e = n.emoji ?? {};
  const unix = Math.floor(Date.parse(n.startsAt) / 1000);
  // A forum shows the title above the post, so the card doesn't say it again
  const title = n.inForum ? (n.cancelled ? `${icon(e, "cancelled")} **Canceled**` : null) : n.cancelled ? `## ~~${escape(n.title)}~~\n${icon(e, "cancelled")} **Canceled**` : `## ${escape(n.title)}`;
  const kind = shownKind(n.title, n.kindName);
  const lockedIn = n.plan.kind === "vote" ? n.plan.lockedIn : null;
  // The kind of night goes after the place, or on a small line of its own without one
  const place = n.location ? [`${icon(e, "place")} ${escape(n.location)}`, kind].filter(Boolean).join(" · ") : kind && `-# ${kind}`;
  // The symbols say what each line is, so no headings; when and how soon share a line
  const facts = [`${icon(e, "date")} <t:${unix}:F> · <t:${unix}:R>`, place, !n.cancelled && n.repeats && `${icon(e, "repeat")} ${n.repeats}`].filter(Boolean).join("\n");
  const top = [title, facts].filter(Boolean).join("\n");

  const card: Component[] = [
    lockedIn?.imageUrl ? withBox(top, lockedIn.name, lockedIn.imageUrl) : { type: TEXT, content: top },
    { type: SEPARATOR, divider: true, spacing: 1 },
    { type: TEXT, content: answers(n, e) },
    { type: SEPARATOR, divider: true, spacing: 1 },
    // With tables, they're the plan on a night that votes; a bring list still says who's bringing what
    ...(n.tables?.length && n.plan.kind === "vote" ? [] : planComponents(n.plan, e)),
    ...(n.tables?.length ? [{ type: TEXT, content: tablesBlock(n.tables, e) }] : []),
  ];

  return {
    flags: COMPONENTS_V2,
    components: [
      // Above the card, on the first post only: edits drop it, and never ping
      ...(ping ? [{ type: TEXT, content: ping.text }] : []),
      { type: CONTAINER, accent_color: n.cancelled ? CANCELLED_ACCENT : NIGHT_ACCENT[n.kind], components: card },
      ...nightRows(n, e).map((components) => ({ type: ACTION_ROW, components })),
    ],
  };
}

/** Each table on a line in a quote, its time first when they don't all start together */
function tablesBlock(tables: TableBrief[], e: AppEmoji) {
  const withTime = showTimes(tables);
  return `${icon(e, "players")} **Tables** · ${tables.length}\n${tables.map((t) => `> ${escape(tableLine(t, withTime))}`).join("\n")}`;
}

/** How many are going, out of the seats when there's a limit: "5", "5 of 6 seats", "6 of 6 seats, full" */
const seats = (n: NightCard, count: number) => (n.capacity ? `${count} of ${n.capacity} seats${count >= n.capacity ? ", full" : ""}` : `${count}`);

/** Everyone going, with their guests and the others counted on the site */
const headcount = (n: NightCard) => n.going.reduce((sum, p) => sum + 1 + (p.guests ?? 0), 0) + n.others;

/**
 * The copy of the post in its thread, where its buttons work (night-post.ts): Discord already
 * shows the post at the top of the thread, so the copy is only a count of answers and the
 * buttons, and doesn't read as the post twice. The site's link is left off: links do work on
 * the post above it.
 */
export function buildNightThreadCopy(n: NightCard): { flags: number; components: Component[] } {
  const e = n.emoji ?? {};
  const tally = n.cancelled ? `${icon(e, "cancelled")} Canceled` : answerTally(n, e);
  return {
    flags: COMPONENTS_V2,
    components: [{ type: TEXT, content: `-# ${tally}` }, ...nightRows({ ...n, planUrl: null }, e).map((components) => ({ type: ACTION_ROW, components }))],
  };
}

/** How many have answered each way, on one line: "✅ 3/6 going · ❔ 1 maybe". Answers nobody's given are left off. */
export function answerTally(n: NightCard, e: AppEmoji) {
  return [
    `${icon(e, "going")} ${headcount(n)}${n.capacity ? `/${n.capacity}` : ""} going`,
    n.waitlist?.length && `${icon(e, "countdown")} ${n.waitlist.length} waiting`,
    n.maybe.length && `${icon(e, "maybe")} ${n.maybe.length} maybe`,
    n.declined.length && `${icon(e, "declined")} ${n.declined.length} can't`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The answers, as only the symbols the card heads their lists with, then Games while a core night
 * is choosing its game, More (what fewer people use, in a menu only they see) and the site. A row
 * holds five, so with Games the site's link is under them.
 */
function nightRows(n: NightCard, e: AppEmoji): Component[][] {
  if (n.cancelled) return [];
  const choosing = n.plan.kind === "vote" && !n.plan.lockedIn;
  const buttons = [
    button({ kind: "rsvp", nightId: n.id, status: "going" }, null, buttonEmoji(e, "going")),
    button({ kind: "rsvp", nightId: n.id, status: "maybe" }, null, buttonEmoji(e, "maybe")),
    button({ kind: "rsvp", nightId: n.id, status: "declined" }, null, buttonEmoji(e, "declined")),
    ...(choosing ? [button({ kind: "games", nightId: n.id }, "Games", buttonEmoji(e, "vote"))] : []),
    { type: BUTTON, style: SECONDARY, label: "More", custom_id: actionId({ kind: "more", nightId: n.id }) },
    ...(n.planUrl ? [{ type: BUTTON, style: LINK_BUTTON_STYLE, label: `Plan it in ${n.siteName}`.slice(0, 80), url: n.planUrl }] : []),
  ];
  return [buttons.slice(0, 5), buttons.slice(5)].filter((row) => row.length);
}

/**
 * What More on a night's post opens, only for whoever tapped it: answering for someone else and
 * the calendar for anyone who can answer, editing and finding a new date for members too
 */
export function buildMoreMenu(n: { id: number; title: string; emoji?: AppEmoji }, may: { answer: boolean; organize: boolean }): { components: Component[] } {
  const e = n.emoji ?? {};
  const buttons = [
    may.answer && button({ kind: "for", nightId: n.id }, "Someone else…", buttonEmoji(e, "someone")),
    button({ kind: "calendar", nightId: n.id }, "Add to calendar", buttonEmoji(e, "date")),
    may.organize && button({ kind: "edit", nightId: n.id }, "Edit", buttonEmoji(e, "edit")),
    may.organize && button({ kind: "refind", nightId: n.id }, "Find a new date", buttonEmoji(e, "date")),
  ].filter((b): b is Component => Boolean(b));
  return { components: [{ type: TEXT, content: `-# ${escape(n.title)}` }, { type: ACTION_ROW, components: buttons }] };
}

/** The kind of night to show under the title, escaped, unless the title says it already ("Casual Night") */
export function shownKind(title: string, kindName: string | null) {
  return kindName && !title.toLowerCase().includes(kindName.toLowerCase()) ? escape(kindName) : null;
}

/** A line for each answer, its names after the count, so a full night doesn't make a long post */
function answers(n: NightCard, e: AppEmoji) {
  const line = (heading: string, names: string) => (names ? `${heading}${GAP}${names}` : heading);
  const names = (people: CardPerson[]) => people.map(person).join(", ");
  const others = n.others ? `${n.going.length ? "and " : ""}${n.others} ${n.others === 1 ? "other" : "others"}` : null;
  return [
    line(`${icon(e, "going")} **Going** · ${seats(n, headcount(n))}`, [names(n.going), others].filter(Boolean).join(" ")),
    n.waitlist?.length && line(`${icon(e, "countdown")} **Waiting for a seat** · ${n.waitlist.length}`, names(n.waitlist)),
    n.maybe.length && line(`${icon(e, "maybe")} **Maybe** · ${n.maybe.length}`, names(n.maybe)),
    n.declined.length && line(`${icon(e, "declined")} **Can't make it** · ${n.declined.length}`, names(n.declined)),
  ]
    .filter(Boolean)
    .join("\n");
}

/** An em space, to set names apart from their count */
const GAP = "\u2003";

/** Text with a game's box beside it */
export function withBox(content: string, name: string, imageUrl: string): Component {
  return { type: SECTION, components: [{ type: TEXT, content }], accessory: { type: THUMBNAIL, media: { url: imageUrl }, description: name } };
}

/** What's left of a post whose night was deleted, where the post itself can't be */
export function goneMessage() {
  return { flags: COMPONENTS_V2, components: [{ type: CONTAINER, accent_color: CANCELLED_ACCENT, components: [{ type: TEXT, content: "This event was deleted or moved." }] }] };
}

/** What's left of a post whose night moved to another channel, pointing to where it is now */
export function movedMessage(url: string | null) {
  const text = url ? `This event moved: [answer and talk it over in its new post](${url}).` : "This event moved to another channel.";
  return { flags: COMPONENTS_V2, components: [{ type: CONTAINER, accent_color: CANCELLED_ACCENT, components: [{ type: TEXT, content: text }] }] };
}

/**
 * What the night's thread is called: the night's title, with its date ("10/29 Game Night").
 * A title that doesn't start with its date gets it in front, so threads list in date order by
 * eye ("10/29 Thursday heavy"). 100 characters at most.
 */
export function threadName(title: string, startsAt: string, timeZone: string) {
  const [m, d, y] = new Date(startsAt).toLocaleDateString("en-US", { timeZone, month: "numeric", day: "numeric", year: "numeric" }).split("/");
  const dated = new RegExp(`^0?${m}/0?${d}(/(${y}|${y.slice(2)}))?(\\s|$)`).test(title);
  return (dated ? title : `${m}/${d} ${title}`).slice(0, 100);
}

/**
 * Who a night's first post pings, from the group's setting: "here", "everyone", or a role
 * id. Null for none (or a setting that's none of those).
 */
export function nightPing(setting: string | undefined): NightPing | null {
  const s = setting?.trim();
  if (s === "here" || s === "everyone") return { text: `@${s}`, allowedMentions: { parse: ["everyone"] } };
  if (s && /^\d{17,20}$/.test(s)) return { text: `<@&${s}>`, allowedMentions: { parse: [], roles: [s] } };
  return null;
}

export type NightPing = { text: string; allowedMentions: { parse: "everyone"[]; roles?: string[] } };

/** Said in the thread when a night moves, so people following it notice */
export function changeNote(
  before: { startsAt: string; location: string | null; title: string },
  after: { startsAt: string; location: string | null; title: string },
  by: CardPerson,
  e: AppEmoji = {},
) {
  const unix = Math.floor(Date.parse(after.startsAt) / 1000);
  const changes = [
    before.startsAt !== after.startsAt && `${icon(e, "date")} now <t:${unix}:F> (<t:${unix}:R>)`,
    (before.location ?? "") !== (after.location ?? "") && `${icon(e, "place")} ${after.location ? `now at ${escape(after.location)}` : "no place set now"}`,
    before.title !== after.title && `${icon(e, "edit")} now called ${escape(after.title)}`,
  ].filter(Boolean);
  return changes.length ? `${person(by)} changed the event:\n${changes.join("\n")}` : null;
}

export function person(p: CardPerson) {
  const name = p.discordId ? `<@${p.discordId}>` : escape(p.name);
  return p.guests ? `${name} +${p.guests}` : name;
}

function button(action: Action, label: string | null, emoji: { id?: string; name: string }): Component {
  return { type: BUTTON, style: SECONDARY, ...(label ? { label } : {}), custom_id: actionId(action), emoji };
}

export function link(g: CardGame) {
  return g.bggId ? `[${escape(g.name)}](https://boardgamegeek.com/boardgame/${g.bggId})` : escape(g.name);
}

function planComponents(plan: NightCard["plan"], e: AppEmoji): Component[] {
  const text = (content: string): Component => ({ type: TEXT, content });
  if (plan.kind === "bring") {
    const heading = `${icon(e, "bringing")} **Bringing**`;
    if (!plan.games.length) return [text(`${heading}\n-# Nobody's said what they're bringing yet`)];
    // A line per person bringing, then games asked for, then games nobody's named as bringing
    const byBringer = new Map<string, { bringer: CardPerson; games: CardGame[] }>();
    const asked: string[] = [];
    const unclaimed: CardGame[] = [];
    for (const g of plan.games) {
      if (!g.bringer && g.asked) asked.push(`-# Asked ${person(g.asked)} · ${plain(g)}`);
      else if (!g.bringer) unclaimed.push(g);
      else {
        const key = g.bringer.discordId ?? g.bringer.name;
        const entry = byBringer.get(key);
        if (entry) entry.games.push(g);
        else byBringer.set(key, { bringer: g.bringer, games: [g] });
      }
    }
    // Game names stay plain here: links beside the mentions make the list hard to read
    const lines = [...[...byBringer.values()].map((b) => `${person(b.bringer)} · ${b.games.map(plain).join(", ")}`), ...asked, ...unclaimed.map(plain)];
    return [text(`${heading}\n${lines.join("\n")}`)];
  }
  if (plan.lockedIn) return [text(`${icon(e, "playing")} **Playing**\n${link(plan.lockedIn)}`)];
  if (!plan.proposals.length) return [text(`${icon(e, "vote")} **The game**\n-# Nothing proposed yet`)];
  // Every game, a line for each count of votes: a long list stays short, and nothing proposed is hidden
  const sorted = [...plan.proposals].sort((a, b) => b.votes - a.votes);
  const shown = sorted.slice(0, MAX_PROPOSALS);
  const more = sorted.length - shown.length;
  const counts = [...new Set(shown.map((g) => g.votes))];
  const votes = (n: number) => (n ? `${n} ${n === 1 ? "vote" : "votes"}` : "No votes yet");
  const lines = counts.map((c) => `**${votes(c)}**${GAP}${shown.filter((g) => g.votes === c).map(plain).join(", ")}`);
  return [text(`${icon(e, "vote")} **Proposed** · ${sorted.length}\n${lines.join("\n")}${more > 0 ? `\n-# and ${more} more` : ""}`)];
}

/** The most games a post names, so its text stays well inside Discord's 4,000 characters */
const MAX_PROPOSALS = 25;

const plain = (g: CardGame) => escape(g.name);

/** "🎟️ A seat opened up: @Casey, you're going." for whoever was waiting and got one, pinging them */
export function seatOpenedNote(seated: CardPerson[]) {
  const names = seated.map((p) => person({ ...p, guests: 0 }));
  const who = names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return {
    content: `🎟️ ${seated.length === 1 ? "A seat opened up" : "Seats opened up"}: ${who}, you're going.`,
    users: seated.flatMap((p) => (p.discordId ? [p.discordId] : [])),
  };
}
