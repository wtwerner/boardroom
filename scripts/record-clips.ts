/**
 * Records the README's clips (docs/assets/clips) and takes its screenshots (docs/assets/screenshots)
 * from the seeded group, the same way every time, in light and dark. Clips have one viewport, a
 * drawn cursor with a ring on each click and eased mouse moves; screenshots are of the demo's group,
 * with its tables, wins and game day.
 *
 *   pnpm dev                          # on the local database, in another terminal
 *   pnpm clips                        # all of them, or name some: pnpm clips ranking home
 *
 * Each one reseeds the local database first (as pnpm seed:dev does), so don't keep anything
 * there you want. Needs Google Chrome (or CHROME_PATH), and for clips ffmpeg and gifski on the
 * PATH (brew install ffmpeg gifski). CLIPS_URL is the dev server, http://localhost:3000 by default.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type BrowserContext, type Locator, type Page } from "playwright-core";
import { and, eq, gt, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { seedDemoExtras, seedGroup } from "@/lib/demo-seed";

const BASE = (process.env.CLIPS_URL ?? "http://localhost:3000").replace(/\/$/, "");
const W = 1280, H = 800, SCALE = 2;
const FPS = 20, WIDTH = 1000;
const OUT = "docs/assets/clips";
const SHOTS = "docs/assets/screenshots";
const WORK = join(tmpdir(), "boardroom-clips");

if (!(process.env.DATABASE_URL ?? "file:local.db").startsWith("file:")) {
  throw new Error("record-clips reseeds the database, so it only runs against a local file: database");
}

function needEncoders() {
  for (const [tool, flag] of [["ffmpeg", "-version"], ["gifski", "--version"]]) {
    try {
      execFileSync(tool, [flag], { stdio: "ignore" });
    } catch {
      throw new Error(`${tool} isn't on the PATH: brew install ffmpeg gifski`);
    }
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

/** The demo's next game night: repeating, with a game locked in */
async function nextRepeating() {
  const nights = await db.query.gameNight.findMany({
    where: and(eq(schema.gameNight.night, "core"), isNotNull(schema.gameNight.repeatRule), gt(schema.gameNight.startsAt, new Date())),
  });
  const next = nights.sort((a, b) => +a.startsAt! - +b.startsAt!)[0];
  if (!next) throw new Error("The seeded group has no repeating game night coming up");
  return next.id;
}

async function eventCalled(title: string) {
  const n = await db.query.gameNight.findFirst({ where: eq(schema.gameNight.title, title) });
  if (!n) throw new Error(`The seeded group has no event called ${title}`);
  return n.id;
}

/** The casual night people are bringing games to: CASUAL_NIGHT has to be on */
async function casualWithBringList() {
  const bring = await db.query.gamePlan.findFirst({ where: and(eq(schema.gamePlan.night, "casual"), isNotNull(schema.gamePlan.bringerId)) });
  if (!bring?.gameNightId) throw new Error("The seeded group has no casual night with a bring list: is CASUAL_NIGHT on in .env.local?");
  return bring.gameNightId;
}

type Frame = { t: number; file: string };

type Scheme = "light" | "dark";

/** Chrome, signed in as the seeded Sam (who only exists in the made-up group), with the stage set */
async function open(scheme: Scheme, viewport = { width: W, height: H }) {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
  const context: BrowserContext = await browser.newContext({ viewport, deviceScaleFactor: SCALE, colorScheme: scheme });
  const signIn = await context.request.post(`${BASE}/api/dev-login`, { form: { userId: "u-sam" }, maxRedirects: 0 });
  if (signIn.status() >= 400) throw new Error(`Couldn't sign in as the seeded Sam at ${BASE}: is pnpm dev running on the local database?`);
  await context.addInitScript(STAGE);
  return { browser, page: await context.newPage() };
}

async function record(name: string, scheme: Scheme) {
  await seedGroup();
  const { browser, page } = await open(scheme);
  const context = page.context();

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

type Area = { x: number; y: number; width: number; height: number };
type Still = {
  /** The window's size, the clips' unless it says */
  width?: number;
  height?: number;
  /** A JPEG, for a long page that would be a big PNG */
  jpeg?: boolean;
  /** Opens the page and gets it ready; returns the part to keep, or nothing for the window */
  shoot: (page: Page) => Promise<Area | "page" | void>;
};

const stills: Record<string, Still> = {
  // Home, all of it, a little narrower than the clips so it reads at the README's width
  home: {
    width: 1008,
    jpeg: true,
    async shoot(page) {
      await show(page, "/");
      return "page";
    },
  },
  // The next game night: repeating, a game locked in with its rules, two more proposed
  event: {
    height: 1000,
    async shoot(page) {
      await show(page, `/events/${await nextRepeating()}`);
    },
  },
  // That night's next dates, one skipped and one moved
  series: {
    async shoot(page) {
      await show(page, `/events/${await nextRepeating()}`);
      const repeat = page.locator("details", { hasText: "Next in this series" }).first();
      await repeat.evaluate((el) => ((el as HTMLDetailsElement).open = true));
      // The header's buttons would be cut in half at the edge
      await page.getByRole("link", { name: "Add to calendar" }).evaluate((a) => (a.parentElement!.style.visibility = "hidden"));
      await page.waitForTimeout(400);
      const back = await page.getByRole("link", { name: "All events" }).first().boundingBox();
      const panel = await repeat.locator("div").first().boundingBox();
      if (!back || !panel) throw new Error("The series dates aren't on screen");
      const top = back.y + back.height + 8;
      return { x: back.x - 10, y: top, width: panel.x + panel.width + 24 - (back.x - 10), height: panel.y + panel.height + 40 - top };
    },
  },
  // Events: on now, picking a date, coming up and the calendar
  events: {
    height: 1000,
    async shoot(page) {
      await show(page, "/events");
    },
  },
  // The game day with tables
  tables: {
    height: 1000,
    async shoot(page) {
      await show(page, `/events/${await eventCalled("Game day")}`);
    },
  },
  // The next casual night, with what people are bringing
  "casual-event": {
    height: 1000,
    async shoot(page) {
      await show(page, `/events/${await casualWithBringList()}`);
    },
  },
  // Stats' Who comes and Who wins
  stats: {
    async shoot(page) {
      await show(page, "/stats");
      return sections(page, "Who comes", "Who wins");
    },
  },
};

/** Opens a page and waits for its fonts and pictures */
async function show(page: Page, path: string) {
  await page.goto(`${BASE}${path}`, { waitUntil: "load" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Lazy pictures below the window load too, for a shot of the whole page
    const waiting = [...document.images].filter((i) => !i.complete || i.loading === "lazy");
    for (const i of waiting) i.loading = "eager";
    const loaded = waiting.map((i) => i.complete || new Promise((done) => (i.addEventListener("load", done, { once: true }), i.addEventListener("error", done, { once: true }))));
    await Promise.race([Promise.all(loaded), new Promise((done) => setTimeout(done, 8000))]);
    scrollTo({ top: 0 });
  });
  await page.waitForTimeout(800);
}

/** The page's sections from one heading to another, with a margin round them, in the page's coordinates */
async function sections(page: Page, from: string, to: string): Promise<Area> {
  const box = (title: string) =>
    page.getByRole("heading", { name: title, exact: true }).first().evaluate((h) => {
      const r = (h.closest("section") ?? h).getBoundingClientRect();
      return { x: r.x, y: r.y + scrollY, right: r.right, bottom: r.bottom + scrollY };
    });
  const [a, b] = [await box(from), await box(to)];
  const m = 24;
  return { x: a.x - m, y: a.y - m, width: Math.max(a.right, b.right) - a.x + 2 * m, height: b.bottom - a.y + 2 * m };
}

async function shoot(name: string, scheme: Scheme) {
  const still = stills[name];
  await seedGroup();
  await seedDemoExtras();
  const { browser, page } = await open(scheme, { width: still.width ?? W, height: still.height ?? H });
  const area = await still.shoot(page);
  if (area === "page") {
    // The window as tall as the page, so the sidebar runs all the way down it
    await page.setViewportSize({ width: still.width ?? W, height: await page.evaluate(() => document.documentElement.scrollHeight) });
    await page.waitForTimeout(800);
  }
  const path = join(SHOTS, `${name}${scheme === "dark" ? "-dark" : ""}.${still.jpeg ? "jpg" : "png"}`);
  await page.screenshot({
    path,
    ...(still.jpeg ? { type: "jpeg" as const, quality: 88 } : {}),
    ...(area && area !== "page" ? { clip: area, fullPage: true } : {}),
  });
  await browser.close();
  console.log(`${path}  ${Math.round(statSync(path).size / 1024)} KB`);
}

async function main() {
  const all = [...Object.keys(clips), ...Object.keys(stills)];
  const names = process.argv.slice(2);
  for (const name of names) if (!all.includes(name)) throw new Error(`Nothing called ${name}: ${all.join(", ")}`);
  const picked = names.length ? names : all;
  if (picked.some((name) => clips[name])) needEncoders();
  for (const name of picked) {
    for (const scheme of ["light", "dark"] as const) await (clips[name] ? record(name, scheme) : shoot(name, scheme));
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
