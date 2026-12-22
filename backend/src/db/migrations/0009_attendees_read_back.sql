CREATE TABLE "platform_attendees" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"listing_id" text NOT NULL,
	"event_id" text NOT NULL,
	"platform" text NOT NULL,
	"ref" text NOT NULL,
	"contact_id" text NOT NULL,
	"registration_id" text,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"ticket_name" text,
	"status" text NOT NULL,
	"amount_paid_minor" integer,
	"currency" text,
	"ordered_at" timestamp (3) with time zone,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"first_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "attendees_read_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_attendees" ADD CONSTRAINT "platform_attendees_registration_id_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."registrations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_attendees_listing_ref_idx" ON "platform_attendees" USING btree ("listing_id","ref");--> statement-breakpoint
CREATE INDEX "platform_attendees_event_idx" ON "platform_attendees" USING btree ("event_id","platform","status");--> statement-breakpoint
CREATE INDEX "platform_attendees_registration_idx" ON "platform_attendees" USING btree ("registration_id");--> statement-breakpoint
CREATE INDEX "platform_attendees_contact_idx" ON "platform_attendees" USING btree ("contact_id");