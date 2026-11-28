DROP INDEX IF EXISTS "users_google_id_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_google_id_unique" ON "users" ("google_id");
