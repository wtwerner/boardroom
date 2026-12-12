/**
 * What a group sets for itself. Its admins set most of it on Group settings (src/lib/settings.ts);
 * the rest are environment variables, set once with the site. Server only: the browser doesn't
 * see these, so client components get what they need as props.
 *
 * The values here start from the environment variables and are replaced with the group's saved
 * settings by loadSettings() (src/lib/settings-store.ts), which every page, action, route and
 * script awaits before reading them. They're live bindings: read them where they're used, never
 * into a constant at the top of a module.
 */

import type { Night } from "@/db/enums";
import { demoRefusal } from "@/lib/demo";
import { type Mail, resolveMail } from "@/lib/mail-server";
import { type GroupSettings, resolveSettings } from "@/lib/settings";
import type { GuessShown } from "@/lib/taste-words";
import { titleCase } from "@/lib/text";

const env = (name: string) => process.env[name]?.trim() || undefined;

/**
 * Where the site lives, for sign-in redirects and links in Discord posts. Set BETTER_AUTH_URL,
 * or on Vercel leave it out and the project's production domain is used.
 */
export const SITE_URL = (env("BETTER_AUTH_URL") ?? (env("VERCEL_PROJECT_PRODUCTION_URL") && `https://${env("VERCEL_PROJECT_PRODUCTION_URL")}`))?.replace(/\/$/, "");

/**
 * A public demo on a made-up group (src/lib/demo.ts): anyone can sign in as one of its members,
 * every page says it's a demo, and the nightly cron puts the group back as it was instead of
 * syncing. On with DEMO=on, and only on a site without Discord set up, so a real group's site
 * can't turn it on by mistake.
 */
export const DEMO = demoRefusal(process.env) === null;

/**
 * What a group has set up of Discord, which is all optional. Signing in with it needs the
 * application's id and secret; the bot (posts, DMs, reading plays) needs its token and the server.
 */
export const DISCORD_SIGN_IN = Boolean(env("DISCORD_CLIENT_ID") && env("DISCORD_CLIENT_SECRET"));
export const DISCORD_BOT = Boolean(env("DISCORD_BOT_TOKEN") && env("DISCORD_GUILD_ID"));

/**
 * The site's secret, which signs links and seals the mail server's password. better-auth reads
 * the same variables.
 */
export const AUTH_SECRET = env("BETTER_AUTH_SECRET") ?? env("AUTH_SECRET");

/**
 * Email, also optional: the mail server an admin sets on Group settings, or SMTP_URL and
 * EMAIL_FROM (src/lib/mail-server.ts). Links in emails need the site's address, so it's off
 * without one. Off, the site never emails anyone.
 */
export let EMAIL: Mail | null;

/** Lets whoever put a new site up make its first account (src/lib/setup-code.ts) */
export const SETUP_CODE = env("SETUP_CODE");

/** Everything on Group settings, as saved. The Discord channels and roles are read through src/lib/discord.ts */
export let SETTINGS: GroupSettings;

/** The site's name: page titles, the header, and the button on plays it posts to Discord */
export let SITE_NAME: string;

/**
 * What each kind of night is called, everywhere the site names one: tags, switches, charts,
 * page text, and the titles of nights it makes (see NIGHT_TITLES).
 */
export let NIGHT_NAMES: Record<Night, string>;

/**
 * What a new night is called unless someone names it: {date} is its date ("10/29/26"), and {game}
 * the game locked in for it, or TBD. A title made this way follows the game as it's locked in.
 */
export let NIGHT_TITLES: Record<Night, string>;

/** The group's time zone, for turning Discord timestamps and event times into calendar dates */
export let TIME_ZONE: string;

/**
 * Whether the group has a casual night as well as its own: lighter games, guests, and Discord
 * channels of its own. Off, the site has one kind of night and never mentions the other.
 */
export let CASUAL_NIGHT: boolean;

/**
 * People in the Discord server without the member role can sign in, with a casual account that
 * sees only the casual night (src/lib/access.ts). Only with a casual night.
 */
export let CASUAL_SIGN_IN: boolean;

/**
 * Invited people sign in with an email and password. Always on without Discord sign-in, since
 * there's no other way in; with it, an admin turns it on for people who aren't in Discord.
 */
export let PASSWORD_SIGN_IN: boolean;

/** A link that invites the group's chat: the most people it lets in, so one that gets around can't fill the site, and how many days it works */
export let GROUP_INVITE: { people: number; days: number };

/**
 * Events can have tables, each with its own game, start and seats (src/lib/tables.ts), for a
 * group big enough to play more than one game at once. Off, the site never shows them.
 */
export let TABLES: boolean;

/** The kinds of night this group has: its own, and the casual night when it has one */
export let GROUP_NIGHTS: readonly Night[];

/** BGG weight from which a game is ranked with the heavy games rather than the light ones */
export let HEAVY_WEIGHT: number;

/**
 * How many hours before a night starts its channel is reminded, pinging whoever's going or a
 * maybe. 0 turns the reminder off. Needs something calling /api/cron/tick through the day.
 */
export let REMINDER_HOURS: number;

/** How long a night usually runs, in hours. Nights only have a start, and calendars need an end. */
export let NIGHT_HOURS: number;

/**
 * The fewest who need to be able to come for a date on offer to be worth setting, by kind of
 * night: fewer, and the dates show as too few (poll-store.ts)
 */
export let MIN_PEOPLE: Record<Night, number>;

/** Whether people's own BGG ratings show beside their faces (a game's page, the shelf). Off, they still count, out of sight */
export let SHOW_BGG_RATINGS: boolean;

/**
 * How the taste model's guesses show: "faces" (a new group's default), their odds of each face, led
 * by the chance they'd love it; or "average", the chance someone would rank a game above their
 * average game. It's the
 * same guess either way; lists are ordered by the number they show, so their order can shift a little.
 */
export let GUESS_SHOWN: GuessShown;

/**
 * The group says who won each game it plays: Who won? on its plays, a line for it in Discord, and
 * win records on Stats, games' pages and people's. Off, nothing about winning shows anywhere, and
 * any results already saved stay as they are.
 */
export let TRACK_WINS: boolean;

/** The mail server row EMAIL was last worked out from, so applying settings without it keeps it */
let mailServerRow: unknown = null;

/**
 * Put the group's settings in place. Only settings-store.ts calls this, with what it read from the
 * database. Without `mailServer`, the one already in place stays (worked out again for the site's name).
 */
export function applySettings(s: GroupSettings, mailServer: unknown = mailServerRow) {
  mailServerRow = mailServer;
  SETTINGS = s;
  SITE_NAME = s.siteName;
  NIGHT_NAMES = { core: s.coreNightName, casual: s.casualNightName };
  NIGHT_TITLES = {
    core: s.coreNightTitle ?? `{date} ${titleCase(s.coreNightName)}`,
    casual: s.casualNightTitle ?? `{date} ${titleCase(s.casualNightName)}`,
  };
  TIME_ZONE = s.timeZone;
  CASUAL_NIGHT = s.casualNight;
  CASUAL_SIGN_IN = s.casualNight && s.casualSignIn;
  PASSWORD_SIGN_IN = !DEMO && (s.passwordSignIn || !DISCORD_SIGN_IN);
  GROUP_INVITE = { people: s.groupInvitePeople, days: s.groupInviteDays };
  GROUP_NIGHTS = s.casualNight ? ["core", "casual"] : ["core"];
  HEAVY_WEIGHT = s.heavyWeight;
  SHOW_BGG_RATINGS = s.showBggRatings;
  GUESS_SHOWN = s.guessShown;
  TRACK_WINS = s.trackWins;
  REMINDER_HOURS = s.reminderHours;
  NIGHT_HOURS = s.nightHours;
  TABLES = s.tables;
  MIN_PEOPLE = { core: s.coreMinPeople, casual: s.casualMinPeople };
  EMAIL = resolveMail(mailServer, process.env, { secret: AUTH_SECRET, siteUrl: SITE_URL, siteName: s.siteName });
}

applySettings(resolveSettings({}, process.env));
