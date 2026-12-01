import "server-only";
import { createHash } from "node:crypto";
import { and, count, desc, eq, inArray, isNotNull, isNull, notInArray, notLike, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { fetchRaterPage, fetchUserRatings, hasBggToken } from "./bgg";
import { type CrowdVector, factorize, nearest, pickRaters } from "./crowd";

/** BGG raters to sample in all: enough for the crowd's taste among the games a group plays, few enough to fetch in a couple of weeks of nights */
export const CROWD_TARGET = 600;
/** Raters taken from each page of a game's raters */
const PER_PAGE = 4;
/** Raters waiting to be fetched before more games are sampled */
const QUEUE_LOW = 12;

const raterKey = (username: string) => createHash("sha256").update(username.trim().toLowerCase()).digest("hex").slice(0, 16);

/**
 * A night's step toward the crowd's taste, inside `budgetMs`: find raters on a random page of
 * the raters of the group's games (the ones most of the group has said something about first),
 * fetch each one's BGG ratings, then refit every game's crowd vector. Stops sampling at
 * CROWD_TARGET raters, after which it only refits. Safe to run again: it carries on where it stopped.
 */
export async function refreshCrowd({ budgetMs = 200_000, target = CROWD_TARGET } = {}) {
  if (!hasBggToken()) return { skipped: "no BGG token" };
  const started = Date.now();
  const timeLeft = () => budgetMs - (Date.now() - started);
  let sampled = 0;
  let fetched = 0;

  // A game with no raters is marked sampled with a placeholder, which isn't a rater
  const [{ n: have }] = await db.select({ n: count() }).from(schema.crowdRater).where(notLike(schema.crowdRater.key, "none:%"));
  if (have < target) {
    const waiting = await db.select({ key: schema.crowdRater.key }).from(schema.crowdRater).where(isNull(schema.crowdRater.fetchedAt));
    if (waiting.length < QUEUE_LOW) {
      for (const gameId of await gamesToSample(5)) {
        if (timeLeft() < 60_000) break;
        sampled += await sampleRaters(gameId);
      }
    }
    const queue = await db
      .select({ key: schema.crowdRater.key, username: schema.crowdRater.username })
      .from(schema.crowdRater)
      .where(and(isNull(schema.crowdRater.fetchedAt), isNotNull(schema.crowdRater.username)))
      .limit(Math.max(0, target - have + QUEUE_LOW));
    for (const r of queue) {
      if (timeLeft() < 40_000) break;
      await fetchRater(r.key, r.username!);
      fetched++;
    }
  }
  const vectors = await refitCrowd();
  return { sampled, fetched, raters: have + sampled, games: vectors };
}

/** The group's games whose raters haven't been sampled yet, most said-about first */
async function gamesToSample(limit: number) {
  const said = sql<number>`(
    (select count(*) from ${schema.opinion} where ${schema.opinion.gameId} = ${schema.game.id} and ${schema.opinion.sentiment} is not null)
    + (select count(*) from ${schema.ranking} where ${schema.ranking.gameId} = ${schema.game.id})
    + (select count(*) from ${schema.collectionItem} where ${schema.collectionItem.gameId} = ${schema.game.id} and (${schema.collectionItem.own} = 1 or ${schema.collectionItem.bggUserRating} is not null))
  )`;
  const rows = await db
    .select({ id: schema.game.id, said })
    .from(schema.game)
    .where(
      notInArray(
        schema.game.id,
        db.selectDistinct({ id: sql<number>`coalesce(${schema.crowdRater.fromGame}, 0)` }).from(schema.crowdRater),
      ),
    )
    .orderBy(desc(said))
    .limit(limit);
  return rows.filter((r) => r.said > 0).map((r) => r.id);
}

/** Adds a few raters from a random page of a game's raters to the queue */
async function sampleRaters(gameId: number) {
  // The first page says how many there are; any page of them is as good a sample as any other
  const first = await fetchRaterPage(gameId, 1, 10);
  const pages = Math.ceil(first.total / 100);
  if (!pages) {
    await db.insert(schema.crowdRater).values({ key: `none:${gameId}`, fromGame: gameId, fetchedAt: new Date() }).onConflictDoNothing();
    return 0;
  }
  const page = 1 + Math.floor(Math.random() * pages);
  const { raters } = await fetchRaterPage(gameId, page);
  const picked = pickRaters(raters, PER_PAGE, gameId + page);
  if (!picked.length) return 0;
  await db
    .insert(schema.crowdRater)
    .values(picked.map((r) => ({ key: raterKey(r.username), username: r.username, fromGame: gameId })))
    .onConflictDoNothing();
  return picked.length;
}

/** Fetches a queued rater's ratings and forgets their name */
async function fetchRater(key: string, username: string) {
  let ratings: { gameId: number; rating: number }[] = [];
  try {
    ratings = await fetchUserRatings(username);
  } catch {
    // A collection BGG won't give (a deleted account, say) is simply skipped
  }
  await db.transaction(async (tx) => {
    await tx.delete(schema.crowdRating).where(eq(schema.crowdRating.rater, key));
    for (let i = 0; i < ratings.length; i += 200) {
      await tx.insert(schema.crowdRating).values(ratings.slice(i, i + 200).map((r) => ({ rater: key, gameId: r.gameId, rating: r.rating })));
    }
    await tx.update(schema.crowdRater).set({ username: null, fetchedAt: new Date() }).where(eq(schema.crowdRater.key, key));
  });
}

/** Refits every game's crowd vector from all the sampled ratings, and saves the ones for games the site knows */
export async function refitCrowd() {
  const ratings = await db.select({ rater: schema.crowdRating.rater, gameId: schema.crowdRating.gameId, rating: schema.crowdRating.rating }).from(schema.crowdRating);
  const vectors = factorize(ratings);
  const known = await db.select({ id: schema.game.id }).from(schema.game);
  const ids = known.map((g) => g.id).filter((id) => vectors.has(id));
  for (let i = 0; i < ids.length; i += 100) {
    await db.transaction(async (tx) => {
      for (const id of ids.slice(i, i + 100)) {
        const v = vectors.get(id)!;
        await tx.update(schema.game).set({ crowdVector: v.vector, crowdRaters: v.raters }).where(eq(schema.game.id, id));
      }
    });
  }
  // Games that dropped out of the fit (too few raters now) lose a stale vector
  await db
    .update(schema.game)
    .set({ crowdVector: null, crowdRaters: null })
    .where(and(isNotNull(schema.game.crowdVector), ids.length ? notInArray(schema.game.id, ids) : undefined));
  return ids.length;
}

/** The games BGG's crowd rates most like this one, among the games the site knows */
export async function crowdNeighbors(gameId: number, limit = 6) {
  const rows = await db
    .select({ id: schema.game.id, vector: schema.game.crowdVector, raters: schema.game.crowdRaters })
    .from(schema.game)
    .where(isNotNull(schema.game.crowdVector));
  const vectors = new Map<number, CrowdVector>(rows.map((r) => [r.id, { vector: r.vector!, raters: r.raters ?? 0 }]));
  const near = nearest(gameId, vectors, limit);
  if (!near.length) return [];
  const games = await db
    .select({ id: schema.game.id, name: schema.game.name, thumbnail: schema.game.thumbnail, weight: schema.game.weight, bggRating: schema.game.bggRating })
    .from(schema.game)
    .where(inArray(schema.game.id, near.map((n) => n.gameId)));
  return near.flatMap((n) => {
    const g = games.find((x) => x.id === n.gameId);
    return g ? [{ ...g, similarity: n.similarity }] : [];
  });
}

/** How far the crowd sample has got, for Group settings' checklist and How it works */
export async function crowdProgress() {
  const [{ raters }] = await db
    .select({ raters: count() })
    .from(schema.crowdRater)
    .where(and(isNotNull(schema.crowdRater.fetchedAt), notLike(schema.crowdRater.key, "none:%")));
  const [{ games }] = await db.select({ games: count() }).from(schema.game).where(isNotNull(schema.game.crowdVector));
  return { raters, games, target: CROWD_TARGET };
}
