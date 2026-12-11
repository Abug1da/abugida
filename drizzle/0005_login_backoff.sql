CREATE TABLE "login_backoff" (
	"email_hash" text PRIMARY KEY NOT NULL,
	"failures" integer NOT NULL,
	"locked_until" timestamp,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "login_backoff_updated_at_idx" ON "login_backoff" USING btree ("updated_at");