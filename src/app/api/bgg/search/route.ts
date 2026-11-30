import { auth } from "@/lib/auth";
import { hasBggToken } from "@/lib/bgg";
import { searchBggCards } from "@/lib/bgg-search";

/**
 * BGG's games for what's being typed in a BGG search box (components/bgg-search.tsx). A route
 * rather than a server action so the box can drop a search it no longer needs (actions from one
 * page run one at a time, so stale ones would hold up the latest) and the browser can keep answers.
 */
export async function GET(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session || (session.user as { access?: string }).access === "removed") return Response.json({ error: "Sign in first." }, { status: 401 });

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 3 || q.length > 100) return Response.json({ cards: [] });
  if (!hasBggToken()) return Response.json({ error: "Searching BGG needs an API token. Paste the game's BGG link instead." }, { status: 503 });

  try {
    const cards = await searchBggCards(q);
    return Response.json({ cards }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (err) {
    console.error("BGG search failed", err);
    return Response.json({ error: "BGG didn't answer. Try again in a minute." }, { status: 502 });
  }
}
