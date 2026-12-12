import { type Client, type Config, createClient } from "@libsql/client";
import { retryReads } from "./db-retry";

/**
 * The app's database client. A remote database gets no query queue. libsql runs at most
 * `concurrency` queries at once (20 by default) and starts a queued one when another finishes,
 * from that query's callback, so it runs as part of whichever request that query belonged to.
 * Next ties a fetch to the request it's made in and cancels the request's leftovers once its
 * page is rendered. When the nav's pages were all rendered at once, a query for one page would
 * be cancelled when another page finished, and the first page showed "That didn't load". With no
 * queue, every query sends its own fetch from the request that asked for it. Turso takes the
 * concurrent requests. A local file keeps libsql's own limit, which sizes its pool of connections.
 */
export function openDatabase(config: Config): Client {
  const local = config.url.startsWith("file:") || config.url === ":memory:";
  return retryReads(createClient(local ? config : { ...config, concurrency: Number.MAX_SAFE_INTEGER }));
}
