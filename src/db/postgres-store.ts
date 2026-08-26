import { createHash, randomUUID } from "node:crypto";
import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { assertPrincipal, assertWorkspaceAdmin } from "../app/auth.js";
import { StoreNotFoundError, StoreValidationError, type AppStore } from "../app/store.js";
import type {
  AppScope,
  Assessment,
  AssessmentRun,
  BeginGenerationInput,
  BeginGenerationResult,
  BillingSubscriptionInput,
  Chat,
  CompleteGenerationInput,
  CreateAssessmentInput,
  CreateAssessmentRunInput,
  CreateChatInput,
  CreateProviderConnectionInput,
  Entitlement,
  FailGenerationInput,
  Generation,
  JsonValue,
  Message,
  Principal,
  ProviderConnection,
  ProviderConnectionStatus,
  ProviderName,
  RecordWebhookEventInput,
  SaveAssessmentResponseInput,
  StoredProviderConnection,
  UpdateProviderConnectionInput,
} from "../app/types.js";
import { getDatabase, type AppDatabase } from "./client.js";
import {
  appUsers,
  assessmentResponses,
  assessmentRuns,
  assessments,
  billingCustomers,
  billingSubscriptions,
  chats,
  entitlements,
  generationCitations,
  generations,
  messages,
  providerConnections,
  webhookEvents,
  workspaceMemberships,
  workspaces,
} from "./schema.js";

type ProviderConnectionRow = typeof providerConnections.$inferSelect;
type ChatRow = typeof chats.$inferSelect;
type MessageRow = typeof messages.$inferSelect;
type GenerationRow = typeof generations.$inferSelect;
type AssessmentRow = typeof assessments.$inferSelect;
type AssessmentRunRow = typeof assessmentRuns.$inferSelect;

export class PostgresAppStore implements AppStore {
  constructor(private readonly database: AppDatabase) {}

  async syncPrincipal(rawPrincipal: Principal): Promise<AppScope> {
    const principal = assertPrincipal(rawPrincipal);
    const now = new Date();
    return this.database.transaction(async (tx) => {
      const userUpdates: Partial<typeof appUsers.$inferInsert> = {
        status: "active",
        deletedAt: null,
        updatedAt: now,
      };
      if (principal.displayName !== undefined) userUpdates.displayName = principal.displayName;
      if (principal.primaryEmail !== undefined) userUpdates.primaryEmail = principal.primaryEmail;
      if (principal.imageUrl !== undefined) userUpdates.imageUrl = principal.imageUrl;

      const [user] = await tx
        .insert(appUsers)
        .values({
          id: randomUUID(),
          clerkUserId: principal.userId,
          displayName: principal.displayName ?? null,
          primaryEmail: principal.primaryEmail ?? null,
          imageUrl: principal.imageUrl ?? null,
          status: "active",
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: appUsers.clerkUserId,
          set: userUpdates,
        })
        .returning();
      if (!user) throw new Error("failed to synchronize Clerk user");

      const workspace = principal.orgId
        ? await upsertOrganizationWorkspace(tx, principal, principal.orgId, user.id, now)
        : await upsertPersonalWorkspace(tx, principal, user.id, now);

      const role = principal.orgId ? (principal.orgRole ?? "org:member") : "personal:owner";
      await tx
        .insert(workspaceMemberships)
        .values({
          workspaceId: workspace.id,
          userId: user.id,
          role,
          status: "active",
          joinedAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [workspaceMemberships.workspaceId, workspaceMemberships.userId],
          set: { role, status: "active", updatedAt: now },
        });

      return {
        userId: user.id,
        workspaceId: workspace.id,
        clerkUserId: principal.userId,
        clerkOrgId: principal.orgId,
        workspaceKind: principal.orgId ? "organization" : "personal",
        sessionId: principal.sessionId,
        orgRole: role,
        orgPermissions: principal.orgPermissions ?? [],
      };
    });
  }

  async listProviderConnections(scope: AppScope): Promise<ProviderConnection[]> {
    const rows = await this.database
      .select()
      .from(providerConnections)
      .where(accessibleConnection(scope))
      .orderBy(desc(providerConnections.updatedAt));
    return rows.map(publicProviderConnection);
  }

  async createProviderConnection(
    scope: AppScope,
    input: CreateProviderConnectionInput,
  ): Promise<ProviderConnection> {
    const label = input.label.trim();
    if (!label) throw new StoreValidationError("provider connection label is required");
    const model = normalizedModel(input.model);
    if (input.scope === "workspace") assertWorkspaceAdmin(scope);
    const now = new Date();
    return this.database.transaction(async (tx) => {
      const owner = connectionOwner(input.scope, scope);
      const [currentDefault] = await tx
        .select({ id: providerConnections.id })
        .from(providerConnections)
        .where(and(owner, eq(providerConnections.isDefault, true)))
        .limit(1);
      const isDefault = input.isDefault ?? !currentDefault;
      if (isDefault) {
        await tx
          .update(providerConnections)
          .set({ isDefault: false, updatedAt: now })
          .where(and(owner, eq(providerConnections.isDefault, true)));
      }
      const [row] = await tx
        .insert(providerConnections)
        .values({
          id: input.id ?? randomUUID(),
          scope: input.scope,
          ownerUserId: input.scope === "user" ? scope.userId : null,
          workspaceId: input.scope === "workspace" ? scope.workspaceId : null,
          provider: input.provider,
          authMethod: input.authMethod,
          label,
          model,
          isDefault,
          providerAccountId: input.providerAccountId ?? null,
          secretCiphertext: input.encryptedSecret.ciphertext,
          secretIv: input.encryptedSecret.iv,
          secretAuthTag: input.encryptedSecret.authTag,
          secretFingerprint: input.encryptedSecret.fingerprint,
          secretKeyVersion: input.encryptedSecret.keyVersion,
          secretLastFour: input.encryptedSecret.lastFour,
          status: "active",
          createdByUserId: scope.userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new Error("failed to create provider connection");
      return publicProviderConnection(row);
    });
  }

  async getProviderConnectionForUse(
    scope: AppScope,
    connectionId: string,
  ): Promise<StoredProviderConnection | undefined> {
    const [row] = await this.database
      .select()
      .from(providerConnections)
      .where(
        and(
          eq(providerConnections.id, connectionId),
          eq(providerConnections.status, "active"),
          accessibleConnection(scope),
        ),
      )
      .limit(1);
    if (!row) return undefined;
    const lastUsedAt = new Date();
    await this.database
      .update(providerConnections)
      .set({ lastUsedAt })
      .where(eq(providerConnections.id, row.id));
    return storedProviderConnection({ ...row, lastUsedAt });
  }

  async setProviderConnectionValidation(
    scope: AppScope,
    connectionId: string,
    result: { valid: boolean; providerAccountId?: string | null },
  ): Promise<void> {
    const connection = await this.findAccessibleConnection(scope, connectionId);
    if (!connection) throw new StoreNotFoundError("provider connection");
    if (connection.scope === "workspace") assertWorkspaceAdmin(scope);
    await this.database
      .update(providerConnections)
      .set({
        status: result.valid ? "active" : "invalid",
        providerAccountId:
          result.providerAccountId === undefined
            ? connection.providerAccountId
            : result.providerAccountId,
        lastValidatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(providerConnections.id, connectionId));
  }

  async updateProviderConnection(
    scope: AppScope,
    connectionId: string,
    input: UpdateProviderConnectionInput,
  ): Promise<ProviderConnection> {
    if (input.model === undefined && input.isDefault === undefined) {
      throw new StoreValidationError("a provider connection update is required");
    }
    const model = input.model === undefined ? undefined : normalizedModel(input.model);
    return this.database.transaction(async (tx) => {
      const [connection] = await tx
        .select()
        .from(providerConnections)
        .where(and(eq(providerConnections.id, connectionId), accessibleConnection(scope)))
        .limit(1);
      if (!connection) throw new StoreNotFoundError("provider connection");
      if (connection.scope === "workspace") assertWorkspaceAdmin(scope);
      const now = new Date();
      if (input.isDefault) {
        await tx
          .update(providerConnections)
          .set({ isDefault: false, updatedAt: now })
          .where(
            and(
              connectionOwner(connection.scope as ProviderConnection["scope"], scope),
              eq(providerConnections.isDefault, true),
            ),
          );
      }
      const [updated] = await tx
        .update(providerConnections)
        .set({
          ...(model === undefined ? {} : { model }),
          ...(input.isDefault === undefined ? {} : { isDefault: input.isDefault }),
          updatedAt: now,
        })
        .where(eq(providerConnections.id, connectionId))
        .returning();
      if (!updated) throw new Error("failed to update provider connection");
      return publicProviderConnection(updated);
    });
  }

  async revokeProviderConnection(scope: AppScope, connectionId: string): Promise<void> {
    await this.database.transaction(async (tx) => {
      const [connection] = await tx
        .select()
        .from(providerConnections)
        .where(and(eq(providerConnections.id, connectionId), accessibleConnection(scope)))
        .limit(1);
      if (!connection) return;
      if (connection.scope === "workspace") assertWorkspaceAdmin(scope);
      // Hard deletion removes ciphertext immediately. Secret-free audit events can
      // be retained separately by the HTTP/application service.
      await tx.delete(providerConnections).where(eq(providerConnections.id, connectionId));
      if (!connection.isDefault) return;
      const [fallback] = await tx
        .select({ id: providerConnections.id })
        .from(providerConnections)
        .where(
          and(
            connectionOwner(connection.scope as ProviderConnection["scope"], scope),
            eq(providerConnections.status, "active"),
          ),
        )
        .orderBy(desc(providerConnections.updatedAt))
        .limit(1);
      if (fallback) {
        await tx
          .update(providerConnections)
          .set({ isDefault: true, updatedAt: new Date() })
          .where(eq(providerConnections.id, fallback.id));
      }
    });
  }

  async createChat(scope: AppScope, input: CreateChatInput = {}): Promise<Chat> {
    const now = new Date();
    const [row] = await this.database
      .insert(chats)
      .values({
        id: input.id ?? randomUUID(),
        workspaceId: scope.workspaceId,
        createdByUserId: scope.userId,
        title: normalizedOptionalText(input.title),
        visibility: input.visibility ?? "private",
        status: "active",
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error("failed to create chat");
    return chatFromRow(row);
  }

  async listChats(scope: AppScope, requestedLimit = 50): Promise<Chat[]> {
    const limit = Math.max(1, Math.min(requestedLimit, 100));
    const rows = await this.database
      .select()
      .from(chats)
      .where(
        and(eq(chats.workspaceId, scope.workspaceId), isNull(chats.deletedAt), visibleChat(scope)),
      )
      .orderBy(desc(chats.lastMessageAt), desc(chats.createdAt))
      .limit(limit);
    return rows.map(chatFromRow);
  }

  async getChat(scope: AppScope, chatId: string): Promise<Chat | undefined> {
    const [row] = await this.database
      .select()
      .from(chats)
      .where(
        and(
          eq(chats.id, chatId),
          eq(chats.workspaceId, scope.workspaceId),
          isNull(chats.deletedAt),
          visibleChat(scope),
        ),
      )
      .limit(1);
    return row ? chatFromRow(row) : undefined;
  }

  async listMessages(scope: AppScope, chatId: string): Promise<Message[]> {
    const chat = await this.getChat(scope, chatId);
    if (!chat) throw new StoreNotFoundError("chat");
    const rows = await this.database
      .select()
      .from(messages)
      .where(and(eq(messages.workspaceId, scope.workspaceId), eq(messages.chatId, chatId)))
      .orderBy(asc(messages.ordinal));
    return rows.map(messageFromRow);
  }

  async beginGeneration(
    scope: AppScope,
    input: BeginGenerationInput,
  ): Promise<BeginGenerationResult> {
    if (!input.content.trim()) throw new StoreValidationError("message content is required");
    return this.database.transaction(async (tx) => {
      const [chat] = await tx
        .select()
        .from(chats)
        .where(
          and(
            eq(chats.id, input.chatId),
            eq(chats.workspaceId, scope.workspaceId),
            isNull(chats.deletedAt),
            visibleChat(scope),
          ),
        )
        .limit(1);
      if (!chat) throw new StoreNotFoundError("chat");

      if (input.providerConnectionId) {
        const [connection] = await tx
          .select({
            provider: providerConnections.provider,
          })
          .from(providerConnections)
          .where(
            and(
              eq(providerConnections.id, input.providerConnectionId),
              eq(providerConnections.status, "active"),
              accessibleConnection(scope),
            ),
          )
          .limit(1);
        if (!connection) throw new StoreNotFoundError("provider connection");
        if (connection.provider !== input.provider) {
          throw new StoreValidationError(
            "generation provider does not match the selected connection",
          );
        }
      }

      if (input.clientMessageId) {
        const [existingMessage] = await tx
          .select()
          .from(messages)
          .where(
            and(
              eq(messages.workspaceId, scope.workspaceId),
              eq(messages.chatId, input.chatId),
              eq(messages.authorUserId, scope.userId),
              eq(messages.clientMessageId, input.clientMessageId),
            ),
          )
          .limit(1);
        if (existingMessage) {
          const [existingGeneration] = await tx
            .select()
            .from(generations)
            .where(eq(generations.requestMessageId, existingMessage.id))
            .limit(1);
          if (existingGeneration) {
            return {
              message: messageFromRow(existingMessage),
              generation: generationFromRow(existingGeneration),
              replayed: true,
            };
          }
        }
      }

      await tx.execute(sql`select id from ${chats} where ${chats.id} = ${chat.id} for update`);
      const [ordinalRow] = await tx
        .select({ maximum: sql<number>`coalesce(max(${messages.ordinal}), 0)` })
        .from(messages)
        .where(eq(messages.chatId, chat.id));
      const now = new Date();
      const [message] = await tx
        .insert(messages)
        .values({
          id: randomUUID(),
          workspaceId: scope.workspaceId,
          chatId: chat.id,
          authorUserId: scope.userId,
          role: "user",
          ordinal: Number(ordinalRow?.maximum ?? 0) + 1,
          parts: input.parts ?? textParts(input.content),
          textContent: input.content,
          metadata: null,
          clientMessageId: input.clientMessageId ?? null,
          status: "complete",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!message) throw new Error("failed to persist user message");
      const [generation] = await tx
        .insert(generations)
        .values({
          id: randomUUID(),
          workspaceId: scope.workspaceId,
          chatId: chat.id,
          requestMessageId: message.id,
          requestedByUserId: scope.userId,
          providerConnectionId: input.providerConnectionId ?? null,
          provider: input.provider,
          model: input.model,
          status: "pending",
          kbRef: input.kbRef,
          promptVersion: input.promptVersion,
          createdAt: now,
        })
        .returning();
      if (!generation) throw new Error("failed to persist pending generation");
      await tx
        .update(chats)
        .set({ lastMessageAt: now, updatedAt: now })
        .where(eq(chats.id, chat.id));
      return {
        message: messageFromRow(message),
        generation: generationFromRow(generation),
        replayed: false,
      };
    });
  }

  async completeGeneration(scope: AppScope, input: CompleteGenerationInput): Promise<Generation> {
    return this.database.transaction(async (tx) => {
      const [generation] = await tx
        .select()
        .from(generations)
        .where(
          and(
            eq(generations.id, input.generationId),
            eq(generations.workspaceId, scope.workspaceId),
            eq(generations.requestedByUserId, scope.userId),
          ),
        )
        .limit(1);
      if (!generation) throw new StoreNotFoundError("generation");
      if (generation.status === "complete") return generationFromRow(generation);
      if (generation.status === "failed" || generation.status === "cancelled") {
        throw new StoreValidationError("a finalized generation cannot be completed");
      }

      await tx.execute(
        sql`select id from ${chats} where ${chats.id} = ${generation.chatId} for update`,
      );
      const [ordinalRow] = await tx
        .select({ maximum: sql<number>`coalesce(max(${messages.ordinal}), 0)` })
        .from(messages)
        .where(eq(messages.chatId, generation.chatId));
      const now = new Date();
      const [responseMessage] = await tx
        .insert(messages)
        .values({
          id: randomUUID(),
          workspaceId: scope.workspaceId,
          chatId: generation.chatId,
          authorUserId: null,
          role: "assistant",
          ordinal: Number(ordinalRow?.maximum ?? 0) + 1,
          parts: input.parts ?? textParts(input.content),
          textContent: input.content,
          metadata: input.metadata ?? null,
          status: "complete",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!responseMessage) throw new Error("failed to persist assistant message");

      const [updated] = await tx
        .update(generations)
        .set({
          responseMessageId: responseMessage.id,
          status: "complete",
          inputTokens: input.inputTokens ?? null,
          outputTokens: input.outputTokens ?? null,
          totalTokens: input.totalTokens ?? sumNullable(input.inputTokens, input.outputTokens),
          costUsdMicros: input.costUsdMicros ?? null,
          rounds: input.rounds ?? null,
          toolCalls: input.toolCalls ?? null,
          finishReason: input.finishReason ?? null,
          ...(input.resolvedModel ? { model: normalizedModel(input.resolvedModel) } : {}),
          errorCode: null,
          completedAt: now,
          startedAt: generation.startedAt ?? generation.createdAt,
        })
        .where(eq(generations.id, generation.id))
        .returning();
      if (!updated) throw new Error("failed to finalize generation");

      if (input.citations?.length) {
        await tx.insert(generationCitations).values(
          input.citations.map((citation, ordinal) => ({
            generationId: generation.id,
            ordinal,
            kbRef: generation.kbRef,
            recordId: citation.recordId,
            recordContentHash: citation.recordContentHash,
            platform: citation.platform ?? null,
            platformVersion: citation.platformVersion ?? null,
            confidence: citation.confidence ?? null,
            asOf: citation.asOf ?? null,
            sourceUrls: citation.sourceUrls,
          })),
        );
      }
      await tx
        .update(chats)
        .set({ lastMessageAt: now, updatedAt: now })
        .where(eq(chats.id, generation.chatId));
      return generationFromRow(updated);
    });
  }

  async failGeneration(scope: AppScope, input: FailGenerationInput): Promise<Generation> {
    const [row] = await this.database
      .update(generations)
      .set({
        status: input.cancelled ? "cancelled" : "failed",
        errorCode: sanitizeErrorCode(input.errorCode),
        completedAt: new Date(),
      })
      .where(
        and(
          eq(generations.id, input.generationId),
          eq(generations.workspaceId, scope.workspaceId),
          eq(generations.requestedByUserId, scope.userId),
        ),
      )
      .returning();
    if (!row) throw new StoreNotFoundError("generation");
    return generationFromRow(row);
  }

  async getGeneration(scope: AppScope, generationId: string): Promise<Generation | undefined> {
    const [row] = await this.database
      .select()
      .from(generations)
      .where(and(eq(generations.id, generationId), eq(generations.workspaceId, scope.workspaceId)))
      .limit(1);
    if (!row) return undefined;
    const chat = await this.getChat(scope, row.chatId);
    return chat ? generationFromRow(row) : undefined;
  }

  async createAssessment(scope: AppScope, input: CreateAssessmentInput): Promise<Assessment> {
    const title = input.title.trim();
    if (!title) throw new StoreValidationError("assessment title is required");
    const now = new Date();
    const [row] = await this.database
      .insert(assessments)
      .values({
        id: input.id ?? randomUUID(),
        workspaceId: scope.workspaceId,
        templateId: input.templateId ?? null,
        createdByUserId: scope.userId,
        title,
        visibility: input.visibility ?? "private",
        status: "draft",
        sourcePlatform: input.sourcePlatform ?? null,
        sourceVersion: input.sourceVersion ?? null,
        targetPlatform: input.targetPlatform ?? null,
        targetVersion: input.targetVersion ?? null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error("failed to create assessment");
    return assessmentFromRow(row);
  }

  async saveAssessmentResponse(scope: AppScope, input: SaveAssessmentResponseInput): Promise<void> {
    const assessment = await this.findVisibleAssessment(scope, input.assessmentId);
    if (!assessment) throw new StoreNotFoundError("assessment");
    const questionKey = input.questionKey.trim();
    if (!questionKey) throw new StoreValidationError("assessment question key is required");
    const now = new Date();
    await this.database
      .insert(assessmentResponses)
      .values({
        assessmentId: assessment.id,
        questionKey,
        value: input.value,
        answeredByUserId: scope.userId,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [assessmentResponses.assessmentId, assessmentResponses.questionKey],
        set: { value: input.value, answeredByUserId: scope.userId, updatedAt: now },
      });
    await this.database
      .update(assessments)
      .set({ updatedAt: now })
      .where(eq(assessments.id, assessment.id));
  }

  async createAssessmentRun(
    scope: AppScope,
    input: CreateAssessmentRunInput,
  ): Promise<AssessmentRun> {
    const assessment = await this.findVisibleAssessment(scope, input.assessmentId);
    if (!assessment) throw new StoreNotFoundError("assessment");
    const now = new Date();
    return this.database.transaction(async (tx) => {
      const [run] = await tx
        .insert(assessmentRuns)
        .values({
          id: input.id ?? randomUUID(),
          workspaceId: scope.workspaceId,
          assessmentId: assessment.id,
          templateVersion: input.templateVersion,
          scoringVersion: input.scoringVersion,
          kbRef: input.kbRef,
          inputSnapshot: input.inputSnapshot,
          generationId: input.generationId ?? null,
          status: "pending",
          createdAt: now,
        })
        .returning();
      if (!run) throw new Error("failed to create assessment run");
      await tx
        .update(assessments)
        .set({ currentRunId: run.id, status: "running", updatedAt: now })
        .where(eq(assessments.id, assessment.id));
      return assessmentRunFromRow(run);
    });
  }

  async upsertBillingCustomer(scope: AppScope, stripeCustomerId: string): Promise<void> {
    assertWorkspaceAdmin(scope);
    const now = new Date();
    await this.database
      .insert(billingCustomers)
      .values({
        workspaceId: scope.workspaceId,
        stripeCustomerId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: billingCustomers.workspaceId,
        set: { stripeCustomerId, updatedAt: now },
      });
  }

  async upsertBillingSubscription(scope: AppScope, input: BillingSubscriptionInput): Promise<void> {
    assertWorkspaceAdmin(scope);
    await this.database
      .insert(billingSubscriptions)
      .values({
        id: randomUUID(),
        workspaceId: scope.workspaceId,
        stripeSubscriptionId: input.stripeSubscriptionId,
        stripeProductId: input.stripeProductId,
        stripePriceId: input.stripePriceId,
        status: input.status,
        quantity: input.quantity,
        currentPeriodStart: input.currentPeriodStart ?? null,
        currentPeriodEnd: input.currentPeriodEnd ?? null,
        trialEnd: input.trialEnd ?? null,
        cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
        syncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: billingSubscriptions.stripeSubscriptionId,
        set: {
          workspaceId: scope.workspaceId,
          stripeProductId: input.stripeProductId,
          stripePriceId: input.stripePriceId,
          status: input.status,
          quantity: input.quantity,
          currentPeriodStart: input.currentPeriodStart ?? null,
          currentPeriodEnd: input.currentPeriodEnd ?? null,
          trialEnd: input.trialEnd ?? null,
          cancelAtPeriodEnd: input.cancelAtPeriodEnd ?? false,
          syncedAt: new Date(),
        },
      });
  }

  async getEntitlements(scope: AppScope): Promise<Entitlement[]> {
    const now = new Date();
    const rows = await this.database
      .select()
      .from(entitlements)
      .where(
        and(
          eq(entitlements.workspaceId, scope.workspaceId),
          or(isNull(entitlements.expiresAt), sql`${entitlements.expiresAt} > ${now}`),
        ),
      )
      .orderBy(asc(entitlements.key));
    return rows.map((row) => ({
      workspaceId: row.workspaceId,
      key: row.key,
      value: row.value,
      source: row.source as Entitlement["source"],
      expiresAt: row.expiresAt,
      updatedAt: row.updatedAt,
    }));
  }

  async recordWebhookEvent(input: RecordWebhookEventInput): Promise<boolean> {
    const rows = await this.database
      .insert(webhookEvents)
      .values({
        provider: input.provider,
        externalEventId: input.externalEventId,
        eventType: input.eventType,
        payloadHash: input.payloadHash ?? null,
        status: "received",
      })
      .onConflictDoNothing()
      .returning({ externalEventId: webhookEvents.externalEventId });
    return rows.length > 0;
  }

  private async findAccessibleConnection(
    scope: AppScope,
    connectionId: string,
  ): Promise<ProviderConnectionRow | undefined> {
    const [row] = await this.database
      .select()
      .from(providerConnections)
      .where(and(eq(providerConnections.id, connectionId), accessibleConnection(scope)))
      .limit(1);
    return row;
  }

  private async findVisibleAssessment(
    scope: AppScope,
    assessmentId: string,
  ): Promise<AssessmentRow | undefined> {
    const [row] = await this.database
      .select()
      .from(assessments)
      .where(
        and(
          eq(assessments.id, assessmentId),
          eq(assessments.workspaceId, scope.workspaceId),
          isNull(assessments.deletedAt),
          or(
            eq(assessments.visibility, "workspace"),
            eq(assessments.createdByUserId, scope.userId),
          ),
        ),
      )
      .limit(1);
    return row;
  }
}

export function createPostgresStore(database = getDatabase()): PostgresAppStore | undefined {
  return database ? new PostgresAppStore(database) : undefined;
}

function accessibleConnection(scope: AppScope) {
  return or(
    and(eq(providerConnections.scope, "user"), eq(providerConnections.ownerUserId, scope.userId)),
    and(
      eq(providerConnections.scope, "workspace"),
      eq(providerConnections.workspaceId, scope.workspaceId),
    ),
  );
}

function connectionOwner(connectionScope: ProviderConnection["scope"], scope: AppScope) {
  return connectionScope === "user"
    ? and(eq(providerConnections.scope, "user"), eq(providerConnections.ownerUserId, scope.userId))
    : and(
        eq(providerConnections.scope, "workspace"),
        eq(providerConnections.workspaceId, scope.workspaceId),
      );
}

function visibleChat(scope: AppScope) {
  return or(eq(chats.visibility, "workspace"), eq(chats.createdByUserId, scope.userId));
}

async function upsertOrganizationWorkspace(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  principal: Principal,
  orgId: string,
  userId: string,
  now: Date,
) {
  const [workspace] = await tx
    .insert(workspaces)
    .values({
      id: randomUUID(),
      kind: "organization",
      clerkOrgId: orgId,
      personalOwnerUserId: null,
      slug: normalizedSlug(principal.orgSlug, `org-${stableSuffix(orgId)}`),
      name:
        normalizedOptionalText(principal.organizationName) ??
        normalizedOptionalText(principal.orgSlug) ??
        "Workspace",
      status: "active",
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: workspaces.clerkOrgId,
      set: {
        slug: normalizedSlug(principal.orgSlug, `org-${stableSuffix(orgId)}`),
        name:
          normalizedOptionalText(principal.organizationName) ??
          normalizedOptionalText(principal.orgSlug) ??
          "Workspace",
        status: "active",
        deletedAt: null,
        updatedAt: now,
      },
    })
    .returning();
  if (!workspace) throw new Error("failed to synchronize Clerk organization");
  return workspace;
}

async function upsertPersonalWorkspace(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  principal: Principal,
  userId: string,
  now: Date,
) {
  const fallbackName =
    normalizedOptionalText(principal.displayName) ??
    normalizedOptionalText(principal.primaryEmail) ??
    "Personal";
  const [workspace] = await tx
    .insert(workspaces)
    .values({
      id: randomUUID(),
      kind: "personal",
      clerkOrgId: null,
      personalOwnerUserId: userId,
      slug: `personal-${stableSuffix(principal.userId)}`,
      name: `${fallbackName} workspace`,
      status: "active",
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: workspaces.personalOwnerUserId,
      set: {
        name: `${fallbackName} workspace`,
        status: "active",
        deletedAt: null,
        updatedAt: now,
      },
    })
    .returning();
  if (!workspace) throw new Error("failed to synchronize personal workspace");
  return workspace;
}

function publicProviderConnection(row: ProviderConnectionRow): ProviderConnection {
  return {
    id: row.id,
    scope: row.scope as ProviderConnection["scope"],
    ownerUserId: row.ownerUserId,
    workspaceId: row.workspaceId,
    provider: row.provider as ProviderName,
    authMethod: row.authMethod as ProviderConnection["authMethod"],
    label: row.label,
    model: row.model,
    isDefault: row.isDefault,
    providerAccountId: row.providerAccountId,
    fingerprint: row.secretFingerprint,
    lastFour: row.secretLastFour,
    status: row.status as ProviderConnectionStatus,
    lastValidatedAt: row.lastValidatedAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function storedProviderConnection(row: ProviderConnectionRow): StoredProviderConnection {
  return {
    ...publicProviderConnection(row),
    encryptedSecret: {
      ciphertext: row.secretCiphertext,
      iv: row.secretIv,
      authTag: row.secretAuthTag,
      fingerprint: row.secretFingerprint,
      keyVersion: row.secretKeyVersion,
      lastFour: row.secretLastFour,
    },
  };
}

function chatFromRow(row: ChatRow): Chat {
  return {
    ...row,
    visibility: row.visibility as Chat["visibility"],
    status: row.status as Chat["status"],
  };
}

function messageFromRow(row: MessageRow): Message {
  return {
    ...row,
    role: row.role as Message["role"],
    status: row.status as Message["status"],
  };
}

function generationFromRow(row: GenerationRow): Generation {
  return {
    ...row,
    provider: row.provider as ProviderName,
    status: row.status as Generation["status"],
  };
}

function assessmentFromRow(row: AssessmentRow): Assessment {
  return {
    ...row,
    visibility: row.visibility as Assessment["visibility"],
    status: row.status as Assessment["status"],
  };
}

function assessmentRunFromRow(row: AssessmentRunRow): AssessmentRun {
  return {
    ...row,
    status: row.status as AssessmentRun["status"],
  };
}

function normalizedOptionalText(value: string | null | undefined): string | null {
  const normalized = value?.trim();
  return normalized ? normalized : null;
}

function normalizedModel(value: string): string {
  const model = value.trim();
  if (!model || model.length > 256 || /[\u0000-\u001f\u007f]/.test(model)) {
    throw new StoreValidationError("a valid provider model id is required");
  }
  return model;
}

function normalizedSlug(value: string | null | undefined, fallback: string): string {
  const slug = value
    ?.toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function stableSuffix(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 16);
}

function textParts(content: string): JsonValue {
  return [{ type: "text", text: content }];
}

function sumNullable(
  left: number | null | undefined,
  right: number | null | undefined,
): number | null {
  return left == null && right == null ? null : (left ?? 0) + (right ?? 0);
}

function sanitizeErrorCode(value: string): string {
  return value.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 120) || "generation_failed";
}
