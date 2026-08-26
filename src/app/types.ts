export type JsonPrimitive = boolean | number | string | null;

export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

/**
 * Structural subset of Clerk's authenticated request state. Keeping this type
 * package-agnostic lets the Node server adapt `@clerk/backend` without making
 * the application layer depend on a particular HTTP framework.
 */
export interface Principal {
  userId: string;
  orgId: string | null;
  sessionId?: string;
  orgSlug?: string | null;
  orgRole?: string | null;
  orgPermissions?: readonly string[] | null;
  displayName?: string | null;
  primaryEmail?: string | null;
  imageUrl?: string | null;
  organizationName?: string | null;
}

export interface AppScope {
  userId: string;
  workspaceId: string;
  clerkUserId: string;
  clerkOrgId: string | null;
  workspaceKind: "personal" | "organization";
  sessionId?: string;
  orgRole?: string | null;
  orgPermissions: readonly string[];
}

export type ProviderConnectionScope = "user" | "workspace";
export type ProviderName = "openrouter" | "openai" | "anthropic";
export type ProviderAuthMethod = "openrouter_oauth" | "api_key";
export type ProviderConnectionStatus = "active" | "invalid" | "revoked";

export interface EncryptedCredential {
  ciphertext: string;
  iv: string;
  authTag: string;
  fingerprint: string;
  keyVersion: number;
  lastFour: string;
}

export interface ProviderConnection {
  id: string;
  scope: ProviderConnectionScope;
  ownerUserId: string | null;
  workspaceId: string | null;
  provider: ProviderName;
  authMethod: ProviderAuthMethod;
  label: string;
  /** Default model used when a request does not provide a per-request override. */
  model: string;
  /** Whether this is the preferred connection for new Ask requests in its scope. */
  isDefault: boolean;
  providerAccountId: string | null;
  fingerprint: string;
  lastFour: string;
  status: ProviderConnectionStatus;
  lastValidatedAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface StoredProviderConnection extends ProviderConnection {
  encryptedSecret: EncryptedCredential;
}

export interface CreateProviderConnectionInput {
  id?: string;
  scope: ProviderConnectionScope;
  provider: ProviderName;
  authMethod: ProviderAuthMethod;
  label: string;
  model: string;
  isDefault?: boolean;
  providerAccountId?: string | null;
  encryptedSecret: EncryptedCredential;
}

export interface UpdateProviderConnectionInput {
  model?: string;
  isDefault?: boolean;
}

export type ChatVisibility = "private" | "workspace";
export type ChatStatus = "active" | "archived";

export interface Chat {
  id: string;
  workspaceId: string;
  createdByUserId: string;
  title: string | null;
  visibility: ChatVisibility;
  status: ChatStatus;
  lastMessageAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface CreateChatInput {
  id?: string;
  title?: string | null;
  visibility?: ChatVisibility;
}

export type MessageRole = "user" | "assistant";
export type MessageStatus = "pending" | "complete" | "failed";

export interface Message {
  id: string;
  workspaceId: string;
  chatId: string;
  authorUserId: string | null;
  role: MessageRole;
  ordinal: number;
  parts: JsonValue;
  textContent: string | null;
  metadata: JsonValue | null;
  clientMessageId: string | null;
  status: MessageStatus;
  createdAt: Date;
  updatedAt: Date;
}

export type GenerationStatus = "pending" | "running" | "complete" | "failed" | "cancelled";

export interface Generation {
  id: string;
  workspaceId: string;
  chatId: string;
  requestMessageId: string;
  responseMessageId: string | null;
  requestedByUserId: string;
  providerConnectionId: string | null;
  provider: ProviderName;
  model: string;
  status: GenerationStatus;
  kbRef: string;
  promptVersion: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  costUsdMicros: number | null;
  rounds: number | null;
  toolCalls: number | null;
  finishReason: string | null;
  errorCode: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
}

export interface GenerationCitationInput {
  recordId: string;
  recordContentHash: string;
  platform?: string | null;
  platformVersion?: string | null;
  confidence?: string | null;
  asOf?: string | null;
  sourceUrls: string[];
}

export interface BeginGenerationInput {
  chatId: string;
  content: string;
  parts?: JsonValue;
  clientMessageId?: string | null;
  providerConnectionId?: string | null;
  provider: ProviderName;
  model: string;
  kbRef: string;
  promptVersion: string;
}

export interface BeginGenerationResult {
  message: Message;
  generation: Generation;
  replayed: boolean;
}

export interface CompleteGenerationInput {
  generationId: string;
  content: string;
  parts?: JsonValue;
  /** Secret-free provider/citation result used to rehydrate saved answers. */
  metadata?: JsonValue | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  costUsdMicros?: number | null;
  rounds?: number | null;
  toolCalls?: number | null;
  finishReason?: string | null;
  /** Actual model returned by the provider after aliases/router resolution. */
  resolvedModel?: string;
  citations?: GenerationCitationInput[];
}

export interface FailGenerationInput {
  generationId: string;
  errorCode: string;
  cancelled?: boolean;
}

export type AssessmentVisibility = "private" | "workspace";
export type AssessmentStatus = "draft" | "ready" | "running" | "complete" | "archived";

export interface Assessment {
  id: string;
  workspaceId: string;
  templateId: string | null;
  createdByUserId: string;
  title: string;
  visibility: AssessmentVisibility;
  status: AssessmentStatus;
  sourcePlatform: string | null;
  sourceVersion: string | null;
  targetPlatform: string | null;
  targetVersion: string | null;
  currentRunId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface CreateAssessmentInput {
  id?: string;
  templateId?: string | null;
  title: string;
  visibility?: AssessmentVisibility;
  sourcePlatform?: string | null;
  sourceVersion?: string | null;
  targetPlatform?: string | null;
  targetVersion?: string | null;
}

export interface SaveAssessmentResponseInput {
  assessmentId: string;
  questionKey: string;
  value: JsonValue;
}

export interface CreateAssessmentRunInput {
  id?: string;
  assessmentId: string;
  templateVersion: number;
  scoringVersion: string;
  kbRef: string;
  inputSnapshot: JsonValue;
  generationId?: string | null;
}

export interface AssessmentRun {
  id: string;
  workspaceId: string;
  assessmentId: string;
  templateVersion: number;
  scoringVersion: string;
  kbRef: string;
  inputSnapshot: JsonValue;
  resultSummary: JsonValue | null;
  generationId: string | null;
  status: "pending" | "running" | "complete" | "failed";
  startedAt: Date | null;
  completedAt: Date | null;
  createdAt: Date;
}

export interface BillingSubscriptionInput {
  stripeSubscriptionId: string;
  stripeProductId: string;
  stripePriceId: string;
  status: string;
  quantity: number;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  trialEnd?: Date | null;
  cancelAtPeriodEnd?: boolean;
}

export interface Entitlement {
  workspaceId: string;
  key: string;
  value: JsonValue;
  source: "subscription" | "manual";
  expiresAt: Date | null;
  updatedAt: Date;
}

export interface RecordWebhookEventInput {
  provider: "clerk" | "stripe";
  externalEventId: string;
  eventType: string;
  payloadHash?: string | null;
}
