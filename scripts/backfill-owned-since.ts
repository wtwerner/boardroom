/**
 * Dates games people added on BGG just before the site started keeping when each game joined the
 * shelf (collection_item.owned_since), so they count as new on the shelf too. A game owned before
 * that has no date, and here gets the day its BGG entry was last changed, if that's in the last
 * `--days` (14 unless given). Rating or editing an old game on BGG changes that day too, so check
 * the list with `--dry-run` first and leave out the old ones with `--skip=<BGG id>,<BGG id>`.
 *
 * Only games with no date are touched, so it's safe to run again. Needs BGG_API_TOKEN.
 *
 *   pnpm backfill:owned-since [--dry-run] [--days=14] [--skip=1234,5678]                                          # uses .env.local
 *   op run --env-file=.env.production.op -- pnpm backfill:owned-since [--dry-run] [--days=14] [--skip=1234,5678]  # production
 */
import { and, eq, isNull, ne } from "drizzle-orm";

async function main() {
  // Variables already set (production's, from op run) win over the file
  if (!process.env.DATABASE_URL) process.loadEnvFile(".env.local");
  await (await import("@/lib/settings-store")).loadSettings({ fresh: true });
  // Imported after the env file is loaded: the db client reads it on import
  const { db, schema } = await import("@/db");
  const { fetchCollection, hasBggToken } = await import("@/lib/bgg");
  const { backfillFromBgg } = await import("@/lib/new-on-shelf");
  const { localDate } = await import("@/lib/nights");
  if (!hasBggToken()) throw new Error("BGG_API_TOKEN isn't set");

  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
  const dryRun = process.argv.includes("--dry-run");
  const days = Number(arg("days") ?? 14);
  const skip = new Set((arg("skip") ?? "").split(",").filter(Boolean).map(Number));
  const after = new Date(Date.now() - days * 86_400_000);

  const { user, collectionItem, game } = schema;
  const people = await db
    .select({ id: user.id, name: user.name, bggUsername: user.bggUsername })
    .from(user)
    .where(ne(user.access, "removed"));
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  // Every owned copy, to say when someone had a game already (then it isn't new, dated or not)
  const copies = await db
    .select({ userId: collectionItem.userId, gameId: collectionItem.gameId, ownedSince: collectionItem.ownedSince })
    .from(collectionItem)
    .where(eq(collectionItem.own, true));

  console.log(`${dryRun ? "Would date" : "Dating"} games changed on BGG since ${localDate(after)}${skip.size ? `, skipping ${[...skip].join(", ")}` : ""}:\n`);
  let dated = 0;
  for (const p of people) {
    if (!p.bggUsername) continue;
    const undated = await db
      .select({ gameId: collectionItem.gameId, name: game.name, rating: collectionItem.bggUserRating, plays: collectionItem.bggPlays })
      .from(collectionItem)
      .innerJoin(game, eq(game.id, collectionItem.gameId))
      .where(and(eq(collectionItem.userId, p.id), eq(collectionItem.own, true), isNull(collectionItem.ownedSince)));
    if (undated.length === 0) continue;
    const entries = await fetchCollection(p.bggUsername);
    const found = backfillFromBgg(undated, entries, after).filter((f) => !skip.has(f.gameId));
    for (const f of found) {
      const row = undated.find((u) => u.gameId === f.gameId)!;
      const others = copies.filter((c) => c.gameId === f.gameId && c.userId !== p.id);
      const notes = [
        row.rating ? `rated ${row.rating} on BGG` : null,
        row.plays ? `${row.plays} plays on BGG` : null,
        others.length ? `also owned by ${others.map((o) => nameOf.get(o.userId) ?? o.userId).join(", ")}${others.some((o) => !o.ownedSince) ? ", who had it already, so it won't show as new" : ""}` : null,
      ].filter(Boolean);
      console.log(`  ${p.name}: ${row.name} (BGG ${f.gameId}), changed ${localDate(f.ownedSince)}${notes.length ? ` · ${notes.join(" · ")}` : ""}`);
    }
    if (!dryRun && found.length > 0) {
      for (const f of found) {
        await db
          .update(collectionItem)
          .set({ ownedSince: f.ownedSince })
          .where(and(eq(collectionItem.userId, p.id), eq(collectionItem.gameId, f.gameId), isNull(collectionItem.ownedSince)));
      }
    }
    dated += found.length;
  }
  console.log(`\n${dated} ${dated === 1 ? "game" : "games"} ${dryRun ? "would be dated. Nothing changed (--dry-run)." : "dated."}`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
