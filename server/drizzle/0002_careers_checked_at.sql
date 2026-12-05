ALTER TABLE "companies" ADD COLUMN "careers_checked_at" timestamp with time zone;--> statement-breakpoint
-- The first company list was checked for careers pages by hand, so start its re-check clock now.
UPDATE "companies" SET "careers_checked_at" = now() WHERE "careers_url" IS NULL;
