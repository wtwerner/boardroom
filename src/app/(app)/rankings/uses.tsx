import clsx from "clsx";
import { CalendarDays, Sparkles, Trophy } from "lucide-react";

/**
 * Rating and ranking, told apart by the question each answers and what each feeds, in the same
 * words wherever they show (Rankings, Rate games, Your ranking). Both feed the taste model behind
 * an event's recommendations and Discover; only rankings make the group's favorites.
 */
export const TASTE = {
  rate: { question: "Do you like it?", uses: ["events", "discover"] },
  rank: { question: "Which do you like more?", uses: ["favorites", "events", "discover"] },
} as const;

const USE = {
  favorites: { label: "Group favorites", icon: Trophy },
  events: { label: "Event picks", icon: CalendarDays },
  discover: { label: "Discover", icon: Sparkles },
} as const;

/** "Used for" and a tag for each place it counts */
export function UsedFor({ kind, className }: { kind: keyof typeof TASTE; className?: string }) {
  return (
    <p className={clsx("flex flex-wrap items-center gap-1.5 text-xs text-slate", className)}>
      Used for
      {TASTE[kind].uses.map((u) => {
        const { label, icon: Icon } = USE[u];
        return (
          <span key={u} className="inline-flex items-center gap-1 rounded-full border border-line bg-table px-2 py-0.5 font-medium text-ink">
            <Icon className="size-3 text-accent" aria-hidden />
            {label}
          </span>
        );
      })}
    </p>
  );
}

/** Under a page's title: its question, then what it's used for */
export function TasteLede({ kind }: { kind: keyof typeof TASTE }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <p className="text-lg text-slate">{TASTE[kind].question}</p>
      <UsedFor kind={kind} />
    </div>
  );
}
