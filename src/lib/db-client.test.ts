import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { openDatabase } from "./db-client";

/**
 * Next ties a fetch to the request it's called in, through AsyncLocalStorage. Each query here
 * runs in its own "request" and the fake fetch notes which request it was sent from, so a query
 * sent from another query's request shows up as a mismatch.
 */
async function sentFrom(open: (fetch: typeof globalThis.fetch) => { execute: (sql: string) => Promise<unknown> }) {
  const request = new AsyncLocalStorage<number>();
  const sends: Promise<{ asked: number; sentFrom: number | undefined }>[] = [];
  const fetch = (async (input: Request) => {
    const from = request.getStore();
    sends.push(input.text().then((body) => ({ asked: Number(/select (\d+)/.exec(body)![1]), sentFrom: from })));
    await new Promise((resolve) => setTimeout(resolve, 5));
    throw new TypeError("no database here");
  }) as unknown as typeof globalThis.fetch;
  const client = open(fetch);
  // More than libsql's default limit of 20 at once, like a page and its prefetched neighbors
  await Promise.allSettled(Array.from({ length: 30 }, (_, i) => request.run(i, () => client.execute(`select ${i}`))));
  return Promise.all(sends);
}

describe("openDatabase", () => {
  it("sends every query to a remote database from the request that asked for it", async () => {
    const sends = await sentFrom((fetch) => openDatabase({ url: "http://db.test", fetch }));
    expect(sends).toHaveLength(30);
    for (const send of sends) expect(send.sentFrom).toBe(send.asked);
  });

  it("is needed: libsql's own queue sends some from other requests", async () => {
    const sends = await sentFrom((fetch) => createClient({ url: "http://db.test", fetch }));
    expect(sends.some((send) => send.sentFrom !== send.asked)).toBe(true);
  });
});
