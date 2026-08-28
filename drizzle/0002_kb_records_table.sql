CREATE TABLE "kb_records" (
	"id" text PRIMARY KEY NOT NULL,
	"qualified_id" text NOT NULL,
	"kind" text NOT NULL,
	"platform" text,
	"platform_version" text,
	"family" text,
	"title" text,
	"summary" text,
	"text" text NOT NULL,
	"source_urls" jsonb NOT NULL,
	"as_of" text,
	"confidence" text,
	"file_path" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kb_records_qualified_id_unique" UNIQUE("qualified_id"),
	CONSTRAINT "kb_records_kind_check" CHECK ("kb_records"."kind" in ('op', 'work'))
);
--> statement-breakpoint
CREATE INDEX "kb_records_kind_idx" ON "kb_records" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "kb_records_platform_version_idx" ON "kb_records" USING btree ("platform","platform_version");