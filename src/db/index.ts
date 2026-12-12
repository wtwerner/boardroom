import "server-only";
import { drizzle } from "drizzle-orm/libsql";
import { openDatabase } from "@/lib/db-client";
import * as schema from "./schema";

const client = openDatabase({
  url: process.env.DATABASE_URL ?? "file:local.db",
  authToken: process.env.DATABASE_AUTH_TOKEN,
});

export const db = drizzle(client, { schema, casing: "snake_case" });
export { schema };
