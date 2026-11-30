/**
 * What an admin still has to do to get a new site running, for the checklist on Group settings,
 * the badge beside it on Settings and an empty Home. Pure, so which steps show and count is tested;
 * site-setup-store.ts gathers the facts.
 */

export type SiteStepKey = "basics" | "invite" | "tick" | "email" | "admin" | "bgg" | "discord";

export type SiteStep = {
  key: SiteStepKey;
  title: string;
  /** What it's for, or what's wrong with it */
  detail: string;
  done: boolean;
  /** Worth doing, but the site runs without it */
  optional: boolean;
  /** Where it's done: a page on the site, or the setup docs for what's done outside it */
  href: string;
  /** What the link to it says */
  action: string;
  external: boolean;
};

export type SiteFacts = {
  /**
   * The time zone is set to somewhere. A new site starts on UTC, and no group's right on it: even
   * London needs Europe/London for summer time. (Whether settings were saved says nothing: setting
   * up a site saves them all.)
   */
  basics: boolean;
  /** People with accounts, members or not */
  people: number;
  /** Of them, members: the ones who can be made admins */
  members: number;
  admins: number;
  /** People join by invite link (otherwise they sign in with Discord) */
  invites: boolean;
  email: boolean;
  /** CRON_SECRET is set, without which the tick turns every caller away */
  cronSecret: boolean;
  /** Minutes since something last called the tick, or null if nothing ever has */
  tickAge: number | null;
  bggToken: boolean;
  /** The bot's in the group's server */
  discord: boolean;
  /** People sign in with Discord. Without that or the bot, the site never mentions Discord */
  discordSignIn: boolean;
};

/** The repo's README, for steps done outside the site */
export const SETUP_DOCS = "https://github.com/wtwerner/boardroom#readme";
const docs = (anchor: string) => SETUP_DOCS.replace("#readme", `#${anchor}`);

/** A tick this recent counts as running: GitHub's schedule alone can leave hours between runs */
export const TICK_FRESH_MINUTES = 24 * 60;

/** "4 minutes ago", "3 hours ago", "2 days ago" */
export function ago(minutes: number) {
  const [n, unit] = minutes < 60 ? [Math.max(1, Math.round(minutes)), "minute"] : minutes < 48 * 60 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

function tickStep(f: SiteFacts): Pick<SiteStep, "done" | "detail"> {
  if (!f.cronSecret) return { done: false, detail: "CRON_SECRET isn't set, so the site refuses scheduled calls. Add it to the site's environment variables." };
  if (f.tickAge === null)
    return { done: false, detail: "Reminders and other timed messages go out when something calls the site every few minutes. Nothing has called it yet." };
  if (f.tickAge > TICK_FRESH_MINUTES) return { done: false, detail: `Last called ${ago(f.tickAge)}, so reminders may be late or not go out. Check the scheduler.` };
  return { done: true, detail: `Last called ${ago(f.tickAge)}.` };
}

/** The steps in order: the ones that count first, then the optional ones */
export function siteSteps(f: SiteFacts): SiteStep[] {
  const tick = tickStep(f);
  const steps: SiteStep[] = [
    {
      key: "basics",
      title: "Name the site and set its time zone",
      detail: "It's still set to UTC. Event times and play dates use it.",
      done: f.basics,
      optional: false,
      href: "/settings/group",
      action: "Set them below",
      external: false,
    },
    f.invites
      ? {
          key: "invite",
          title: "Invite the group",
          detail: "Make a link and send it wherever the group talks.",
          done: f.people > 1,
          optional: false,
          href: "/settings/access#invite",
          action: "Invite people",
          external: false,
        }
      : {
          key: "invite",
          title: "Get the group signed in",
          detail: "Share the site's address in Discord. Members of the server sign in with Discord.",
          done: f.people > 1,
          optional: false,
          href: "/settings/access",
          action: "Open People and access",
          external: false,
        },
    { key: "tick", title: "Set up reminders", ...tick, optional: false, href: docs("reminders-and-the-morning-after"), action: "See how", external: true },
    {
      key: "email",
      title: "Set up email",
      detail: f.discord ? "For people Discord doesn't reach, and password resets." : "For news about events, reminders and password resets.",
      done: f.email,
      // Without Discord, email is how anyone hears about anything
      optional: f.discord,
      href: "/settings/group/email",
      action: "Open Email",
      external: false,
    },
    {
      key: "admin",
      title: "Make a second admin",
      detail: f.members > 1 ? "So someone else can change settings and let people in." : "Once another member joins, so it isn't all on you.",
      done: f.admins > 1,
      optional: true,
      href: "/settings/group#admins",
      action: "Choose an admin",
      external: false,
    },
    {
      key: "bgg",
      title: "Get a BoardGameGeek API token",
      detail: "Lets the site sync everyone's BGG collection every night. Approval takes a week or more. Until then, people can upload a CSV.",
      done: f.bggToken,
      optional: true,
      href: docs("1-ask-boardgamegeek-for-an-api-token"),
      action: "See how",
      external: true,
    },
  ];
  // Only a site that has Discord mentions it: one people sign in with, still without the bot
  if (f.discordSignIn || f.discord)
    steps.push({
      key: "discord",
      title: "Add the bot to the Discord server",
      detail: "So events and plays are posted to the group's channels, and plays written there are read in.",
      done: f.discord,
      optional: true,
      href: docs("adding-discord"),
      action: "See how",
      external: true,
    });
  return steps;
}

/** How far along the steps that count are, and how many optional ones are left */
export function siteProgress(steps: SiteStep[]) {
  const needed = steps.filter((s) => !s.optional);
  const done = needed.filter((s) => s.done).length;
  return {
    done,
    total: needed.length,
    ready: done === needed.length,
    optionalLeft: steps.filter((s) => s.optional && !s.done).length,
  };
}
