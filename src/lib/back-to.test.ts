import { describe, expect, it } from "vitest";
import { backTo } from "./back-to";

const at = (path: string) => `https://example.test${path}`;

describe("backTo", () => {
  it("goes back to the list as it was left, filters and all", () => {
    const urls = [at("/"), at("/shelf?owners=u-sam&players=4"), at("/games/13")];
    expect(backTo(urls, 2, "/shelf")).toEqual({ href: "/shelf?owners=u-sam&players=4", previous: true });
  });

  it("finds the list further back, and says it isn't the page right before", () => {
    const urls = [at("/shelf?q=cat"), at("/games/13"), at("/rankings"), at("/games/822")];
    expect(backTo(urls, 3, "/shelf")).toEqual({ href: "/shelf?q=cat", previous: false });
  });

  it("takes the latest visit to the list", () => {
    const urls = [at("/shelf?q=cat"), at("/games/13"), at("/shelf"), at("/games/822")];
    expect(backTo(urls, 3, "/shelf")).toEqual({ href: "/shelf", previous: true });
  });

  it("keeps the part of the page it was on", () => {
    const urls = [at("/events?night=casual&past=24#past"), at("/events/n-1")];
    expect(backTo(urls, 1, "/events")).toEqual({ href: "/events?night=casual&past=24#past", previous: true });
  });

  it("only looks behind the page, not at pages gone back from", () => {
    const urls = [at("/games/13"), at("/shelf?q=cat")];
    expect(backTo(urls, 0, "/shelf")).toBeNull();
  });

  it("matches the list's own address, not pages under it", () => {
    const urls = [at("/people/taste"), at("/people/u-alex")];
    expect(backTo(urls, 1, "/people")).toBeNull();
  });

  it("skips entries without an address", () => {
    const urls = [at("/people"), null, at("/people/u-alex")];
    expect(backTo(urls, 2, "/people")).toEqual({ href: "/people", previous: false });
  });
});
