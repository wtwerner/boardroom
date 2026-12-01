import { DEMO } from "@/config";
import { refreshCrowd } from "@/lib/crowd-store";
import { loadSettings } from "@/lib/settings-store";

export const maxDuration = 300;

/**
 * Daily, apart from the nightly sync (which fills its own time): a step toward BGG's crowd taste
 * (crowd-store.ts). A few minutes of fetching a night builds the sample over a couple of weeks;
 * `pnpm crowd:sync` does it in one go from your machine.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (DEMO) return Response.json({ skipped: "demo" });
  await loadSettings({ fresh: true });
  try {
    return Response.json(await refreshCrowd({ budgetMs: 240_000 }));
  } catch (err) {
    return Response.json({ error: String(err) }, { status: 500 });
  }
}
