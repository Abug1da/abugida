CREATE TABLE "deleted_user" (
	"user_id" text PRIMARY KEY NOT NULL,
	"deleted_at" timestamp DEFAULT now() NOT NULL
);
