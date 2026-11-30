import { describe, expect, it } from "vitest";
import { type SiteFacts, ago, siteProgress, siteSteps } from "./site-setup";

const fresh: SiteFacts = { basics: false, people: 1, admins: 1, invites: true, email: false, cronSecret: true, tickAge: null, bggToken: false, discord: false };
const step = (f: SiteFacts, key: string) => siteSteps(f).find((s) => s.key === key)!;

describe("siteSteps", () => {
  it("starts a new site with nothing done", () => {
    const progress = siteProgress(siteSteps(fresh));
    expect(progress).toEqual({ done: 0, total: 4, ready: false, optionalLeft: 3 });
  });

  it("counts email without Discord, and leaves it optional with it", () => {
    expect(step(fresh, "email").optional).toBe(false);
    expect(step({ ...fresh, discord: true }, "email").optional).toBe(true);
  });

  it("is ready once the steps that count are done", () => {
    const set: SiteFacts = { ...fresh, basics: true, people: 4, email: true, tickAge: 5 };
    expect(siteProgress(siteSteps(set))).toMatchObject({ done: 4, ready: true, optionalLeft: 3 });
  });

  it("sends a Discord-only group to share the site instead of making a link", () => {
    expect(step({ ...fresh, invites: false }, "invite")).toMatchObject({ title: "Get the group signed in", href: "/settings/access" });
  });

  it("says why the tick isn't running", () => {
    expect(step({ ...fresh, cronSecret: false }, "tick").detail).toMatch(/CRON_SECRET/);
    expect(step(fresh, "tick").detail).toMatch(/Nothing has yet/);
    expect(step({ ...fresh, tickAge: 60 * 30 }, "tick")).toMatchObject({ done: false, detail: expect.stringMatching(/30 hours ago/) });
    expect(step({ ...fresh, tickAge: 4 }, "tick")).toMatchObject({ done: true, detail: "Called 4 minutes ago." });
  });

  it("doesn't count a second admin before anyone else has joined", () => {
    expect(step(fresh, "admin")).toMatchObject({ done: false, optional: true, detail: expect.stringMatching(/Once someone else/) });
  });
});

describe("ago", () => {
  it("rounds to a unit people say", () => {
    expect(ago(0.2)).toBe("1 minute ago");
    expect(ago(59)).toBe("59 minutes ago");
    expect(ago(60)).toBe("1 hour ago");
    expect(ago(47 * 60)).toBe("47 hours ago");
    expect(ago(3 * 1440)).toBe("3 days ago");
  });
});
