CREATE TABLE "app_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clerk_user_id" text NOT NULL,
	"display_name" text,
	"primary_email" text,
	"image_url" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "app_users_status_check" CHECK ("app_users"."status" in ('active', 'deleted'))
);
--> statement-breakpoint
CREATE TABLE "assessment_responses" (
	"assessment_id" uuid NOT NULL,
	"question_key" text NOT NULL,
	"value" jsonb NOT NULL,
	"answered_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_responses_assessment_id_question_key_pk" PRIMARY KEY("assessment_id","question_key")
);
--> statement-breakpoint
CREATE TABLE "assessment_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"template_version" integer NOT NULL,
	"scoring_version" text NOT NULL,
	"kb_ref" text NOT NULL,
	"input_snapshot" jsonb NOT NULL,
	"result_summary" jsonb,
	"generation_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_runs_status_check" CHECK ("assessment_runs"."status" in ('pending', 'running', 'complete', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "assessment_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"definition" jsonb NOT NULL,
	"scoring_version" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assessment_templates_status_check" CHECK ("assessment_templates"."status" in ('draft', 'published', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"template_id" uuid,
	"created_by_user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"source_platform" text,
	"source_version" text,
	"target_platform" text,
	"target_version" text,
	"current_run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "assessments_visibility_check" CHECK ("assessments"."visibility" in ('private', 'workspace')),
	CONSTRAINT "assessments_status_check" CHECK ("assessments"."status" in ('draft', 'ready', 'running', 'complete', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "billing_customers" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "billing_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"stripe_subscription_id" text NOT NULL,
	"stripe_product_id" text NOT NULL,
	"stripe_price_id" text NOT NULL,
	"status" text NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"current_period_start" timestamp with time zone,
	"current_period_end" timestamp with time zone,
	"trial_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"title" text,
	"visibility" text DEFAULT 'private' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_message_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "chats_visibility_check" CHECK ("chats"."visibility" in ('private', 'workspace')),
	CONSTRAINT "chats_status_check" CHECK ("chats"."status" in ('active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "entitlements" (
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"source" text NOT NULL,
	"expires_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlements_workspace_id_key_pk" PRIMARY KEY("workspace_id","key"),
	CONSTRAINT "entitlements_source_check" CHECK ("entitlements"."source" in ('subscription', 'manual'))
);
--> statement-breakpoint
CREATE TABLE "generation_citations" (
	"generation_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"kb_ref" text NOT NULL,
	"record_id" text NOT NULL,
	"record_content_hash" text NOT NULL,
	"platform" text,
	"platform_version" text,
	"confidence" text,
	"as_of" date,
	"source_urls" jsonb NOT NULL,
	CONSTRAINT "generation_citations_generation_id_ordinal_pk" PRIMARY KEY("generation_id","ordinal")
);
--> statement-breakpoint
CREATE TABLE "generations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"request_message_id" uuid NOT NULL,
	"response_message_id" uuid,
	"requested_by_user_id" uuid NOT NULL,
	"provider_connection_id" uuid,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"kb_ref" text NOT NULL,
	"prompt_version" text NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"total_tokens" integer,
	"cost_usd_micros" bigint,
	"rounds" integer,
	"tool_calls" integer,
	"finish_reason" text,
	"error_code" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "generations_status_check" CHECK ("generations"."status" in ('pending', 'running', 'complete', 'failed', 'cancelled')),
	CONSTRAINT "generations_provider_check" CHECK ("generations"."provider" in ('openrouter', 'openai', 'anthropic'))
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"chat_id" uuid NOT NULL,
	"author_user_id" uuid,
	"role" text NOT NULL,
	"ordinal" integer NOT NULL,
	"parts" jsonb NOT NULL,
	"text_content" text,
	"metadata" jsonb,
	"client_message_id" text,
	"status" text DEFAULT 'complete' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_role_check" CHECK ("messages"."role" in ('user', 'assistant')),
	CONSTRAINT "messages_status_check" CHECK ("messages"."status" in ('pending', 'complete', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "provider_connections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope" text NOT NULL,
	"owner_user_id" uuid,
	"workspace_id" uuid,
	"provider" text NOT NULL,
	"auth_method" text NOT NULL,
	"label" text NOT NULL,
	"provider_account_id" text,
	"secret_ciphertext" text NOT NULL,
	"secret_iv" text NOT NULL,
	"secret_auth_tag" text NOT NULL,
	"secret_fingerprint" text NOT NULL,
	"secret_key_version" integer NOT NULL,
	"secret_last_four" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"last_validated_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "provider_connections_owner_check" CHECK ((
        ("provider_connections"."scope" = 'user' and "provider_connections"."owner_user_id" is not null and "provider_connections"."workspace_id" is null)
        or
        ("provider_connections"."scope" = 'workspace' and "provider_connections"."owner_user_id" is null and "provider_connections"."workspace_id" is not null)
      )),
	CONSTRAINT "provider_connections_provider_check" CHECK ("provider_connections"."provider" in ('openrouter', 'openai', 'anthropic')),
	CONSTRAINT "provider_connections_auth_method_check" CHECK ("provider_connections"."auth_method" in ('openrouter_oauth', 'api_key')),
	CONSTRAINT "provider_connections_status_check" CHECK ("provider_connections"."status" in ('active', 'invalid', 'revoked'))
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"provider" text NOT NULL,
	"external_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"payload_hash" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"error_code" text,
	CONSTRAINT "webhook_events_provider_external_event_id_pk" PRIMARY KEY("provider","external_event_id"),
	CONSTRAINT "webhook_events_provider_check" CHECK ("webhook_events"."provider" in ('clerk', 'stripe')),
	CONSTRAINT "webhook_events_status_check" CHECK ("webhook_events"."status" in ('received', 'processed', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "workspace_memberships" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"clerk_membership_id" text,
	"role" text DEFAULT 'org:member' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_memberships_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "workspace_memberships_status_check" CHECK ("workspace_memberships"."status" in ('active', 'inactive'))
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"clerk_org_id" text,
	"personal_owner_user_id" uuid,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "workspaces_kind_check" CHECK ("workspaces"."kind" in ('personal', 'organization')),
	CONSTRAINT "workspaces_owner_check" CHECK ((
        ("workspaces"."kind" = 'personal' and "workspaces"."personal_owner_user_id" is not null and "workspaces"."clerk_org_id" is null)
        or
        ("workspaces"."kind" = 'organization' and "workspaces"."personal_owner_user_id" is null and "workspaces"."clerk_org_id" is not null)
      )),
	CONSTRAINT "workspaces_status_check" CHECK ("workspaces"."status" in ('active', 'suspended', 'pending_delete'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_workspace_id_id_unique" ON "assessments" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "chats_workspace_id_id_unique" ON "chats" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_workspace_id_id_unique" ON "messages" USING btree ("workspace_id","id");--> statement-breakpoint
ALTER TABLE "assessment_responses" ADD CONSTRAINT "assessment_responses_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "public"."assessments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_responses" ADD CONSTRAINT "assessment_responses_answered_by_user_id_app_users_id_fk" FOREIGN KEY ("answered_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_runs" ADD CONSTRAINT "assessment_runs_generation_id_generations_id_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."generations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_runs" ADD CONSTRAINT "assessment_runs_workspace_assessment_fk" FOREIGN KEY ("workspace_id","assessment_id") REFERENCES "public"."assessments"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_template_id_assessment_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."assessment_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_customers" ADD CONSTRAINT "billing_customers_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "billing_subscriptions" ADD CONSTRAINT "billing_subscriptions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chats" ADD CONSTRAINT "chats_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generation_citations" ADD CONSTRAINT "generation_citations_generation_id_generations_id_fk" FOREIGN KEY ("generation_id") REFERENCES "public"."generations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_requested_by_user_id_app_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_provider_connection_id_provider_connections_id_fk" FOREIGN KEY ("provider_connection_id") REFERENCES "public"."provider_connections"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_workspace_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_request_message_fk" FOREIGN KEY ("workspace_id","request_message_id") REFERENCES "public"."messages"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "generations" ADD CONSTRAINT "generations_response_message_fk" FOREIGN KEY ("workspace_id","response_message_id") REFERENCES "public"."messages"("workspace_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_author_user_id_app_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_workspace_chat_fk" FOREIGN KEY ("workspace_id","chat_id") REFERENCES "public"."chats"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_connections" ADD CONSTRAINT "provider_connections_owner_user_id_app_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_connections" ADD CONSTRAINT "provider_connections_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_connections" ADD CONSTRAINT "provider_connections_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_personal_owner_user_id_app_users_id_fk" FOREIGN KEY ("personal_owner_user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_users_clerk_user_id_unique" ON "app_users" USING btree ("clerk_user_id");--> statement-breakpoint
CREATE INDEX "assessment_runs_assessment_created_idx" ON "assessment_runs" USING btree ("assessment_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_templates_key_version_unique" ON "assessment_templates" USING btree ("key","version");--> statement-breakpoint
CREATE INDEX "assessments_workspace_updated_idx" ON "assessments" USING btree ("workspace_id","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_customers_stripe_customer_unique" ON "billing_customers" USING btree ("stripe_customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "billing_subscriptions_stripe_subscription_unique" ON "billing_subscriptions" USING btree ("stripe_subscription_id");--> statement-breakpoint
CREATE INDEX "billing_subscriptions_workspace_idx" ON "billing_subscriptions" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "chats_workspace_recent_idx" ON "chats" USING btree ("workspace_id","last_message_at");--> statement-breakpoint
CREATE INDEX "generation_citations_record_idx" ON "generation_citations" USING btree ("kb_ref","record_id");--> statement-breakpoint
CREATE INDEX "generations_chat_created_idx" ON "generations" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE INDEX "generations_workspace_status_idx" ON "generations" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_chat_ordinal_unique" ON "messages" USING btree ("chat_id","ordinal");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_client_message_unique" ON "messages" USING btree ("workspace_id","author_user_id","client_message_id") WHERE "messages"."client_message_id" is not null;--> statement-breakpoint
CREATE INDEX "messages_chat_created_idx" ON "messages" USING btree ("chat_id","created_at");--> statement-breakpoint
CREATE INDEX "provider_connections_user_idx" ON "provider_connections" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "provider_connections_workspace_idx" ON "provider_connections" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "provider_connections_user_fingerprint_unique" ON "provider_connections" USING btree ("owner_user_id","provider","secret_fingerprint") WHERE "provider_connections"."scope" = 'user' and "provider_connections"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_connections_workspace_fingerprint_unique" ON "provider_connections" USING btree ("workspace_id","provider","secret_fingerprint") WHERE "provider_connections"."scope" = 'workspace' and "provider_connections"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "webhook_events_status_received_idx" ON "webhook_events" USING btree ("status","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_memberships_clerk_id_unique" ON "workspace_memberships" USING btree ("clerk_membership_id");--> statement-breakpoint
CREATE INDEX "workspace_memberships_user_idx" ON "workspace_memberships" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_clerk_org_id_unique" ON "workspaces" USING btree ("clerk_org_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_personal_owner_unique" ON "workspaces" USING btree ("personal_owner_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_slug_unique" ON "workspaces" USING btree ("slug");
