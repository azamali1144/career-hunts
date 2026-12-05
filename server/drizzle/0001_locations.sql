ALTER TABLE "companies" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "area" text;--> statement-breakpoint
CREATE INDEX "companies_location_idx" ON "companies" USING btree ("country","city","area");--> statement-breakpoint
-- Every company before this migration came from the Gulberg, Islamabad list.
UPDATE "companies" SET "country" = 'Pakistan', "city" = 'Islamabad', "area" = 'Gulberg' WHERE "country" IS NULL;
