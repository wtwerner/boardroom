import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Search, X } from "lucide-react";
import { type BggPick, BggMatches, linkedBggId } from "@/components/bgg-search";
import { buttonClass } from "@/components/ui";
import { matchTier } from "@/lib/bgg-rank";
import { withYear } from "@/lib/text";

type PickerGame = { id: number; name: string; year: number | null };

/**
 * One game for Log a play, found by typing: the games the group owns, has played or has planned
 * first, then BGG's, for one nobody here has (or its BGG link, pasted). Once one's picked it's
 * named, with a button to pick another.
 */
export function GameField({
  games,
  gameId,
  picked,
  onChange,
  index,
  label,
  canSearchBgg,
}: {
  games: PickerGame[];
  /** The game picked, as the form's draft keeps it ("" for none) */
  gameId: string;
  /** Found on BGG, so not in `games` */
  picked?: BggPick;
  onChange: (next: { gameId: string; picked?: BggPick }) => void;
  index: number;
  /** The box's name for screen readers, when it isn't one of several ("Game 1") */
  label?: string;
  canSearchBgg: boolean;
}) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const q = useDeferredValue(text.trim());
  const matches = useMemo(() => {
    if (!q || linkedBggId(q)) return [];
    return games
      .map((g) => ({ g, tier: matchTier(g.name, q) }))
      .filter((m) => m.tier < 4)
      .sort((a, b) => a.tier - b.tier || a.g.name.localeCompare(b.g.name))
      .slice(0, 8)
      .map((m) => m.g);
  }, [games, q]);
  const shownAbove = useMemo(() => new Set(matches.map((g) => g.id)), [matches]);

  const choose = (next: { gameId: string; picked?: BggPick }) => {
    onChange(next);
    setText("");
    setActive(-1);
  };

  if (gameId) {
    const id = Number(gameId);
    const known = games.find((g) => g.id === id);
    const name = known ? withYear(known) : picked?.name ? withYear({ name: picked.name, year: picked.year }) : "Game from BGG link";
    return (
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-line bg-card py-1.5 pr-1.5 pl-3">
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <button
          type="button"
          onClick={() => {
            onChange({ gameId: "" });
            // The box takes its place: keep the keyboard there
            requestAnimationFrame(() => input.current?.focus());
          }}
          className={buttonClass("ghost", "px-2 py-1 text-xs")}
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      <label className="relative block">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={matches.length > 0}
          aria-controls={listId}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={label ?? `Game ${index + 1}`}
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && matches.length) {
              e.preventDefault();
              setActive((a) => Math.min(matches.length - 1, a + 1));
            } else if (e.key === "ArrowUp" && matches.length) {
              e.preventDefault();
              setActive((a) => Math.max(-1, a - 1));
            } else if (e.key === "Enter") {
              // Picks what's highlighted, or the only match; never submits the form half filled
              e.preventDefault();
              const linked = linkedBggId(text);
              if (linked) choose({ gameId: String(linked), picked: { id: linked, name: null, year: null } });
              else if (active >= 0) choose({ gameId: String(matches[active].id) });
              else if (matches.length === 1) choose({ gameId: String(matches[0].id) });
            } else if (e.key === "Escape" && text) {
              e.preventDefault();
              setText("");
              setActive(-1);
            }
          }}
          placeholder="Search by name, or paste a BGG link"
          className="w-full rounded-lg border border-line bg-table py-2 pr-3 pl-9 text-base sm:text-sm"
        />
      </label>
      {matches.length > 0 && (
        <ul id={listId} role="listbox" aria-label="Games here" className="grid grid-cols-1 gap-1">
          {matches.map((g, i) => (
            // The box keeps focus and the keys (aria-activedescendant); a tap picks
            <li
              key={g.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => choose({ gameId: String(g.id) })}
              onMouseEnter={() => setActive(i)}
              className={clsx("cursor-pointer truncate rounded-lg border px-3 py-1.5", i === active ? "border-ink/70 bg-felt-soft" : "border-line bg-card")}
            >
              {withYear(g)}
            </li>
          ))}
        </ul>
      )}
      {q.length >= 2 && !matches.length && !linkedBggId(q) && <p className="text-slate">Nothing here called that{canSearchBgg ? "." : ". Paste its BGG link to add it."}</p>}
      {(canSearchBgg || linkedBggId(q)) && (
        <BggMatches query={text} shownAbove={shownAbove} onPick={(g) => choose({ gameId: String(g.id), picked: g })} pickLabel="Pick" />
      )}
    </div>
  );
}

/** For a remove button beside a game: the field and the button side by side */
export function RemoveGame({ index, onRemove }: { index: number; onRemove: () => void }) {
  return (
    <button type="button" aria-label={`Remove game ${index + 1}`} onClick={onRemove} className={buttonClass("ghost", "self-start px-2 py-2")}>
      <X className="size-4" />
    </button>
  );
}
