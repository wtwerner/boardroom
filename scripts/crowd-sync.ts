/**
 * Builds the BGG crowd sample in one go (crowd-store.ts), without the nightly time limit: the
 * cron does a few minutes a day, this does as long as it takes (about half an hour from nothing).
 *
 *   pnpm crowd:sync                                         # uses .env.local
 *   op run --env-file=.env.production.op -- pnpm crowd:sync # production
 */
export {};

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // Variables already set are enough
  }
  const { refreshCrowd } = await import("@/lib/crowd-store");
  for (let round = 1; ; round++) {
    const r = await refreshCrowd({ budgetMs: 15 * 60_000 });
    console.log(`Round ${round}:`, r);
    if (!("sampled" in r) || (r.sampled === 0 && r.fetched === 0)) break;
  }
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
