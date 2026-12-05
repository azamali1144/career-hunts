CREATE TABLE `activity` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer,
	`application_id` integer,
	`type` text NOT NULL,
	`message` text NOT NULL,
	`meta` text,
	`at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `activity_job_idx` ON `activity` (`job_id`);--> statement-breakpoint
CREATE TABLE `applications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer NOT NULL,
	`status` text DEFAULT 'Pending' NOT NULL,
	`email_sent` integer DEFAULT false NOT NULL,
	`email_sent_at` text,
	`recipient_email` text,
	`base_resume` text,
	`tailored_resume_path` text,
	`tailored_resume_docx_path` text,
	`tailored_resume_json` text,
	`ats_before` integer,
	`ats_after` integer,
	`cover_letter_text` text,
	`cover_letter_path` text,
	`email_subject` text,
	`email_body` text,
	`applied_at` text,
	`follow_up_date` text,
	`notes` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `applications_job_uq` ON `applications` (`job_id`);--> statement-breakpoint
CREATE TABLE `companies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`website` text,
	`careers_url` text,
	`primary_email` text,
	`email_verified` integer DEFAULT false NOT NULL,
	`hr_email` text,
	`category` text,
	`address` text,
	`phone` text,
	`relevance` text,
	`website_status` text,
	`last_scraped_at` text,
	`scrape_status` text,
	`status_note` text,
	`http_status` integer,
	`ssl_ok` integer,
	`ats_type` text,
	`source` text DEFAULT 'sheet' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `companies_name_uq` ON `companies` (`name`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`title` text NOT NULL,
	`normalized_title` text NOT NULL,
	`tech_stack` text,
	`matched_resume` text,
	`fit_score` text,
	`fit_reasoning` text,
	`location` text,
	`work_mode` text,
	`job_url` text,
	`job_description_raw` text,
	`is_new` integer DEFAULT true NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`last_seen_at` text,
	`ingested_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `jobs_dedupe_uq` ON `jobs` (`company_id`,`normalized_title`,`job_url`);--> statement-breakpoint
CREATE INDEX `jobs_company_idx` ON `jobs` (`company_id`);--> statement-breakpoint
CREATE TABLE `resumes` (
	`kind` text PRIMARY KEY NOT NULL,
	`file_name` text NOT NULL,
	`file_path` text NOT NULL,
	`raw_text` text NOT NULL,
	`parsed_json` text NOT NULL,
	`uploaded_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `scrape_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`finished_at` text,
	`trigger` text DEFAULT 'cron' NOT NULL,
	`companies_checked` integer DEFAULT 0 NOT NULL,
	`new_jobs_found` integer DEFAULT 0 NOT NULL,
	`errors_count` integer DEFAULT 0 NOT NULL,
	`summary_json` text
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
