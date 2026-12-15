ALTER TABLE "analyses" ADD COLUMN "ref_label" text;--> statement-breakpoint
ALTER TABLE "repositories" ADD COLUMN "is_private" boolean DEFAULT false NOT NULL;