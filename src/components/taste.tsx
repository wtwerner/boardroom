import clsx from "clsx";
import type { MeepleColor } from "@/db/enums";
import { Empty, Face } from "@/components/ui";
import type { Alike, Leaning } from "@/lib/taste-insights";
import { WEIGHT_STEPS, leaningPhrase } from "@/lib/taste-insights";

type Person = { id: string; name: string; image: string | null; color: MeepleColor | null };

/** A leaning as a chip: ↑ for above their usual, ↓ below, with the games it rests on. An early sign is dashed and says "maybe". */
export function LeaningChips({ leanings, empty }: { leanings: Pick<Leaning, "key" | "kind" | "label" | "n" | "mean" | "clear">[]; empty: string }) {
  if (!leanings.length) return <p className="text-sm text-slate">{empty}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {leanings.map((l) => (
        <li
          key={l.key}
          title={`${l.clear ? "Clear" : "An early sign, could still be chance"}: ${Math.abs(l.mean).toFixed(1)} steps ${l.mean > 0 ? "above" : "below"} their average over ${l.n} games`}
          className={clsx(
            "rounded-full px-2.5 py-1 text-sm text-ink",
            !l.clear ? "border border-dashed border-slate/50" : l.mean > 0 ? "bg-meeple-green/15" : "bg-meeple-red/12",
          )}
        >
          <span aria-hidden>{l.mean > 0 ? "↑ " : "↓ "}</span>
          <span className="sr-only">{l.mean > 0 ? "Above their average: " : "Below their average: "}</span>
          {leaningPhrase(l)} <span className="tabular text-xs text-slate">({l.n})</span>
          {!l.clear && <span className="text-xs text-slate"> maybe</span>}
        </li>
      ))}
    </ul>
  );
}

const VERDICT: Record<Alike["verdict"], { short: string; tone: string }> = {
  "very alike": { short: "very alike", tone: "bg-meeple-green/35" },
  alike: { short: "alike", tone: "bg-meeple-green/15" },
  "too soon to say": { short: "?", tone: "bg-line/40" },
  different: { short: "differ", tone: "bg-meeple-red/12" },
  opposite: { short: "opposite", tone: "bg-meeple-red/30" },
};

/** How alike each pair's taste is, as a grid: the word says it, the color backs it up. "?" until the games they share say either way. */
export function AlikeGrid({ people, pairs }: { people: Person[]; pairs: Alike[] }) {
  const pair = (a: string, b: string) => pairs.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr>
            <th />
            {people.slice(1).map((p) => (
              <th key={p.id} scope="col" className="px-1 pb-1 font-normal">
                <span className="flex flex-col items-center gap-0.5">
                  <Face src={p.image} name={p.name} color={p.color} className="size-6" />
                  <span className="max-w-16 truncate text-slate">{p.name}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.slice(0, -1).map((row, i) => (
            <tr key={row.id}>
              <th scope="row" className="pr-2 text-left font-normal">
                <span className="flex items-center gap-1.5">
                  <Face src={row.image} name={row.name} color={row.color} className="size-6" />
                  <span className="max-w-20 truncate">{row.name}</span>
                </span>
              </th>
              {people.slice(1).map((col, j) => {
                if (j < i) return <td key={col.id} />;
                const p = pair(row.id, col.id);
                const v = p ? VERDICT[p.verdict] : null;
                return (
                  <td
                    key={col.id}
                    title={
                      p
                        ? `${row.name} & ${col.name}: ${p.verdict} (correlation ${p.r.toFixed(2)}, likely between ${p.low.toFixed(2)} and ${p.high.toFixed(2)}, over ${p.n} games both rated)`
                        : `${row.name} & ${col.name} haven't rated enough of the same games`
                    }
                    className={clsx("h-10 min-w-16 rounded-md px-1.5 text-center", v?.tone ?? "bg-line/25")}
                  >
                    <span className="block font-medium">{v?.short ?? "–"}</span>
                    {p && <span className="tabular block text-[0.65rem] text-slate">{p.n} games</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type Curve = { userId: string; curve: { weight: number; mean: number; games: number }[]; sweetSpot: number | null };

/**
 * How each person rates games by weight: one line each, above the middle line for weights they
 * rate above their average, below for under it. Each line is named at its end and in the legend,
 * since meeple colors can repeat; a dot marks each sweet spot. A table under it says the same.
 */
export function WeightChart({ people, curves }: { people: Person[]; curves: Curve[] }) {
  const shown = curves.filter((c) => c.curve.length >= 2);
  if (!shown.length) return <Empty>Not enough rated games with a BGG weight yet.</Empty>;
  const W = 460;
  const H = 230;
  const pad = { l: 92, r: 64, t: 12, b: 46 };
  const extent = Math.max(0.6, ...shown.flatMap((c) => c.curve.map((p) => Math.abs(p.mean))));
  const x = (w: number) => pad.l + ((w - 1) / 4) * (W - pad.l - pad.r);
  const y = (z: number) => pad.t + ((extent - z) / (2 * extent)) * (H - pad.t - pad.b);
  const person = (id: string) => people.find((p) => p.id === id);
  const stroke = (id: string) => {
    const c = person(id)?.color;
    return c ? `var(--meeple-${c})` : "var(--slate)";
  };
  // Name labels at the line ends, nudged apart so they don't collide
  const ends = shown.map((c) => ({ id: c.userId, y: y(c.curve.at(-1)!.mean), x: x(c.curve.at(-1)!.weight) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 12) ends[i].y = ends[i - 1].y + 12;

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="How each person rates games by BGG weight, from 1 (light) to 5 (heavy)">
        {/* Recessive grid: the weights, and the middle line (their average game) */}
        {[1, 2, 3, 4, 5].map((w) => (
          <g key={w}>
            <line x1={x(w)} x2={x(w)} y1={pad.t} y2={H - pad.b} className="stroke-line" strokeWidth={1} />
            <text x={x(w)} y={H - pad.b + 14} textAnchor="middle" className="fill-slate text-[13px]">
              {w}
            </text>
          </g>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 6} textAnchor="middle" className="fill-slate text-[12px]">
          BGG weight
        </text>
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} className="stroke-slate/60" strokeDasharray="4 3" strokeWidth={1} />
        <text x={pad.l - 6} y={y(0) + 4} textAnchor="end" className="fill-slate text-[12px]">
          Their average
        </text>
        <text x={pad.l - 6} y={pad.t + 8} textAnchor="end" className="fill-slate text-[12px]">
          Rated higher
        </text>
        <text x={pad.l - 6} y={H - pad.b} textAnchor="end" className="fill-slate text-[12px]">
          Rated lower
        </text>
        {shown.map((c) => {
          const name = person(c.userId)?.name ?? "";
          const d = c.curve.map((p, i) => `${i ? "L" : "M"}${x(p.weight).toFixed(1)},${y(p.mean).toFixed(1)}`).join(" ");
          const spot = c.sweetSpot !== null ? c.curve.find((p) => p.weight === c.sweetSpot) : null;
          return (
            <g key={c.userId}>
              <path d={d} fill="none" stroke={stroke(c.userId)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {c.curve.map((p) => (
                // Hover targets bigger than the line: each step names who, the weight, and how much it rests on
                <circle key={p.weight} cx={x(p.weight)} cy={y(p.mean)} r={7} className="fill-transparent">
                  <title>{`${name}, weight ${p.weight}: ${p.mean >= 0 ? "above" : "below"} their average, from about ${Math.round(p.games)} games`}</title>
                </circle>
              ))}
              {spot && <circle cx={x(spot.weight)} cy={y(spot.mean)} r={4.5} fill={stroke(c.userId)} className="stroke-card" strokeWidth={2} />}
            </g>
          );
        })}
        {ends.map((e) => (
          <text key={e.id} x={e.x + 8} y={e.y + 4} className="fill-ink text-[13px]">
            {person(e.id)?.name}
          </text>
        ))}
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate">
        {shown.map((c) => {
          const p = person(c.userId);
          return (
            <span key={c.userId} className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded-full" style={{ background: stroke(c.userId) }} />
              {p && <Face src={p.image} name={p.name} color={p.color} className="size-4" />}
              <span className="text-ink">{p?.name}</span>
              {c.sweetSpot !== null && <span>best around {c.sweetSpot.toFixed(1)}</span>}
            </span>
          );
        })}
      </figcaption>
      <details className="text-xs text-slate">
        <summary className="cursor-pointer">As a table</summary>
        <table className="mt-2 w-full text-left tabular">
          <thead>
            <tr>
              <th className="py-1 font-medium">Weight</th>
              {shown.map((c) => (
                <th key={c.userId} className="py-1 font-medium">
                  {person(c.userId)?.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {WEIGHT_STEPS.filter((w) => Number.isInteger(w * 2)).map((w) => (
              <tr key={w} className="border-t border-line">
                <td className="py-1">{w.toFixed(1)}</td>
                {shown.map((c) => {
                  const p = c.curve.find((q) => q.weight === w);
                  return <td key={c.userId}>{p ? `${p.mean >= 0 ? "+" : "−"}${Math.abs(p.mean).toFixed(1)}` : "–"}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-1">Steps above (+) or below (−) their average rating, smoothed over games near that weight.</p>
      </details>
    </figure>
  );
}

/** How closely someone's ratings follow BGG's average, as a sentence, from the correlation's interval */
export function crowdWords(name: string, c: { r: number; low: number; high: number } | null) {
  if (!c) return null;
  if (c.low > 0.4) return `${name} rates games much like BGG's average does.`;
  if (c.low > 0.1) return `${name} mostly rates games like BGG's average does.`;
  if (c.high < 0.25) return `${name}'s ratings don't follow BGG's average.`;
  return `Not clear yet how ${name}'s ratings compare with BGG's average.`;
}
