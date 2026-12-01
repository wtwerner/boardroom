import Link from "next/link";
import clsx from "clsx";
import { TIERS, type Night, type Tier } from "@/db/enums";
import { TIER_LABEL } from "@/lib/tier";

/** Reads `?tier=` from search params: the heavy games unless it says casual. */
export const tierParam = (value: string | string[] | undefined): Tier => (value === "light" ? "light" : "heavy");

/** The group's lists for a kind of night, scrolled to one weight's */
export function rankingsHref(tier: Tier, night?: Night) {
  return `/rankings${night === "casual" ? "?night=casual" : ""}#${tier}`;
}

/** A page in one tier, and on Rankings, one night's group list (the core group's unless it says casual) */
export function tierHref(path: string, tier: Tier, night?: Night) {
  const query = new URLSearchParams({ ...(tier === "light" ? { tier } : {}), ...(night === "casual" ? { night } : {}) }).toString();
  return query ? `${path}?${query}` : path;
}

/** Each tier is its own ranking: games are only compared with their own kind. `waiting` counts the new games to place in each. */
export function TierSwitch({ current, path, waiting, night }: { current: Tier; path: string; waiting?: Partial<Record<Tier, number>>; night?: Night }) {
  const tab = (active: boolean) =>
    clsx("flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium", active ? "bg-card text-ink shadow-token" : "text-slate hover:text-ink");
  return (
    <nav aria-label="Which games" className="flex w-fit gap-1 rounded-lg border border-line bg-table p-1">
      {TIERS.map((t) => (
        <Link key={t} href={tierHref(path, t, night)} aria-current={current === t ? "page" : undefined} className={tab(current === t)}>
          {TIER_LABEL[t]}
          {!!waiting?.[t] && (
            <span className="tabular rounded-full bg-meeple-yellow px-1.5 text-xs font-semibold text-ink">
              {waiting[t]}
              <span className="sr-only"> new</span>
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}
