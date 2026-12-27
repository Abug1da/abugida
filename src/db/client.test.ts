import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect } from "node:util";
import { createDb } from "./client.ts";
import { user } from "./schema.ts";

test("createDb: a failed query's error names the query and the reason, but none of the values", async () => {
  const db = createDb("postgres://localhost/unused");
  const email = "learner@example.com";
  // What the driver throws when the address is taken.
  const taken = Object.assign(new Error('duplicate key value violates unique constraint "user_email_unique"'), {
    code: "23505",
    detail: `Key (email)=(${email}) already exists.`,
    parameters: [email],
    args: [email],
  });
  Object.assign((db as unknown as { $client: object }).$client, { unsafe: () => Promise.reject(taken) });

  const error: unknown = await db.insert(user).values({ id: "u1", name: "", email }).then(
    () => assert.fail("the insert should fail"),
    (reason: unknown) => reason,
  );

  const printed = inspect(error, { showHidden: true, depth: null });
  assert.match(printed, /Failed query: insert into "user"/);
  assert.match(printed, /user_email_unique/);
  assert.match(printed, /23505/);
  assert.ok(!printed.includes(email), printed);
});
