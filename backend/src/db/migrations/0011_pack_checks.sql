CREATE TABLE "pack_checks" (
	"id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"site" text NOT NULL,
	"pack_version" text NOT NULL,
	"page" text NOT NULL,
	"page_name" text NOT NULL,
	"outcome" text NOT NULL,
	"summary" text NOT NULL,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"url" text,
	"browser" text NOT NULL,
	"checked_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "pack_checks_site_page_idx" ON "pack_checks" USING btree ("site","page","checked_at");