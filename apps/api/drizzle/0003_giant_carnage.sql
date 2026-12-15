CREATE TABLE IF NOT EXISTS "background_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_type" text NOT NULL,
	"job_key" text NOT NULL,
	"repository_id" integer NOT NULL,
	"commit_sha" text,
	"status" text NOT NULL,
	"metadata" jsonb,
	"error" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "background_jobs_job_key_idx" ON "background_jobs" ("job_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "background_jobs_repo_type_updated_idx" ON "background_jobs" ("repository_id","job_type","updated_at");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "background_jobs" ADD CONSTRAINT "background_jobs_repository_id_repositories_id_fk" FOREIGN KEY ("repository_id") REFERENCES "repositories"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
