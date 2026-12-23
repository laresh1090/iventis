CREATE TABLE "own_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"reader" jsonb,
	"token_hash" text,
	"token_enc" text,
	"last_received_at" timestamp (3) with time zone,
	"last_error" text,
	"created_by" text,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "platform_attendees" ALTER COLUMN "listing_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD COLUMN "own_source_id" text;--> statement-breakpoint
ALTER TABLE "own_sources" ADD CONSTRAINT "own_sources_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_sources" ADD CONSTRAINT "own_sources_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "own_sources" ADD CONSTRAINT "own_sources_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "own_sources_event_idx" ON "own_sources" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "own_sources_token_idx" ON "own_sources" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_own_source_id_own_sources_id_fk" FOREIGN KEY ("own_source_id") REFERENCES "public"."own_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_attendees_own_source_ref_idx" ON "platform_attendees" USING btree ("own_source_id","ref");--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_one_owner" CHECK (("platform_attendees"."listing_id" is null) <> ("platform_attendees"."own_source_id" is null));