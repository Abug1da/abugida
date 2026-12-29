import { DrizzleQueryError } from "drizzle-orm";
import { drizzle, PostgresJsPreparedQuery, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.ts";
import { resolveDbSsl } from "./ssl.ts";

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(url: string, max = 10): Db {
  const ssl = resolveDbSsl(url);
  return drizzle(postgres(url, ssl === undefined ? { max } : { max, ssl }), { schema });
}

/** A transaction handle; read helpers accept either so they can run inside one. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// A failed query's error should say which query failed, not what was in it. Drizzle writes the values into the
// message, and Postgres can repeat one in `detail` or `where`. Better Auth and Next print errors without going
// through our logger, so this happens here, on the one method that every query runs through, also in transactions.
const execute = PostgresJsPreparedQuery.prototype.execute;
PostgresJsPreparedQuery.prototype.execute = async function (...args) {
  try {
    return await execute.apply(this, args);
  } catch (error) {
    throw error instanceof DrizzleQueryError ? withoutValues(error) : error;
  }
};

function withoutValues({ query, cause }: DrizzleQueryError): DrizzleQueryError {
  // `parameters` and `args` are the database driver's own copies.
  for (const field of ["detail", "where", "parameters", "args"]) {
    if (cause) Reflect.deleteProperty(cause, field);
  }
  return new DrizzleQueryError(query, ["[REDACTED]"], cause);
}
