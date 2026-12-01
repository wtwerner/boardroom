/**
 * The few statistical tests Group taste needs, so it only says what the data supports.
 * Pure and tested.
 */

/** ln Γ(x), Lanczos */
function logGamma(x: number): number {
  const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let s = 1.000000000190015;
  for (const ci of c) s += ci / ++y;
  return -t + Math.log((2.5066282746310005 * s) / x);
}

/** Continued fraction for the incomplete beta function (Numerical Recipes' betacf) */
function betaFraction(a: number, b: number, x: number): number {
  const tiny = 1e-30;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const step = d * c;
    h *= step;
    if (Math.abs(step - 1) < 3e-12) break;
  }
  return h;
}

/** The regularized incomplete beta function I_x(a, b) */
export function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betaFraction(a, b, x)) / a : 1 - (front * betaFraction(b, a, 1 - x)) / b;
}

/** Two-sided p-value of Student's t with `df` degrees of freedom */
export const tPValue = (t: number, df: number) => incompleteBeta(df / (df + t * t), df / 2, 0.5);

/** Upper-tail p-value of an F statistic */
export const fPValue = (f: number, df1: number, df2: number) => (f <= 0 ? 1 : incompleteBeta(df2 / (df2 + df1 * f), df2 / 2, df1 / 2));

export type MeanTest = { n: number; mean: number; p: number };

/**
 * Is the average of `xs` away from 0? A t-test, with the spread floored at `minSd` so three
 * games that happen to agree closely can't look certain.
 */
export function meanTest(xs: number[], minSd = 0.6): MeanTest {
  const n = xs.length;
  const mean = n ? xs.reduce((a, b) => a + b, 0) / n : 0;
  if (n < 2) return { n, mean, p: 1 };
  const sd = Math.max(minSd, Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)));
  return { n, mean, p: tPValue(mean / (sd / Math.sqrt(n)), n - 1) };
}

/**
 * Do these groups (one per person) differ in their averages? One-way ANOVA's p-value: a small
 * one means people disagree about this more than chance would explain.
 */
export function groupsDiffer(groups: number[][], minSd = 0.6): number {
  const gs = groups.filter((g) => g.length > 0);
  const n = gs.reduce((a, g) => a + g.length, 0);
  const k = gs.length;
  if (k < 2 || n - k < 1) return 1;
  const grand = gs.flat().reduce((a, b) => a + b, 0) / n;
  const means = gs.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
  const between = gs.reduce((a, g, i) => a + g.length * (means[i] - grand) ** 2, 0) / (k - 1);
  const within = Math.max(minSd ** 2, gs.reduce((a, g, i) => a + g.reduce((s, x) => s + (x - means[i]) ** 2, 0), 0) / (n - k));
  return fPValue(between / within, k - 1, n - k);
}

/**
 * Benjamini–Hochberg: which of many tests to believe, keeping the share of false
 * discoveries among them near `rate`. Testing a hundred mechanics at once, some would look
 * real by luck; this keeps those out.
 */
export function discoveries(ps: number[], rate = 0.1): boolean[] {
  const order = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  let cut = -1;
  order.forEach(({ p }, rank) => {
    if (p <= ((rank + 1) / ps.length) * rate) cut = rank;
  });
  const out = new Array<boolean>(ps.length).fill(false);
  for (let r = 0; r <= cut; r++) out[order[r].i] = true;
  return out;
}

/** Pearson's correlation, with a 90% interval from Fisher's transform; null with fewer than 4 pairs */
export function correlation(xs: number[], ys: number[]): { r: number; n: number; low: number; high: number } | null {
  const n = xs.length;
  if (n < 4) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  if (!dx || !dy) return null;
  const r = Math.max(-0.999, Math.min(0.999, num / Math.sqrt(dx * dy)));
  const z = Math.atanh(r);
  const half = 1.645 / Math.sqrt(n - 3);
  return { r, n, low: Math.tanh(z - half), high: Math.tanh(z + half) };
}
