import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";
import { resolveDbSsl } from "./ssl";

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(url: string, max = 10): Db {
  const ssl = resolveDbSsl(url);
  return drizzle(postgres(url, ssl === undefined ? { max } : { max, ssl }), { schema });
}

/** A transaction handle; read helpers accept either so they can run inside one. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
