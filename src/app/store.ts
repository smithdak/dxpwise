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
  Message,
  Principal,
  ProviderConnection,
  RecordWebhookEventInput,
  SaveAssessmentResponseInput,
  StoredProviderConnection,
  UpdateProviderConnectionInput,
} from "./types.js";

/** Persistence boundary for hosted DXPwise application data. */
export interface AppStore {
  syncPrincipal(principal: Principal): Promise<AppScope>;

  listProviderConnections(scope: AppScope): Promise<ProviderConnection[]>;
  createProviderConnection(
    scope: AppScope,
    input: CreateProviderConnectionInput,
  ): Promise<ProviderConnection>;
  getProviderConnectionForUse(
    scope: AppScope,
    connectionId: string,
  ): Promise<StoredProviderConnection | undefined>;
  setProviderConnectionValidation(
    scope: AppScope,
    connectionId: string,
    result: { valid: boolean; providerAccountId?: string | null },
  ): Promise<void>;
  updateProviderConnection(
    scope: AppScope,
    connectionId: string,
    input: UpdateProviderConnectionInput,
  ): Promise<ProviderConnection>;
  revokeProviderConnection(scope: AppScope, connectionId: string): Promise<void>;

  createChat(scope: AppScope, input?: CreateChatInput): Promise<Chat>;
  listChats(scope: AppScope, limit?: number): Promise<Chat[]>;
  getChat(scope: AppScope, chatId: string): Promise<Chat | undefined>;
  listMessages(scope: AppScope, chatId: string): Promise<Message[]>;
  beginGeneration(scope: AppScope, input: BeginGenerationInput): Promise<BeginGenerationResult>;
  completeGeneration(scope: AppScope, input: CompleteGenerationInput): Promise<Generation>;
  failGeneration(scope: AppScope, input: FailGenerationInput): Promise<Generation>;
  getGeneration(scope: AppScope, generationId: string): Promise<Generation | undefined>;

  createAssessment(scope: AppScope, input: CreateAssessmentInput): Promise<Assessment>;
  saveAssessmentResponse(scope: AppScope, input: SaveAssessmentResponseInput): Promise<void>;
  createAssessmentRun(scope: AppScope, input: CreateAssessmentRunInput): Promise<AssessmentRun>;

  upsertBillingCustomer(scope: AppScope, stripeCustomerId: string): Promise<void>;
  upsertBillingSubscription(scope: AppScope, input: BillingSubscriptionInput): Promise<void>;
  getEntitlements(scope: AppScope): Promise<Entitlement[]>;

  /** Returns false when the external event was already recorded. */
  recordWebhookEvent(input: RecordWebhookEventInput): Promise<boolean>;
}

export class StoreNotFoundError extends Error {
  constructor(resource: string) {
    super(`${resource} was not found`);
    this.name = "StoreNotFoundError";
  }
}

export class StoreValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StoreValidationError";
  }
}
