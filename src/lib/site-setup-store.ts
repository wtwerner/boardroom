import "server-only";
import { count, eq, ne, sql } from "drizzle-orm";
import { DISCORD_BOT, EMAIL, PASSWORD_SIGN_IN, TIME_ZONE } from "@/config";
import { db, schema } from "@/db";
import { hasBggToken } from "./bgg";
import { MAIL_SERVER_KEY } from "./mail-server";
import { type SiteFacts, siteProgress, siteSteps } from "./site-setup";

/** sync_state's row for each cron, touched every time it runs, so Group settings can say whether it is */
const RAN_KEY = { tick: "cron:tick", sync: "cron:sync" } as const;

/** Note that a cron ran just now. Never fails the cron itself */
export async function recordRun(cron: keyof typeof RAN_KEY) {
  const at = String(Date.now());
  try {
    await db
      .insert(schema.syncState)
      .values({ key: RAN_KEY[cron], value: at })
      .onConflictDoUpdate({ target: schema.syncState.key, set: { value: at, updatedAt: sql`(unixepoch() * 1000)` } });
  } catch (err) {
    console.error(`Couldn't note that the ${cron} cron ran`, err);
  }
}

/** Minutes since the cron last ran, or null if it never has */
export async function minutesSinceRun(cron: keyof typeof RAN_KEY, now = Date.now()) {
  const row = await db.query.syncState.findFirst({ where: eq(schema.syncState.key, RAN_KEY[cron]) });
  const at = Number(row?.value);
  return row && Number.isFinite(at) ? Math.max(0, (now - at) / 60_000) : null;
}

/** Everything the checklist goes by */
export async function getSiteFacts(): Promise<SiteFacts> {
  const [[saved], [people], [admins], tickAge] = await Promise.all([
    // The mail server is saved on its own, so it doesn't count as the settings having been saved
    db.select({ n: count() }).from(schema.setting).where(ne(schema.setting.key, MAIL_SERVER_KEY)),
    db.select({ n: count() }).from(schema.user).where(ne(schema.user.access, "removed")),
    db.select({ n: count() }).from(schema.user).where(eq(schema.user.isAdmin, true)),
    minutesSinceRun("tick"),
  ]);
  return {
    // A site set up before Group settings existed has its time zone in the environment
    basics: saved.n > 0 || TIME_ZONE !== "UTC",
    people: people.n,
    admins: admins.n,
    invites: PASSWORD_SIGN_IN,
    email: Boolean(EMAIL),
    cronSecret: Boolean(process.env.CRON_SECRET?.trim()),
    tickAge,
    bggToken: hasBggToken(),
    discord: DISCORD_BOT,
  };
}

/** The checklist and how far along it is */
export async function getSiteSetup() {
  const steps = siteSteps(await getSiteFacts());
  return { steps, progress: siteProgress(steps) };
}
