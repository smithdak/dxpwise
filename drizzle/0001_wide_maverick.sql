ALTER TABLE "provider_connections" ADD COLUMN "default_model" text;--> statement-breakpoint
ALTER TABLE "provider_connections" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "provider_connections"
SET "default_model" = CASE "provider"
	WHEN 'openrouter' THEN 'openrouter/auto'
	WHEN 'openai' THEN 'gpt-5-mini'
	WHEN 'anthropic' THEN 'claude-sonnet-5'
END
WHERE "default_model" IS NULL;--> statement-breakpoint
ALTER TABLE "provider_connections" ALTER COLUMN "default_model" SET NOT NULL;--> statement-breakpoint
WITH "ranked_connections" AS (
	SELECT
		"id",
		row_number() OVER (
			PARTITION BY "scope", "owner_user_id", "workspace_id"
			ORDER BY
				CASE WHEN "provider" = 'openrouter' THEN 0 ELSE 1 END,
				"updated_at" DESC,
				"created_at" DESC,
				"id"
		) AS "position"
	FROM "provider_connections"
	WHERE "status" = 'active' AND "revoked_at" IS NULL
)
UPDATE "provider_connections" AS "connection"
SET "is_default" = true
FROM "ranked_connections" AS "ranked"
WHERE "connection"."id" = "ranked"."id"
	AND "ranked"."position" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_connections_user_default_unique" ON "provider_connections" USING btree ("owner_user_id") WHERE "provider_connections"."scope" = 'user' and "provider_connections"."is_default" = true and "provider_connections"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "provider_connections_workspace_default_unique" ON "provider_connections" USING btree ("workspace_id") WHERE "provider_connections"."scope" = 'workspace' and "provider_connections"."is_default" = true and "provider_connections"."revoked_at" is null;--> statement-breakpoint
ALTER TABLE "provider_connections" ADD CONSTRAINT "provider_connections_default_model_check" CHECK (char_length(btrim("provider_connections"."default_model")) > 0);
