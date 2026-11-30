/**
 * Brings the log posts already in Discord in step with the current code: each night's games in
 * the night's order, a link button for every game (five to a row), a link to the night's thread,
 * and a copy in the thread. A night the app posted in more than one message (logged in batches)
 * becomes one: its plays move to the newest, and the older ones are deleted. Only the app's own
 * posts change; hand-written ones stay as they are. Safe to run again.
 *
 * Edits notify no one, but a thread missing its copy of the log gets one posted. `--dry-run`
 * reads Discord and says, for each night, what would be posted or deleted rather than edited,
 * and changes nothing.
 *
 *   pnpm refresh:logs [days] [--dry-run]                                            # uses .env.local; 30 days by default
 *   op run --env-file=.env.production.op -- pnpm refresh:logs [days] [--dry-run]    # production
 */
import { and, eq, gte, isNotNull } from "drizzle-orm";

async function main() {
  // Variables already set (production's, from op run) win over the file
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  await (await import("@/lib/settings-store")).loadSettings({ fresh: true });
  // Imported after the env file is loaded — the db client reads it on import
  const { db, schema } = await import("@/db");
  const { canPostToDiscord, deletePlaysMessage } = await import("@/lib/discord");
  const { logPostState, playOrder, refreshLogPost } = await import("@/lib/log-post");
  const { logPostPlan } = await import("@/lib/refresh-plan");

  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const days = Number(args.find((a) => !a.startsWith("--"))) || 30;
  const since = new Date(Date.now() - days * 86_400_000).toLocaleDateString("en-CA");
  const p = schema.play;
  const plays = await db
    .select({ id: p.id, night: p.night, playedOn: p.playedOn, sourceRef: p.sourceRef })
    .from(p)
    .where(and(eq(p.source, "manual"), isNotNull(p.sourceRef), gte(p.playedOn, since)))
    .orderBy(playOrder);

  let anew = 0;
  const nights = new Map<string, typeof plays>();
  for (const play of plays) nights.set(`${play.night}:${play.playedOn}`, [...(nights.get(`${play.night}:${play.playedOn}`) ?? []), play]);
  for (const [key, ps] of nights) {
    const { night } = ps[0];
    if (!canPostToDiscord(night)) {
      console.log(`${key}: skipped, posting isn't set up for it`);
      continue;
    }
    // Message ids are snowflakes: the longest, then the highest, is the newest
    const messages = [...new Set(ps.map((x) => x.sourceRef!.split(":")[0]))].sort((a, b) => b.length - a.length || b.localeCompare(a));
    const [newest, ...older] = messages;
    if (dryRun) {
      const plan = logPostPlan(await logPostState(messages, night, ps[0].playedOn));
      anew += plan.length;
      console.log(`${key}: ${ps.length} ${ps.length === 1 ? "game" : "games"} in ${newest} · ${plan.length ? plan.join("; ") : "edits only"}`);
      continue;
    }
    for (const x of ps) if (!x.sourceRef!.startsWith(`${newest}:`)) await db.update(p).set({ sourceRef: `${newest}:merge-${x.id}` }).where(eq(p.id, x.id));
    try {
      await refreshLogPost(newest, night);
      for (const m of older) await deletePlaysMessage(night, m).catch((err) => console.error(`${key}: couldn't delete ${m}`, err));
      const nights = await db
        .select({ id: schema.gameNight.id, cancelled: schema.gameNight.cancelled, threadId: schema.gameNight.threadId, logCopyId: schema.gameNight.logCopyId })
        .from(schema.gameNight)
        .where(and(eq(schema.gameNight.night, night), eq(schema.gameNight.date, ps[0].playedOn)));
      const where = nights.length
        ? nights.map((n) => `night ${n.id}${n.cancelled ? " (cancelled)" : ""}, ${n.threadId ? (n.logCopyId ? "copy in its thread" : "a thread but no copy") : "no thread"}`).join("; ")
        : "no night on that date";
      console.log(`${key}: ${ps.length} ${ps.length === 1 ? "game" : "games"} in ${newest}${older.length ? `, merged from ${older.length + 1} posts` : ""} · ${where}`);
    } catch (err) {
      console.error(`${key}: couldn't update ${newest}`, err);
    }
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
