ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_required" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_url" varchar(500);
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_provider" varchar(160);
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_fee_weekday" integer;
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_fee_weekend" integer;
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_quota_info" varchar(240);
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_requirements" text[] DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_notes" text;
--> statement-breakpoint
ALTER TABLE "destinations" ADD COLUMN IF NOT EXISTS "simaksi_verified_at" timestamp with time zone;
