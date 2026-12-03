import clsx from "clsx";
import type { MeepleColor } from "@/db/enums";
import { Face } from "@/components/ui";
import { ReasonText } from "@/components/reason-text";
import type { MemberFit } from "@/lib/recommend";
import { saidVerb, sureness } from "@/lib/taste-words";

type Person = { id: string; name: string; image: string | null; color: MeepleColor | null };

export const percent = (p: number) => `${Math.round(p * 100)}%`;

/** One person's fit in words: "Alex: loves it", "Sam: 72%, a good guess" */
export function fitWords(name: string, f: MemberFit, you = false) {
  if (f.said) return `${name}: ${saidVerb(f.said, you, true)}`;
  return `${name}: ${percent(f.chance)} chance it beats ${you ? "your" : "their"} average, ${sureness(f.known)}`;
}

/**
 * Everyone's take on a game at a glance: each face sits along a line from below their average game to above it,
 * where the model puts them (or where what they said puts them). Bunched faces mean the
 * group agrees; spread out, it splits them. A face drawn faint is a rough guess; a solid one with a
 * dot is what they said. Faces that would overlap stack.
 */
export function TasteStrip({
  people,
  fits,
  meId,
  gap = 8,
  labels = true,
  className,
}: {
  people: Person[];
  fits: Record<string, MemberFit>;
  meId?: string;
  gap?: number;
  /** The line's ends and middle in words; a list says them once, on its first */
  labels?: boolean;
  className?: string;
}) {
  const placed = people
    .filter((p) => fits[p.id])
    .map((p) => ({ p, f: fits[p.id] }))
    .sort((a, b) => a.f.chance - b.f.chance);
  const at = dodge(
    placed.map(({ f }) => f.chance * 100),
    gap,
  );
  const said = placed.map(({ p, f }) => fitWords(p.id === meId ? "You" : p.name, f, p.id === meId)).join("; ");
  return (
    <div className={clsx("w-full", className)} role="img" aria-label={said}>
      <div className="relative mx-2.5 h-7">
        {/* The line, with its middle marked: their average game */}
        <div className="absolute inset-x-0 bottom-1 h-1 rounded-full bg-linear-to-r from-meeple-red/35 via-line to-meeple-green/45" />
        <div className="absolute bottom-0 left-1/2 h-2 w-px bg-slate/50" />
        {placed.map(({ p, f }, i) => (
          <span
            key={p.id}
            title={fitWords(p.id === meId ? "You" : p.name, f, p.id === meId)}
            className="absolute bottom-2 block size-4.5 -translate-x-1/2 leading-none"
            style={{ left: `${at[i]}%` }}
          >
            <Face
              src={p.image}
              name={p.name}
              color={p.color}
              className={clsx("block size-4.5 ring-2 ring-card", !f.said && f.known < 0.15 && "opacity-45", !f.said && f.known >= 0.15 && f.known < 0.35 && "opacity-75")}
            />
            {f.said && <span className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-ink ring-1 ring-card" />}
          </span>
        ))}
      </div>
      {labels && (
        <div className="mt-0.5 flex justify-between text-xs text-slate" aria-hidden>
          <span>below</span>
          <span>their average</span>
          <span>above</span>
        </div>
      )}
    </div>
  );
}

/**
 * Positions (0–100, sorted) nudged apart to at least `gap`, each bunch spread evenly around where
 * it really sits, so faces never cover each other and stay near their true place.
 */
export function dodge(xs: number[], gap: number): number[] {
  const out: number[] = [];
  let start = 0;
  const settle = (from: number, to: number) => {
    const n = to - from;
    const centre = xs.slice(from, to).reduce((a, b) => a + b, 0) / n;
    const first = Math.min(100 - (n - 1) * gap, Math.max(0, centre - ((n - 1) * gap) / 2));
    for (let i = 0; i < n; i++) out[from + i] = first + i * gap;
  };
  for (let i = 1; i <= xs.length; i++) {
    // A bunch ends where the next face is clear of where this bunch would reach
    const n = i - start;
    const reach = xs.slice(start, i).reduce((a, b) => a + b, 0) / n + ((n - 1) * gap) / 2;
    if (i === xs.length || xs[i] - reach >= gap) {
      settle(start, i);
      start = i;
    }
  }
  // Bunches settled apart can still meet: push any overlap to the right, then back from the end
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i], out[i - 1] + gap);
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i], i === out.length - 1 ? 100 : out[i + 1] - gap);
  return out.map((x) => Math.max(0, Math.min(100, x)));
}

/**
 * "Why?": everyone's take on one game in a popover, for anyone who wants more than the card says.
 * Each person: what they said, or the model's guess, how sure it is and its main reason. Native
 * popover, placed by CSS anchor positioning where the browser has it and centered where it doesn't.
 */
export function WhyPopover({
  id,
  people,
  fits,
  meId,
  label = "Why?",
}: {
  id: string;
  people: Person[];
  fits: Record<string, MemberFit>;
  meId?: string;
  label?: string;
}) {
  const nameOf = (uid: string) => (uid === meId ? "You" : (people.find((p) => p.id === uid)?.name ?? "Someone"));
  const rows = people.filter((p) => fits[p.id]).sort((a, b) => fits[b.id].chance - fits[a.id].chance);
  const anchor = `--why-${id}`;
  return (
    <>
      <button
        type="button"
        popoverTarget={`why-${id}`}
        className="text-[0.7rem] text-accent underline-offset-4 hover:underline"
        style={{ anchorName: anchor } as React.CSSProperties}
      >
        {label}
      </button>
      <div
        id={`why-${id}`}
        popover="auto"
        className="why-popover m-0 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-card p-3 text-left text-sm text-ink shadow-lg"
        style={{ positionAnchor: anchor } as React.CSSProperties}
      >
        <ul className="space-y-2.5">
          {rows.map((p) => {
            const f = fits[p.id];
            const you = p.id === meId;
            const why = f.said ? null : f.reasons.find((r) => r.tone === (f.chance >= 0.5 ? "good" : "bad"));
            return (
              <li key={p.id} className="flex gap-2">
                <Face src={p.image} name={p.name} color={p.color} className="mt-0.5 size-5" />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{you ? "You" : p.name}</span>
                    <span className="tabular shrink-0 text-slate">{f.said ? saidVerb(f.said, you, true) : percent(f.chance)}</span>
                  </div>
                  {!f.said && (
                    <p className="text-xs text-slate">
                      {sureness(f.known)}
                      {why && <>: <ReasonText reason={why} who={you ? null : p.name} nameOf={nameOf} /></>}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 border-t border-line pt-2 text-xs text-slate">
          A percentage is the chance they&apos;d enjoy it more than the average game they&apos;ve rated. Most of what people rate they like, so a game someone likes can still be under 50%. What someone has said shows instead.
        </p>
      </div>
    </>
  );
}
