/**
 * Records the README's clips (docs/assets/clips) from the seeded group, the same way every time:
 * one viewport, a drawn cursor with a ring on each click, eased mouse moves, light and dark.
 *
 *   pnpm dev                          # on the local database, in another terminal
 *   pnpm clips                        # every clip, or name some: pnpm clips ranking shelf
 *
 * Each take reseeds the local database first (as pnpm seed:dev does), so don't keep anything
 * there you want. Needs Google Chrome (or CHROME_PATH), and ffmpeg and gifski on the PATH
 * (brew install ffmpeg gifski). CLIPS_URL is the dev server, http://localhost:3000 by default.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Locator, type Page } from "playwright-core";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { seedGroup } from "@/lib/demo-seed";

const BASE = (process.env.CLIPS_URL ?? "http://localhost:3000").replace(/\/$/, "");
const W = 1280, H = 800, SCALE = 2;
const FPS = 20, WIDTH = 1000;
const OUT = "docs/assets/clips";
const WORK = join(tmpdir(), "boardroom-clips");

if (!(process.env.DATABASE_URL ?? "file:local.db").startsWith("file:")) {
  throw new Error("record-clips reseeds the database, so it only runs against a local file: database");
}
for (const [tool, flag] of [["ffmpeg", "-version"], ["gifski", "--version"]]) {
  try {
    execFileSync(tool, [flag], { stdio: "ignore" });
  } catch {
    throw new Error(`${tool} isn't on the PATH: brew install ffmpeg gifski`);
  }
}

/** The cursor and click ring drawn into the page, and the dev overlay hidden */
const STAGE = `(() => {
  const css = document.createElement("style");
  css.textContent = \`
    nextjs-portal, [data-nextjs-toast], [data-next-badge-root] { display: none !important; }
    html { scrollbar-width: none; }
    #clip-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none;
      width: 22px; height: 22px; transform: translate(-100px, -100px); will-change: transform;
      filter: drop-shadow(0 1px 2px rgba(0,0,0,.35)); }
    .clip-ring { position: fixed; z-index: 2147483646; pointer-events: none; width: 34px; height: 34px;
      margin: -17px 0 0 -17px; border-radius: 50%; border: 2px solid rgba(80,120,255,.85);
      background: rgba(80,120,255,.18); animation: clip-ring .45s ease-out forwards; }
    @keyframes clip-ring { from { transform: scale(.35); opacity: 1 } to { transform: scale(1.25); opacity: 0 } }\`;
  const arrow = '<svg viewBox="0 0 22 22" xmlns="http://www.w3.org/2000/svg"><path d="M3 2 L3 18 L7.2 14.2 L10 20.5 L12.8 19.3 L10.1 13.1 L15.8 13.1 Z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  let at = null;
  const place = (c) => at && (c.style.transform = "translate(" + (at[0] - 3) + "px, " + (at[1] - 2) + "px)");
  const mount = () => {
    if (document.getElementById("clip-cursor")) return;
    document.head.appendChild(css);
    const c = document.createElement("div");
    c.id = "clip-cursor";
    c.innerHTML = arrow;
    document.body.appendChild(c);
    place(c);
  };
  addEventListener("mousemove", (e) => {
    at = [e.clientX, e.clientY];
    const c = document.getElementById("clip-cursor");
    if (c) place(c);
  }, true);
  addEventListener("mousedown", (e) => {
    const r = document.createElement("div");
    r.className = "clip-ring";
    r.style.left = e.clientX + "px";
    r.style.top = e.clientY + "px";
    document.body.appendChild(r);
    setTimeout(() => r.remove(), 500);
  }, true);
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", mount);
  else mount();
})();`;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Moves and clicks that look like a person's: eased, with a beat before each click */
function director(page: Page) {
  let at: [number, number] = [W * 0.6, H * 0.55];
  const wait = (ms: number) => page.waitForTimeout(ms);
  async function move(x: number, y: number) {
    const [x0, y0] = at;
    const ms = Math.min(900, 320 + Math.hypot(x - x0, y - y0) * 0.6);
    const steps = Math.max(8, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
      const t = ease(i / steps);
      await page.mouse.move(x0 + (x - x0) * t, y0 + (y - y0) * t);
      await wait(ms / steps);
    }
    at = [x, y];
  }
  async function box(locator: Locator) {
    await locator.waitFor({ state: "visible" });
    const b = await locator.boundingBox();
    if (!b) throw new Error(`Not on screen: ${locator}`);
    return b;
  }
  return {
    wait,
    move,
    async hover(locator: Locator) {
      const b = await box(locator);
      await move(b.x + b.width / 2, b.y + b.height / 2);
    },
    async click(locator: Locator, after = 700) {
      const b = await box(locator);
      await move(b.x + Math.min(b.width / 2, 60), b.y + b.height / 2);
      await wait(140);
      await page.mouse.down();
      await wait(90);
      await page.mouse.up();
      await wait(after);
    },
  };
}

type Director = ReturnType<typeof director>;
/** Sets the page up off camera, then returns the take */
type Clip = (page: Page, d: Director) => Promise<() => Promise<void>>;

/** Scrolls at once, before the take: Chrome's screencast can show a sticky element where it was mid-scroll */
const jumpTo = (locator: Locator, offset: number) =>
  locator.evaluate((el, offset) => scrollTo({ top: el.getBoundingClientRect().top + scrollY - offset }), offset);

const clips: Record<string, Clip> = {
  // Answering "Which would you rather play?" until each heavy game slots into the list beside it
  async ranking(page, d) {
    await page.goto(`${BASE}/rankings/mine`, { waitUntil: "load" });
    const ask = page.locator('[aria-labelledby="place-title-heavy"]');
    await ask.waitFor();
    await jumpTo(page.locator("#heavy-title"), 24);
    return async () => {
      await d.wait(900);
      const choice = ask.locator(".grid > button");
      for (const pick of [0, 1, 0, 0, 1, 0, 1]) {
        const n = await choice.count();
        if (!n) break;
        await d.click(choice.nth(Math.min(pick, n - 1)), 900);
      }
      await d.wait(1400);
    };
  },

  // Planning an event: who's coming re-scores the picks, Light puts a new one on top, propose it
  async plan(page, d) {
    await page.goto(`${BASE}/events/${await nextNightToPlan()}`, { waitUntil: "load" });
    const heading = page.getByRole("heading", { name: /Recommendations to propose/ });
    await heading.waitFor();
    await jumpTo(heading, 20);
    return async () => {
      await d.wait(800);
      const coming = page.locator("fieldset", { hasText: "Who's coming?" }).getByRole("button");
      const off = coming.and(page.locator('[aria-pressed="false"]')).first();
      await d.click((await off.count()) ? off : coming.nth(1), 1300);
      await d.click(page.locator("fieldset", { hasText: "How meaty?" }).getByRole("button", { name: "Light" }), 1400);
      const best = page.getByRole("list", { name: "Best fits" }).locator("li").first();
      await d.hover(best);
      await d.wait(500);
      await d.click(best.getByRole("button", { name: "Propose" }), 1800);
    };
  },

  // Shelf: pick who's playing, and their games come first in order of what they'd enjoy together
  async shelf(page, d) {
    await page.goto(`${BASE}/shelf`, { waitUntil: "load" });
    const facet = page.locator("details", { has: page.locator("summary", { hasText: "Playing with" }) }).first();
    await facet.waitFor();
    // Fold the facets above it, as someone would, so Playing with is in view
    await page.evaluate(() => {
      for (const det of document.querySelectorAll<HTMLDetailsElement>("aside details")) {
        if (/^(Players|Time|Weight)/.test(det.querySelector("summary")?.textContent?.trim() ?? "")) det.open = false;
      }
      scrollTo({ top: 0 });
    });
    await page.waitForTimeout(1500);
    return async () => {
      await d.wait(900);
      for (const name of ["Alex", "Jordan", "Casey"]) await d.click(facet.locator("label", { hasText: name }).first(), 1000);
      await d.move(W * 0.62, H * 0.5);
      await d.wait(2200);
    };
  },

  // On the night: tap the game locked in to log it, then rate it with a face
  async night(page, d) {
    await page.goto(`${BASE}/events/${await nightOnNow()}`, { waitUntil: "load" });
    const log = page.getByRole("button", { name: /^Log / }).first();
    await log.waitFor();
    await page.evaluate(() => scrollTo({ top: 0 }));
    await page.waitForTimeout(1200);
    return async () => {
      await d.wait(900);
      await d.click(log, 1700);
      const faces = page.getByRole("group", { name: /^How was / }).last();
      await d.click(faces.getByRole("button").first(), 900);
      await d.move(W * 0.6, H * 0.55);
      await d.wait(1200);
    };
  },
};

/** The next game night with no game locked in */
async function nextNightToPlan() {
  const now = new Date();
  const nights = await db.query.gameNight.findMany({ where: and(eq(schema.gameNight.night, "core"), eq(schema.gameNight.findingDate, false)) });
  const locked = new Set((await db.query.gamePlan.findMany({ where: eq(schema.gamePlan.chosen, true) })).map((p) => p.gameNightId));
  const next = nights.filter((n) => n.startsAt && n.startsAt > now && !locked.has(n.id)).sort((a, b) => +a.startsAt! - +b.startsAt!)[0];
  if (!next) throw new Error("The seeded group has no game night to plan");
  return next.id;
}

/** The game night the seed starts an hour ago, so it's on */
async function nightOnNow() {
  const now = Date.now();
  const nights = await db.query.gameNight.findMany({ where: eq(schema.gameNight.night, "core") });
  const on = nights.find((n) => n.startsAt && +n.startsAt <= now && +n.startsAt > now - 3 * 3600e3);
  if (!on) throw new Error("The seeded group has no game night on");
  return on.id;
}

type Frame = { t: number; file: string };

async function record(name: string, scheme: "light" | "dark") {
  await seedGroup();
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, colorScheme: scheme });
  // Signs in as the seeded Sam, who only exists in the made-up group
  const signIn = await context.request.post(`${BASE}/api/dev-login`, { form: { userId: "u-sam" }, maxRedirects: 0 });
  if (signIn.status() >= 400) throw new Error(`Couldn't sign in as the seeded Sam at ${BASE}: is pnpm dev running on the local database?`);
  await context.addInitScript(STAGE);
  const page = await context.newPage();

  const dir = join(WORK, `${name}-${scheme}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Chrome's own screencast: full-resolution frames, each with when it was painted
  const cdp = await context.newCDPSession(page);
  const frames: Frame[] = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(data, "base64"));
    frames.push({ t: metadata.timestamp ?? Date.now() / 1000, file });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, maxWidth: W * SCALE, maxHeight: H * SCALE });

  const d = director(page);
  const take = await clips[name](page, d);
  await page.mouse.move(W * 0.6, H * 0.55);
  await d.wait(600);
  const start = Date.now() / 1000;
  await take();
  const end = Date.now() / 1000;
  await cdp.send("Page.stopScreencast");
  await browser.close();
  encode(`${name}-${scheme}`, frames, start, end);
}

/** The take resampled to a steady frame rate, each distinct frame scaled once, then gifski */
function encode(name: string, frames: Frame[], start: number, end: number) {
  if (!frames.length) throw new Error(`No frames for ${name}`);
  const picked: string[] = [];
  let i = 0;
  for (let t = start; t <= end; t += 1 / FPS) {
    while (i + 1 < frames.length && frames[i + 1].t <= t) i++;
    picked.push(frames[i].file);
  }
  const scaled = new Map<string, string>();
  for (const src of new Set(picked)) {
    const png = src.replace(/\.jpg$/, ".png");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-vf", `scale=${WIDTH}:-1:flags=lanczos`, png]);
    scaled.set(src, png);
  }
  const gif = join(OUT, `${name}.gif`);
  execFileSync("gifski", ["--quiet", "--fps", String(FPS), "--quality", "88", "--width", String(WIDTH), "-o", gif, ...picked.map((s) => scaled.get(s)!)]);
  console.log(`${gif}  ${(end - start).toFixed(1)}s, ${Math.round(statSync(gif).size / 1024)} KB`);
}

async function main() {
  const names = process.argv.slice(2);
  for (const name of names) if (!clips[name]) throw new Error(`No clip called ${name}: ${Object.keys(clips).join(", ")}`);
  for (const name of names.length ? names : Object.keys(clips)) {
    for (const scheme of ["light", "dark"] as const) await record(name, scheme);
  }
  rmSync(WORK, { recursive: true, force: true });
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
