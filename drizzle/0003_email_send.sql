CREATE TABLE "email_send" (
	"id" serial PRIMARY KEY NOT NULL,
	"email_hash" text NOT NULL,
	"kind" text NOT NULL,
	"sent_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "email_send_hash_sent_idx" ON "email_send" USING btree ("email_hash","sent_at");