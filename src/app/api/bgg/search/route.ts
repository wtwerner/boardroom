import { CASUAL_NIGHT } from "@/config";
import { auth } from "@/lib/auth";
import { hasBggToken } from "@/lib/bgg";
import { searchBggCards } from "@/lib/bgg-search";
import { loadSettings } from "@/lib/settings-store";

/**
 * BGG's games for what's being typed in a BGG search box (components/bgg-search.tsx). A route
 * rather than a server action so the box can drop a search it no longer needs (actions from one
 * page run one at a time, so stale ones would hold up the latest) and the browser can keep answers.
 */
export async function GET(request: Request) {
  const [session] = await Promise.all([auth.api.getSession({ headers: request.headers }), loadSettings()]);
  // Who requireUser lets in: not someone taken off the site, nor a casual account once the group has no casual night
  const access = (session?.user as { access?: string } | undefined)?.access;
  if (!session || access === "removed" || (access === "casual" && !CASUAL_NIGHT)) return Response.json({ error: "Sign in first." }, { status: 401 });

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2 || q.length > 100) return Response.json({ cards: [] });
  if (!hasBggToken()) return Response.json({ error: "Searching BGG needs an API token. Paste the game's BGG link instead." }, { status: 503 });

  try {
    const cards = await searchBggCards(q, request.signal);
    return Response.json({ cards }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (err) {
    // The box moved on to another search: nobody's reading this one
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("BGG search failed", err);
    return Response.json({ error: "BGG didn't answer. Try again in a minute." }, { status: 502 });
  }
}
