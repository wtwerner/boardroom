/**
 * Brings every post that's up in Discord in step with the current code: each coming night's
 * post and its thread's copy are edited, and its thread renamed for its title (a night finding
 * its date included, whose post shows the dates on offer). Announcements are edited, or posted (without a ping) for
 * posts that have none since an announce channel was set. Run it after a change to how posts
 * look, so the ones already up don't wait for their next change. Safe to run again.
 *
 * Edits notify no one, but a post someone deleted is posted again, with its ping when its night
 * was never announced. `--dry-run` reads Discord and says, for each night, what would be posted
 * or deleted rather than edited, and changes nothing.
 *
 *   pnpm refresh:posts [--dry-run]                                            # uses .env.local
 *   op run --env-file=.env.production.op -- pnpm refresh:posts [--dry-run]    # production
 */
import { and, eq, gte, isNotNull } from "drizzle-orm";

async function main() {
  // Variables already set (production's, from op run) win over the file
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  // The channels, names and time zone are on Group settings
  await (await import("@/lib/settings-store")).loadSettings({ fresh: true });
  // Imported after the env file is loaded — the db client reads it on import
  const { db, schema } = await import("@/db");
  const { nightPostState, renameNightThread, syncNightPost } = await import("@/lib/night-post");
  const { nightPostPlan } = await import("@/lib/refresh-plan");
  const dryRun = process.argv.includes("--dry-run");

  const n = schema.gameNight;
  const nights = await db
    .select({ id: n.id, title: n.title })
    .from(n)
    .where(and(isNotNull(n.messageId), eq(n.cancelled, false), gte(n.startsAt, new Date(Date.now() - 12 * 3_600_000))));
  let anew = 0;
  for (const night of nights) {
    const name = `Night ${night.id} (${night.title || "no name yet"})`;
    if (dryRun) {
      const state = await nightPostState(night.id);
      const plan = state ? nightPostPlan(state) : [];
      anew += plan.length;
      console.log(`${name}: ${!state ? "skipped" : plan.length ? plan.join("; ") : "edits only"}`);
      continue;
    }
    const result = await syncNightPost(night.id);
    if (result) await renameNightThread(night.id);
    console.log(`${name}: ${result ?? "skipped"}`);
  }
  if (dryRun) console.log(anew ? "Dry run: nothing changed. The lines above are what a refresh would post or delete." : "Dry run: nothing changed. A refresh would only edit, which notifies no one.");
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
