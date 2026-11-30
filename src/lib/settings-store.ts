import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { applySettings } from "@/config";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { MAIL_SERVER_KEY, type StoredMailServer } from "./mail-server";
import { type GroupSettings, type StoredSettings, resolveSettings, settingRows } from "./settings";

/** Saving Group settings expires this tag, so pages built with the old settings are built again */
export const SETTINGS_TAG = "settings";

async function readStored(): Promise<StoredSettings> {
  const rows = await db.select({ key: schema.setting.key, value: schema.setting.value }).from(schema.setting);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

/** For the parts of pages built ahead of time (the header, page titles): kept until the settings change */
async function cachedStored(): Promise<StoredSettings> {
  "use cache";
  cacheTag(SETTINGS_TAG);
  try {
    const stored = await readStored();
    cacheLife("max");
    return stored;
  } catch (err) {
    // Built without the database (a preview, a fresh clone): the environment variables will do for a minute
    console.error("Couldn't read the group's settings", err);
    cacheLife("minutes");
    return {};
  }
}

/**
 * Put the group's saved settings into src/config.ts. Every page and layout awaits it before
 * reading a setting (requireUser() does too), and so does every route and script.
 *
 * `fresh` reads the table itself rather than the cached copy: for requests that act on the
 * settings (actions, Discord, crons) and scripts, which run outside Next's cache. If the read
 * fails, the settings already in place stay.
 */
export async function loadSettings({ fresh = false } = {}) {
  try {
    const stored = fresh || !process.env.__NEXT_USE_CACHE ? await readStored() : await cachedStored();
    applySettings(resolveSettings(stored, process.env), stored[MAIL_SERVER_KEY]);
  } catch (err) {
    console.error("Couldn't load the group's settings", err);
  }
}

/** Save every setting, so none of them falls back to an old environment variable again */
export async function saveSettings(settings: GroupSettings) {
  const rows = settingRows(settings);
  await db.transaction(async (tx) => {
    for (const row of rows) {
      await tx
        .insert(schema.setting)
        .values(row)
        .onConflictDoUpdate({ target: schema.setting.key, set: { value: row.value, updatedAt: new Date() } });
    }
  });
  // Read back with the mail server, which isn't one of these rows but takes the site's name
  await loadSettings({ fresh: true });
}

/** The mail server saved on Group settings, as stored (its password sealed), or null */
export async function readMailServer(): Promise<unknown> {
  const [row] = await db.select({ value: schema.setting.value }).from(schema.setting).where(eq(schema.setting.key, MAIL_SERVER_KEY));
  return row?.value ?? null;
}

/** Save the mail server (its password already sealed), or remove it with null, and put it in place */
export async function saveMailServer(stored: StoredMailServer | null) {
  if (stored) {
    await db
      .insert(schema.setting)
      .values({ key: MAIL_SERVER_KEY, value: stored })
      .onConflictDoUpdate({ target: schema.setting.key, set: { value: stored, updatedAt: new Date() } });
  } else {
    await db.delete(schema.setting).where(eq(schema.setting.key, MAIL_SERVER_KEY));
  }
  await loadSettings({ fresh: true });
}
