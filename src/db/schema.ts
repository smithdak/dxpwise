import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { JsonValue } from "../app/types.js";

const time = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const appUsers = pgTable(
  "app_users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id").notNull(),
    displayName: text("display_name"),
    primaryEmail: text("primary_email"),
    imageUrl: text("image_url"),
    status: text("status").notNull().default("active"),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
    deletedAt: time("deleted_at"),
  },
  (table) => [
    uniqueIndex("app_users_clerk_user_id_unique").on(table.clerkUserId),
    check("app_users_status_check", sql`${table.status} in ('active', 'deleted')`),
  ],
);

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    kind: text("kind").notNull(),
    clerkOrgId: text("clerk_org_id"),
    personalOwnerUserId: uuid("personal_owner_user_id").references(() => appUsers.id, {
      onDelete: "cascade",
    }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    status: text("status").notNull().default("active"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "restrict" }),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
    deletedAt: time("deleted_at"),
  },
  (table) => [
    uniqueIndex("workspaces_clerk_org_id_unique").on(table.clerkOrgId),
    uniqueIndex("workspaces_personal_owner_unique").on(table.personalOwnerUserId),
    uniqueIndex("workspaces_slug_unique").on(table.slug),
    check("workspaces_kind_check", sql`${table.kind} in ('personal', 'organization')`),
    check(
      "workspaces_owner_check",
      sql`(
        (${table.kind} = 'personal' and ${table.personalOwnerUserId} is not null and ${table.clerkOrgId} is null)
        or
        (${table.kind} = 'organization' and ${table.personalOwnerUserId} is null and ${table.clerkOrgId} is not null)
      )`,
    ),
    check(
      "workspaces_status_check",
      sql`${table.status} in ('active', 'suspended', 'pending_delete')`,
    ),
  ],
);

export const workspaceMemberships = pgTable(
  "workspace_memberships",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "cascade" }),
    clerkMembershipId: text("clerk_membership_id"),
    role: text("role").notNull().default("org:member"),
    status: text("status").notNull().default("active"),
    joinedAt: time("joined_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    uniqueIndex("workspace_memberships_clerk_id_unique").on(table.clerkMembershipId),
    index("workspace_memberships_user_idx").on(table.userId),
    check(
      "workspace_memberships_status_check",
      sql`${table.status} in ('active', 'inactive')`,
    ),
  ],
);

export const providerConnections = pgTable(
  "provider_connections",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    scope: text("scope").notNull(),
    ownerUserId: uuid("owner_user_id").references(() => appUsers.id, {
      onDelete: "cascade",
    }),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, {
      onDelete: "cascade",
    }),
    provider: text("provider").notNull(),
    authMethod: text("auth_method").notNull(),
    label: text("label").notNull(),
    model: text("default_model").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    providerAccountId: text("provider_account_id"),
    secretCiphertext: text("secret_ciphertext").notNull(),
    secretIv: text("secret_iv").notNull(),
    secretAuthTag: text("secret_auth_tag").notNull(),
    secretFingerprint: text("secret_fingerprint").notNull(),
    secretKeyVersion: integer("secret_key_version").notNull(),
    secretLastFour: text("secret_last_four").notNull(),
    status: text("status").notNull().default("active"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "restrict" }),
    lastValidatedAt: time("last_validated_at"),
    lastUsedAt: time("last_used_at"),
    revokedAt: time("revoked_at"),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("provider_connections_user_idx").on(table.ownerUserId),
    index("provider_connections_workspace_idx").on(table.workspaceId),
    uniqueIndex("provider_connections_user_fingerprint_unique")
      .on(table.ownerUserId, table.provider, table.secretFingerprint)
      .where(sql`${table.scope} = 'user' and ${table.revokedAt} is null`),
    uniqueIndex("provider_connections_workspace_fingerprint_unique")
      .on(table.workspaceId, table.provider, table.secretFingerprint)
      .where(sql`${table.scope} = 'workspace' and ${table.revokedAt} is null`),
    uniqueIndex("provider_connections_user_default_unique")
      .on(table.ownerUserId)
      .where(
        sql`${table.scope} = 'user' and ${table.isDefault} = true and ${table.revokedAt} is null`,
      ),
    uniqueIndex("provider_connections_workspace_default_unique")
      .on(table.workspaceId)
      .where(
        sql`${table.scope} = 'workspace' and ${table.isDefault} = true and ${table.revokedAt} is null`,
      ),
    check(
      "provider_connections_owner_check",
      sql`(
        (${table.scope} = 'user' and ${table.ownerUserId} is not null and ${table.workspaceId} is null)
        or
        (${table.scope} = 'workspace' and ${table.ownerUserId} is null and ${table.workspaceId} is not null)
      )`,
    ),
    check(
      "provider_connections_provider_check",
      sql`${table.provider} in ('openrouter', 'openai', 'anthropic')`,
    ),
    check(
      "provider_connections_auth_method_check",
      sql`${table.authMethod} in ('openrouter_oauth', 'api_key')`,
    ),
    check(
      "provider_connections_default_model_check",
      sql`char_length(btrim(${table.model})) > 0`,
    ),
    check(
      "provider_connections_status_check",
      sql`${table.status} in ('active', 'invalid', 'revoked')`,
    ),
  ],
);

export const chats = pgTable(
  "chats",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "restrict" }),
    title: text("title"),
    visibility: text("visibility").notNull().default("private"),
    status: text("status").notNull().default("active"),
    lastMessageAt: time("last_message_at"),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
    deletedAt: time("deleted_at"),
  },
  (table) => [
    uniqueIndex("chats_workspace_id_id_unique").on(table.workspaceId, table.id),
    index("chats_workspace_recent_idx").on(table.workspaceId, table.lastMessageAt),
    check("chats_visibility_check", sql`${table.visibility} in ('private', 'workspace')`),
    check("chats_status_check", sql`${table.status} in ('active', 'archived')`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    chatId: uuid("chat_id").notNull(),
    authorUserId: uuid("author_user_id").references(() => appUsers.id, {
      onDelete: "set null",
    }),
    role: text("role").notNull(),
    ordinal: integer("ordinal").notNull(),
    parts: jsonb("parts").$type<JsonValue>().notNull(),
    textContent: text("text_content"),
    metadata: jsonb("metadata").$type<JsonValue>(),
    clientMessageId: text("client_message_id"),
    status: text("status").notNull().default("complete"),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
      name: "messages_workspace_chat_fk",
    }).onDelete("cascade"),
    uniqueIndex("messages_workspace_id_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("messages_chat_ordinal_unique").on(table.chatId, table.ordinal),
    uniqueIndex("messages_client_message_unique")
      .on(table.workspaceId, table.authorUserId, table.clientMessageId)
      .where(sql`${table.clientMessageId} is not null`),
    index("messages_chat_created_idx").on(table.chatId, table.createdAt),
    check("messages_role_check", sql`${table.role} in ('user', 'assistant')`),
    check("messages_status_check", sql`${table.status} in ('pending', 'complete', 'failed')`),
  ],
);

export const generations = pgTable(
  "generations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    chatId: uuid("chat_id").notNull(),
    requestMessageId: uuid("request_message_id").notNull(),
    responseMessageId: uuid("response_message_id"),
    requestedByUserId: uuid("requested_by_user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "restrict" }),
    providerConnectionId: uuid("provider_connection_id").references(
      () => providerConnections.id,
      { onDelete: "set null" },
    ),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    status: text("status").notNull().default("pending"),
    kbRef: text("kb_ref").notNull(),
    promptVersion: text("prompt_version").notNull(),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    totalTokens: integer("total_tokens"),
    costUsdMicros: bigint("cost_usd_micros", { mode: "number" }),
    rounds: integer("rounds"),
    toolCalls: integer("tool_calls"),
    finishReason: text("finish_reason"),
    errorCode: text("error_code"),
    startedAt: time("started_at"),
    completedAt: time("completed_at"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.chatId],
      foreignColumns: [chats.workspaceId, chats.id],
      name: "generations_workspace_chat_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.workspaceId, table.requestMessageId],
      foreignColumns: [messages.workspaceId, messages.id],
      name: "generations_request_message_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.workspaceId, table.responseMessageId],
      foreignColumns: [messages.workspaceId, messages.id],
      name: "generations_response_message_fk",
    }).onDelete("restrict"),
    index("generations_chat_created_idx").on(table.chatId, table.createdAt),
    index("generations_workspace_status_idx").on(table.workspaceId, table.status),
    check(
      "generations_status_check",
      sql`${table.status} in ('pending', 'running', 'complete', 'failed', 'cancelled')`,
    ),
    check(
      "generations_provider_check",
      sql`${table.provider} in ('openrouter', 'openai', 'anthropic')`,
    ),
  ],
);

export const generationCitations = pgTable(
  "generation_citations",
  {
    generationId: uuid("generation_id")
      .notNull()
      .references(() => generations.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    kbRef: text("kb_ref").notNull(),
    recordId: text("record_id").notNull(),
    recordContentHash: text("record_content_hash").notNull(),
    platform: text("platform"),
    platformVersion: text("platform_version"),
    confidence: text("confidence"),
    asOf: date("as_of", { mode: "string" }),
    sourceUrls: jsonb("source_urls").$type<string[]>().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.generationId, table.ordinal] }),
    index("generation_citations_record_idx").on(table.kbRef, table.recordId),
  ],
);

export const assessmentTemplates = pgTable(
  "assessment_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull(),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    definition: jsonb("definition").$type<JsonValue>().notNull(),
    scoringVersion: text("scoring_version").notNull(),
    status: text("status").notNull().default("draft"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("assessment_templates_key_version_unique").on(table.key, table.version),
    check(
      "assessment_templates_status_check",
      sql`${table.status} in ('draft', 'published', 'retired')`,
    ),
  ],
);

export const assessments = pgTable(
  "assessments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    templateId: uuid("template_id").references(() => assessmentTemplates.id, {
      onDelete: "restrict",
    }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => appUsers.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    visibility: text("visibility").notNull().default("private"),
    status: text("status").notNull().default("draft"),
    sourcePlatform: text("source_platform"),
    sourceVersion: text("source_version"),
    targetPlatform: text("target_platform"),
    targetVersion: text("target_version"),
    currentRunId: uuid("current_run_id"),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
    deletedAt: time("deleted_at"),
  },
  (table) => [
    uniqueIndex("assessments_workspace_id_id_unique").on(table.workspaceId, table.id),
    index("assessments_workspace_updated_idx").on(table.workspaceId, table.updatedAt),
    check(
      "assessments_visibility_check",
      sql`${table.visibility} in ('private', 'workspace')`,
    ),
    check(
      "assessments_status_check",
      sql`${table.status} in ('draft', 'ready', 'running', 'complete', 'archived')`,
    ),
  ],
);

export const assessmentResponses = pgTable(
  "assessment_responses",
  {
    assessmentId: uuid("assessment_id")
      .notNull()
      .references(() => assessments.id, { onDelete: "cascade" }),
    questionKey: text("question_key").notNull(),
    value: jsonb("value").$type<JsonValue>().notNull(),
    answeredByUserId: uuid("answered_by_user_id").references(() => appUsers.id, {
      onDelete: "set null",
    }),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.assessmentId, table.questionKey] }),
  ],
);

export const assessmentRuns = pgTable(
  "assessment_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").notNull(),
    assessmentId: uuid("assessment_id").notNull(),
    templateVersion: integer("template_version").notNull(),
    scoringVersion: text("scoring_version").notNull(),
    kbRef: text("kb_ref").notNull(),
    inputSnapshot: jsonb("input_snapshot").$type<JsonValue>().notNull(),
    resultSummary: jsonb("result_summary").$type<JsonValue>(),
    generationId: uuid("generation_id").references(() => generations.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("pending"),
    startedAt: time("started_at"),
    completedAt: time("completed_at"),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.assessmentId],
      foreignColumns: [assessments.workspaceId, assessments.id],
      name: "assessment_runs_workspace_assessment_fk",
    }).onDelete("cascade"),
    index("assessment_runs_assessment_created_idx").on(table.assessmentId, table.createdAt),
    check(
      "assessment_runs_status_check",
      sql`${table.status} in ('pending', 'running', 'complete', 'failed')`,
    ),
  ],
);

export const billingCustomers = pgTable(
  "billing_customers",
  {
    workspaceId: uuid("workspace_id")
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("billing_customers_stripe_customer_unique").on(table.stripeCustomerId),
  ],
);

export const billingSubscriptions = pgTable(
  "billing_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    stripeSubscriptionId: text("stripe_subscription_id").notNull(),
    stripeProductId: text("stripe_product_id").notNull(),
    stripePriceId: text("stripe_price_id").notNull(),
    status: text("status").notNull(),
    quantity: integer("quantity").notNull().default(1),
    currentPeriodStart: time("current_period_start"),
    currentPeriodEnd: time("current_period_end"),
    trialEnd: time("trial_end"),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    syncedAt: time("synced_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("billing_subscriptions_stripe_subscription_unique").on(
      table.stripeSubscriptionId,
    ),
    index("billing_subscriptions_workspace_idx").on(table.workspaceId),
  ],
);

export const entitlements = pgTable(
  "entitlements",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<JsonValue>().notNull(),
    source: text("source").notNull(),
    expiresAt: time("expires_at"),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.key] }),
    check("entitlements_source_check", sql`${table.source} in ('subscription', 'manual')`),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    provider: text("provider").notNull(),
    externalEventId: text("external_event_id").notNull(),
    eventType: text("event_type").notNull(),
    status: text("status").notNull().default("received"),
    payloadHash: text("payload_hash"),
    receivedAt: time("received_at").notNull().defaultNow(),
    processedAt: time("processed_at"),
    errorCode: text("error_code"),
  },
  (table) => [
    primaryKey({ columns: [table.provider, table.externalEventId] }),
    index("webhook_events_status_received_idx").on(table.status, table.receivedAt),
    check("webhook_events_provider_check", sql`${table.provider} in ('clerk', 'stripe')`),
    check(
      "webhook_events_status_check",
      sql`${table.status} in ('received', 'processed', 'failed')`,
    ),
  ],
);

export const kbRecords = pgTable(
  "kb_records",
  {
    // Primary key: the qualified ID, same value as qualified_id.
    id: text("id").primaryKey(),
    qualifiedId: text("qualified_id").notNull().unique(),
    // IndexedRecord.id: op_id for ops, category/slug for work. Not unique across version tracks.
    // Nullable only so the column can be added to a populated table; the loader rejects null.
    bareId: text("bare_id"),
    kind: text("kind").notNull(),
    platform: text("platform"),
    platformVersion: text("platform_version"),
    family: text("family"),
    title: text("title"),
    summary: text("summary"),
    text: text("text").notNull(),
    sourceUrls: jsonb("source_urls").$type<string[]>().notNull(),
    asOf: text("as_of"),
    confidence: text("confidence"),
    filePath: text("file_path").notNull(),
    // The complete source record. Nullable for the same reason as bare_id.
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (table) => [
    index("kb_records_kind_idx").on(table.kind),
    index("kb_records_platform_version_idx").on(table.platform, table.platformVersion),
    check("kb_records_kind_check", sql`${table.kind} in ('op', 'work')`),
  ],
);
