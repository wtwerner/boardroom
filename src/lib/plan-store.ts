import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Proposing games for a core night and voting on them, shared by the site's actions and the
 * Discord handlers, so either place ends up the same. Whoever calls these checks that the person
 * may, and updates the night's post (syncNightPostLater).
 */

/** Propose a game, with the proposer's vote on it. One proposed already only gets the vote. */
export async function proposeGame(nightId: number, gameId: number, userId: string): Promise<{ already: boolean }> {
  return db.transaction(async (tx) => {
    const existing = await tx.query.gamePlan.findFirst({
      where: and(eq(schema.gamePlan.gameNightId, nightId), eq(schema.gamePlan.gameId, gameId)),
      columns: { id: true },
    });
    const planId =
      existing?.id ??
      (await tx.insert(schema.gamePlan).values({ gameId, night: "core", gameNightId: nightId, createdBy: userId }).returning({ id: schema.gamePlan.id }))[0].id;
    await tx.insert(schema.planVote).values({ planId, userId }).onConflictDoNothing();
    return { already: Boolean(existing) };
  });
}

/** "I'd play it" on one proposal, or taking it back */
export async function votePlan(planId: number, userId: string, on: boolean) {
  if (on) await db.insert(schema.planVote).values({ planId, userId }).onConflictDoNothing();
  else await db.delete(schema.planVote).where(and(eq(schema.planVote.planId, planId), eq(schema.planVote.userId, userId)));
}

/**
 * Someone's votes on the proposals a menu showed them: on for the ones picked, off for the rest
 * of those. Proposals the menu didn't show (another menu's, or proposed since) keep their votes,
 * and ones taken off the night since are passed over.
 */
export async function setVotes(nightId: number, userId: string, shown: number[], picked: number[]) {
  if (!shown.length) return;
  await db.transaction(async (tx) => {
    const plans = await tx
      .select({ id: schema.gamePlan.id })
      .from(schema.gamePlan)
      .where(and(eq(schema.gamePlan.gameNightId, nightId), inArray(schema.gamePlan.id, shown)));
    const on = plans.filter((p) => picked.includes(p.id)).map((p) => p.id);
    const off = plans.filter((p) => !picked.includes(p.id)).map((p) => p.id);
    if (on.length) await tx.insert(schema.planVote).values(on.map((planId) => ({ planId, userId }))).onConflictDoNothing();
    if (off.length) await tx.delete(schema.planVote).where(and(inArray(schema.planVote.planId, off), eq(schema.planVote.userId, userId)));
  });
}
