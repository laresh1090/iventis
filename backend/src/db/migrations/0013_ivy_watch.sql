CREATE TABLE "ivy_debriefs" (
	"event_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"facts_hash" text NOT NULL,
	"changes" jsonb NOT NULL,
	"written_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_nudges" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"score" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"action" jsonb NOT NULL,
	"first_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"dismissed_at" timestamp (3) with time zone,
	"dismissed_by" text,
	"resolved_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "ivy_watch" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"looked_at" timestamp (3) with time zone NOT NULL,
	"events" integer NOT NULL,
	"found" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ivy_debriefs" ADD CONSTRAINT "ivy_debriefs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_debriefs" ADD CONSTRAINT "ivy_debriefs_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_nudges" ADD CONSTRAINT "ivy_nudges_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_nudges" ADD CONSTRAINT "ivy_nudges_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_nudges" ADD CONSTRAINT "ivy_nudges_dismissed_by_user_id_fk" FOREIGN KEY ("dismissed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_watch" ADD CONSTRAINT "ivy_watch_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ivy_nudges_workspace_key_idx" ON "ivy_nudges" USING btree ("workspace_id","key");--> statement-breakpoint
CREATE INDEX "ivy_nudges_open_idx" ON "ivy_nudges" USING btree ("workspace_id","resolved_at","score");