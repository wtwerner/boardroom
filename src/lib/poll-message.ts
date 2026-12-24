/**
 * The post of a night that's finding its date, as a Components V2 message: each date on offer
 * (in each reader's own time zone) with who can come and a button to say it works, then buttons
 * to suggest another, set one, say none work, or call it off (and reopen it). Once its date's
 * set, the same post is the night's card (night-message.ts). Pure so it can be tested;
 * night-post.ts sends it.
 */

import type { DateAnswer, Night } from "@/db/enums";
import { type AppEmoji, buttonEmoji, icon } from "./icons";
import { type Action, actionId } from "./interactions";
import { type CardPerson, type NightPing, person, shownKind } from "./night-message";
import { andList } from "./text";
import type { Verdict } from "./date-answers";
import { ACTION_ROW, BUTTON, COMPONENTS_V2, CONTAINER, type Component, LINK_BUTTON_STYLE, NIGHT_ACCENT, SECONDARY, SECTION, SEPARATOR, STRING_SELECT, TEXT, escape } from "./discord-components";

/** Grey for a night called off before it had a date */
const DONE_ACCENT = 0x8a8f98;

export type PollDate = {
  id: number;
  /** ISO timestamp */
  startsAt: string;
  past: boolean;
  /** It was set, then fell through */
  fellThrough?: boolean;
  /** It works for them */
  yes: CardPerson[];
  /** It works if they have to */
  maybe: CardPerson[];
  /** Every member can come, it's the best so far, or too few can */
  verdict?: Verdict | null;
};

export type PollCard = {
  /** The poll's id, which its buttons carry */
  id: number;
  title: string;
  location: string | null;
  /** Called off, or every date went by without one being set */
  status: "open" | "cancelled" | "closed";
  kind: Night;
  /** What the kind of night is called, when the group has more than one kind */
  kindName: string | null;
  dates: PollDate[];
  /** How many members have answered, of how many, and who it's waiting on; null with no members to wait on */
  progress?: { answered: number; of: number; waiting: CardPerson[] } | null;
  /** The fewest who need to be able to come, for "too few" */
  min?: number;
  /** When it should be decided by (ISO), if whoever started it said */
  decideBy?: string | null;
  /** The night's page, where the dates can be answered too */
  pollUrl: string | null;
  siteName: string;
  emoji?: AppEmoji;
  /** Posted in a forum, whose post title is the night's title already */
  inForum?: boolean;
};

const unix = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const onOffer = (d: PollDate) => !d.past && !d.fellThrough;

/** Discord's most components in a message, counting each one inside another */
const MAX_PARTS = 40;

function countParts(components: Component[]): number {
  return components.reduce<number>((n, c) => {
    const node = c as { accessory?: Component; components?: Component[] };
    return n + 1 + (node.accessory ? countParts([node.accessory]) : 0) + countParts(node.components ?? []);
  }, 0);
}

/**
 * The post, with Works, If I have to and Can't under each date on offer; when there are too many
 * dates for those to fit Discord's 40 components, Works for me beside each instead, and My
 * answers for the rest
 */
export function buildPollMessage(p: PollCard, ping?: NightPing | null): { flags: number; components: Component[] } {
  return pollMessage(p, ping, threeFit(p));
}

/** Whether three buttons a date fit the post, counting the ping the first post has so it reads the same after */
const threeFit = (p: PollCard) => countParts(pollMessage(p, { text: "", allowedMentions: { parse: [] } }, true).components) <= MAX_PARTS;

function pollMessage(p: PollCard, ping: NightPing | null | undefined, three: boolean): { flags: number; components: Component[] } {
  const e = p.emoji ?? {};
  const open = p.status === "open";
  // A forum shows the title above the post, so the card doesn't say it again
  const off = `${icon(e, "cancelled")} **Called off**`;
  const title = p.inForum ? (p.status === "cancelled" ? off : null) : p.status === "cancelled" ? `## ~~${escape(p.title)}~~\n${off}` : `## ${escape(p.title)}`;
  const sub = ["Date TBD", shownKind(p.title, p.kindName)].filter(Boolean).join(" · ");
  const intro = [
    p.location && `${icon(e, "place")} ${escape(p.location)}`,
    open && (three ? "Say **Works**, **If I have to** or **Can't** on each date. Any you leave count as can't." : "Tap **Works for me** on each date you could make. The rest count as can't."),
    open && progressLine(p),
    open && p.decideBy && `-# Decide by <t:${unix(p.decideBy)}:D>`,
    p.status === "closed" && "-# Every date's gone by. Suggest another, or call it off.",
  ].filter(Boolean);
  const done = doneLines(p.dates);

  const card: Component[] = [
    { type: TEXT, content: [title, `-# ${sub}`].filter(Boolean).join("\n") },
    ...(intro.length ? [{ type: TEXT, content: intro.join("\n") }] : []),
    { type: SEPARATOR, divider: true, spacing: 1 },
    ...p.dates.filter(onOffer).flatMap((d) => dateRow(d, open, e, p.min, three)),
    ...(done ? [{ type: TEXT, content: done }] : []),
  ];

  const row = pollRow(p, e);
  return {
    flags: COMPONENTS_V2,
    components: [
      // Above the card, on the first post only: edits drop it, and never ping
      ...(ping ? [{ type: TEXT, content: ping.text }] : []),
      { type: CONTAINER, accent_color: open || p.status === "closed" ? NIGHT_ACCENT[p.kind] : DONE_ACCENT, components: card },
      ...(row.length ? [{ type: ACTION_ROW, components: row }] : []),
    ],
  };
}

/** "-# 4 of 6 answered · waiting on @Alex and @Casey", or that everyone has. Mentions in a post don't ping once it's up. */
function progressLine(p: PollCard) {
  if (!p.progress?.of) return null;
  const { answered, of, waiting } = p.progress;
  if (!waiting.length) return "-# Everyone's answered";
  return `-# ${answered} of ${of} answered · waiting on ${andList(waiting.map(person))}`;
}

/** What a verdict adds after a date's count */
export function verdictLabel(v: Verdict | null | undefined, min = 1) {
  if (v === "everyone") return "everyone can come";
  if (v === "best") return "best so far";
  if (v === "few") return `too few (needs ${min})`;
  return null;
}

/**
 * How many can come to a date and how it stands, without saying it twice: "3 can come · best so
 * far", "everyone can come (4)", or in the thread's copy just the number before the standing
 */
function comingLine(d: PollDate, min?: number, words = true) {
  const n = d.yes.length + d.maybe.length;
  if (d.verdict === "everyone") return `everyone can come (${n})`;
  const verdict = verdictLabel(d.verdict, min);
  return [words ? `${n} can come` : `${n}`, verdict].filter(Boolean).join(" · ");
}

/** Dates no longer on offer, a line each and small, so a long poll still fits a message */
function doneLines(dates: PollDate[]) {
  const fell = dates.filter((d) => d.fellThrough);
  const gone = dates.filter((d) => d.past && !d.fellThrough);
  return [
    ...fell.map((d) => `-# ~~<t:${unix(d.startsAt)}:F>~~ fell through`),
    gone.length ? `-# Gone by: ${gone.map((d) => `<t:${unix(d.startsAt)}:f>`).join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The copy of the post in its thread, where its buttons work (night-post.ts): Discord already
 * shows the post at the top of the thread, so the copy is only each date on offer with how many
 * can come, and the buttons, and doesn't read as the post twice. The site's link is left off:
 * links do work on the post above it.
 */
export function buildPollThreadCopy(p: PollCard): { flags: number; components: Component[] } {
  return pollThreadCopy(p, threeFit(p));
}

function pollThreadCopy(p: PollCard, three: boolean): { flags: number; components: Component[] } {
  const e = p.emoji ?? {};
  const row = pollRow({ ...p, pollUrl: null }, e);
  const dates: Component[] =
    p.status === "open"
      ? p.dates.filter(onOffer).flatMap((d) => {
          const content = `${icon(e, "date")} <t:${unix(d.startsAt)}:F> · ${comingLine(d, p.min, false)}`;
          return three
            ? [{ type: TEXT, content }, answerRow(d.id, e)]
            : [{ type: SECTION, components: [{ type: TEXT, content }], accessory: button({ kind: "pollVote", optionId: d.id }, "Works for me", buttonEmoji(e, "going")) }];
        })
      : [{ type: TEXT, content: p.status === "cancelled" ? `-# ${icon(e, "cancelled")} Called off` : "-# Every date's gone by" }];
  return { flags: COMPONENTS_V2, components: [...dates, ...(row.length ? [{ type: ACTION_ROW, components: row }] : [])] };
}

/** Works, If I have to and Can't, under one date on offer */
function answerRow(optionId: number, e: AppEmoji): Component {
  return {
    type: ACTION_ROW,
    components: [
      button({ kind: "pollVote", optionId, answer: "yes" }, "Works", buttonEmoji(e, "going")),
      button({ kind: "pollVote", optionId, answer: "maybe" }, "If I have to", buttonEmoji(e, "maybe")),
      button({ kind: "pollVote", optionId, answer: "no" }, "Can't", buttonEmoji(e, "declined")),
    ],
  };
}

/** The buttons under the dates: suggest, set, none work or call off while it's open; reopen once it's called off */
function pollRow(p: PollCard, e: AppEmoji): Component[] {
  const site = p.pollUrl ? [{ type: BUTTON, style: LINK_BUTTON_STYLE, label: `Open in ${p.siteName}`.slice(0, 80), url: p.pollUrl }] : [];
  if (p.status === "open") {
    return [
      button({ kind: "pollAdd", pollId: p.id }, "Suggest a date", buttonEmoji(e, "edit")),
      button({ kind: "pollPick", pollId: p.id }, "Set the date", buttonEmoji(e, "date")),
      button({ kind: "pollMine", pollId: p.id }, "My answers", buttonEmoji(e, "maybe")),
      button({ kind: "pollOff", pollId: p.id }, "Call it off", buttonEmoji(e, "cancelled")),
      ...site,
    ];
  }
  if (p.status === "closed") {
    return [button({ kind: "pollAdd", pollId: p.id }, "Suggest a date", buttonEmoji(e, "edit")), button({ kind: "pollOff", pollId: p.id }, "Call it off", buttonEmoji(e, "cancelled")), ...site];
  }
  // Called off by mistake, or plans changed back: it can open again while a date's still coming up
  return p.dates.some(onOffer) ? [button({ kind: "pollReopen", pollId: p.id }, "Reopen", buttonEmoji(e, "vote"))] : [];
}

/**
 * One date on offer: when, how many can come and who, with Works, If I have to and Can't under it
 * while it's open (or Works for me beside it, when three don't fit)
 */
function dateRow(d: PollDate, open: boolean, e: AppEmoji, min: number | undefined, three: boolean): Component[] {
  const at = `<t:${unix(d.startsAt)}:F>`;
  const count = comingLine(d, min);
  const who = [d.yes.length && `> ${d.yes.map(person).join(", ")}`, d.maybe.length && `-# If they have to: ${d.maybe.map(person).join(", ")}`].filter(Boolean);
  const content = `${icon(e, "date")} **${at}** · ${count}\n${who.length ? who.join("\n") : "-# Nobody yet"}`;
  if (!open) return [{ type: TEXT, content }];
  if (three) return [{ type: TEXT, content }, answerRow(d.id, e)];
  return [
    {
      type: SECTION,
      components: [{ type: TEXT, content }],
      accessory: button({ kind: "pollVote", optionId: d.id }, "Works for me", buttonEmoji(e, "going")),
    },
  ];
}

function button(action: Action, label: string, emoji: { id?: string; name: string }): Component {
  return { type: BUTTON, style: SECONDARY, label, custom_id: actionId(action), emoji };
}

/** The night's thread while it's finding its date; renamed with the date once it's set */
export const pollThreadName = (title: string) => `Date TBD · ${title}`.slice(0, 100);

/**
 * A date as the Set the date list shows it, in the group's time zone (a list can't show each
 * reader their own): "Thu, Nov 5, 7:00 PM · 3 can come"
 */
export function dateChoiceLabel(startsAt: string, coming: number, timeZone: string) {
  const at = new Date(startsAt).toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return `${at} · ${coming ? `${coming} can come` : "nobody yet"}`;
}

/**
 * What the Date fell through form in Discord says about the other dates on offer, in its 100
 * characters: "Sun Nov 8 and Sun Nov 15 stay on offer, with their answers. Add more, or none."
 */
export function stayingLine(dates: string[], timeZone: string) {
  if (!dates.length) return "A date or two to offer instead of this one.";
  const day = (iso: string) => new Date(iso).toLocaleString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).replaceAll(",", "");
  const names = dates.map(day);
  const line = `${andList(names)} ${names.length === 1 ? "stays on offer, with its answers" : "stay on offer, with their answers"}. Add more, or none.`;
  return line.length <= 100 ? line : `Its ${names.length} other dates stay on offer, with their answers. Add more, or none.`;
}

/**
 * The note in the thread when a night's date falls through: who said so and which date, and a
 * ping for whoever was going to check which of the dates on offer work. Answers they'd given to
 * those stay, and the night keeps its games.
 */
export function refindMessage(n: { by: string; was: string; going: CardPerson[] }) {
  const going = n.going.filter((g) => g.discordId);
  const lines = [
    `↩️ ${n.by} says <t:${unix(n.was)}:F> fell through, so it's back to picking a date.`,
    ...(going.length ? [`${andList(going.map(person))}, you were going: say which dates work on the post.`] : []),
  ];
  return { body: { content: lines.join("\n") }, allowedMentions: { parse: [], users: [...new Set(going.map((g) => g.discordId!))] } };
}

/**
 * The reply on the post (or its announcement) once its date's set: pings whoever the group set
 * for its nights with the date and a link to RSVP, and underneath, small, who's already down as
 * going or a maybe from what they answered, which pings them too.
 */
export function pickedMessage(p: { title: string; startsAt: string; url: string | null; going: CardPerson[]; maybe: CardPerson[] }, ping: NightPing | null) {
  const going = p.going.filter((v) => v.discordId);
  const maybe = p.maybe.filter((v) => v.discordId);
  const rsvp = p.url ? `[Open the event](<${p.url}>) to RSVP.` : "RSVP on the post.";
  const coming = [going.length && `Going: ${andList(going.map(person))}`, maybe.length && `Maybe: ${andList(maybe.map(person))}`].filter(Boolean).join(" · ");
  const lines = [`${ping ? `${ping.text} ` : ""}**${escape(p.title)}** is set for <t:${unix(p.startsAt)}:F> (<t:${unix(p.startsAt)}:R>). ${rsvp}`, coming && `-# ${coming}`].filter(Boolean);
  return {
    body: { content: lines.join("\n") },
    allowedMentions: {
      parse: ping?.allowedMentions.parse ?? [],
      ...(ping?.allowedMentions.roles ? { roles: ping.allowedMentions.roles } : {}),
      users: [...new Set([...going, ...maybe].map((v) => v.discordId!))],
    },
  };
}

/** Dates level at the top: no best one, just who can come to each */
function tieLine(t: { coming: number; dates: string[]; everyone: boolean }) {
  const list = andList(t.dates.map((d) => `<t:${unix(d)}:F>`));
  return t.everyone ? `${list} all work for everyone.` : `${list} tie: ${t.coming} can come to each.`;
}

/**
 * Said in the thread once every member has answered: the best date (and whether everyone can
 * come), or that none has enough, pinging whoever started it to set it or offer more
 */
export function everyoneAnsweredMessage(m: { starter: CardPerson | null; best: { startsAt: string; coming: number; everyone: boolean } | null; tie?: { coming: number; dates: string[]; everyone: boolean } | null; min: number }) {
  const who = m.starter?.discordId ? `<@${m.starter.discordId}>, ` : "";
  const next = (rest: string) => (who ? `${who}${rest}` : rest.charAt(0).toUpperCase() + rest.slice(1));
  const lines = m.best
    ? [
        m.best.everyone
          ? `✅ Everyone's answered, and <t:${unix(m.best.startsAt)}:F> works for everyone.`
          : `✅ Everyone's answered. <t:${unix(m.best.startsAt)}:F> works best: ${m.best.coming} can come.`,
        next("set the date on the post when you're ready."),
      ]
    : m.tie
      ? [`✅ Everyone's answered. ${tieLine(m.tie)}`, next("set the date on the post when you're ready.")]
      : [`✅ Everyone's answered, but no date has ${m.min} who can come.`, next("suggest another date on the post, or call it off.")];
  return { body: { content: lines.join("\n") }, allowedMentions: { parse: [], users: m.starter?.discordId ? [m.starter.discordId] : [] } };
}

/** Said in the thread to nudge the members who haven't answered, pinging them */
export function nudgeMessage(waiting: CardPerson[], by: string) {
  const pinged = waiting.filter((w) => w.discordId);
  const content = `👋 ${by} is waiting on ${andList(waiting.map(person))}: say which dates work on the post.`;
  return { body: { content }, allowedMentions: { parse: [], users: [...new Set(pinged.map((w) => w.discordId!))] } };
}

/** The choices on each date in the My answers panel */
const PANEL_ANSWERS: { answer: DateAnswer; label: string }[] = [
  { answer: "yes", label: "Works" },
  { answer: "maybe", label: "If I have to" },
  { answer: "no", label: "Can't" },
];

/**
 * My answers, opened from the post and seen only by whoever opened it: each date on offer with a
 * menu of works, if I have to and can't, on what they said (or can't, when they left it after
 * answering another), and None work. Choosing updates it in place.
 */
export function buildAnswersPanel(p: { pollId: number; title: string; dates: { id: number; startsAt: string; mine: DateAnswer | null; assumed: boolean }[]; emoji?: AppEmoji }) {
  const e = p.emoji ?? {};
  const rows: Component[] = p.dates.flatMap((d) => [
    { type: TEXT, content: `${icon(e, "date")} <t:${unix(d.startsAt)}:F>${d.assumed ? "\n-# You didn't say, so it counts as can't" : ""}` },
    {
      type: ACTION_ROW,
      components: [
        {
          type: STRING_SELECT,
          custom_id: actionId({ kind: "pollAns", optionId: d.id }),
          placeholder: "Not answered yet",
          options: PANEL_ANSWERS.map((a) => ({ label: a.label, value: a.answer, default: d.mine === a.answer && !d.assumed })),
        },
      ],
    },
  ]);
  return {
    flags: COMPONENTS_V2,
    components: [
      { type: TEXT, content: `### Your answers for ${escape(p.title)}` },
      ...(rows.length ? rows : [{ type: TEXT, content: "-# No dates on offer right now." }]),
      ...(rows.length ? [{ type: ACTION_ROW, components: [button({ kind: "pollNone", pollId: p.pollId, here: true }, "None of these work", buttonEmoji(e, "declined"))] }] : []),
    ],
  };
}

/**
 * Said in the thread on the day it should be decided by, pinging whoever started it: the best
 * date so far (or that none has enough), and who never answered
 */
export function decideByMessage(m: { starter: CardPerson | null; best: { startsAt: string; coming: number; everyone: boolean } | null; tie?: { coming: number; dates: string[]; everyone: boolean } | null; min: number; waiting: CardPerson[] }) {
  const who = m.starter?.discordId ? `<@${m.starter.discordId}>, it` : "It";
  const lines = [
    `⏰ ${who}'s time to pick a date.`,
    m.best
      ? m.best.everyone
        ? `<t:${unix(m.best.startsAt)}:F> works for everyone.`
        : `<t:${unix(m.best.startsAt)}:F> works best so far: ${m.best.coming} can come.`
      : m.tie
        ? tieLine(m.tie)
        : `No date has ${m.min} who can come yet. Suggest another, or call it off.`,
    ...(m.waiting.length ? [`-# Still waiting on ${andList(m.waiting.map((w) => escape(w.name)))}.`] : []),
  ];
  return { body: { content: lines.join("\n") }, allowedMentions: { parse: [], users: m.starter?.discordId ? [m.starter.discordId] : [] } };
}
