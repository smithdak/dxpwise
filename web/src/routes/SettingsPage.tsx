import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  disconnectProvider,
  exchangeOpenRouterCode,
  fetchProviderModels,
  fetchProviderSettings,
  saveProviderKey,
  updateProviderConnection,
  type ProviderConnectionSettings,
  type ProviderName,
} from "../api";

const PKCE_STORAGE_KEY = "dxpwise:openrouter-pkce-verifier";
const PKCE_STATE_STORAGE_KEY = "dxpwise:openrouter-oauth-state";

const PROVIDERS: Array<{
  id: ProviderName;
  name: string;
  description: string;
  placeholder: string;
}> = [
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "One account for hundreds of tool-capable models from many providers.",
    placeholder: "sk-or-v1-…",
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "Use models available to your OpenAI API project, including fine-tunes.",
    placeholder: "sk-proj-…",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    description: "Connect the Claude models available to your Anthropic Console account.",
    placeholder: "sk-ant-…",
  },
];

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function beginOpenRouterConnect(): Promise<void> {
  const random = crypto.getRandomValues(new Uint8Array(48));
  const state = toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
  const verifier = toBase64Url(random);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = toBase64Url(new Uint8Array(digest));
  const callbackUrl = new URL("/settings", window.location.origin);
  callbackUrl.searchParams.set("state", state);
  const authorizationUrl = new URL("https://openrouter.ai/auth");

  sessionStorage.setItem(PKCE_STORAGE_KEY, verifier);
  sessionStorage.setItem(PKCE_STATE_STORAGE_KEY, state);
  authorizationUrl.searchParams.set("callback_url", callbackUrl.toString());
  authorizationUrl.searchParams.set("code_challenge", challenge);
  authorizationUrl.searchParams.set("code_challenge_method", "S256");
  window.location.assign(authorizationUrl);
}

function clearOAuthQuery(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete("code");
  url.searchParams.delete("error");
  url.searchParams.delete("error_description");
  url.searchParams.delete("state");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
}

function clearPkceState(): void {
  sessionStorage.removeItem(PKCE_STORAGE_KEY);
  sessionStorage.removeItem(PKCE_STATE_STORAGE_KEY);
}

export function SettingsPage({
  providerConnectionsAvailable,
  providerConnectionsReason,
  onBackToAsk,
}: {
  providerConnectionsAvailable: boolean;
  providerConnectionsReason?: string;
  onBackToAsk: () => void;
}) {
  const queryClient = useQueryClient();
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const callbackHandled = useRef(false);
  const settings = useQuery({
    queryKey: ["settings", "providers"],
    queryFn: fetchProviderSettings,
    enabled: providerConnectionsAvailable,
  });
  const exchangeCode = useMutation({
    mutationFn: exchangeOpenRouterCode,
    onSuccess: async () => {
      clearPkceState();
      clearOAuthQuery();
      setConnecting(false);
      await refreshProviderState(queryClient);
    },
  });

  useEffect(() => {
    if (!providerConnectionsAvailable || callbackHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get("error");
    const code = params.get("code");
    const callbackState = params.get("state");
    const expectedState = sessionStorage.getItem(PKCE_STATE_STORAGE_KEY);

    if (oauthError) {
      callbackHandled.current = true;
      clearPkceState();
      setConnectError(
        !expectedState || callbackState !== expectedState
          ? "The secure connection attempt could not be verified. Start again."
          : (params.get("error_description") ?? "OpenRouter did not authorize DXPwise."),
      );
      clearOAuthQuery();
      return;
    }
    if (!code) return;

    callbackHandled.current = true;
    const codeVerifier = sessionStorage.getItem(PKCE_STORAGE_KEY);
    if (!codeVerifier || !expectedState || callbackState !== expectedState) {
      clearPkceState();
      setConnectError(
        "The secure connection attempt expired. Start the OpenRouter connection again.",
      );
      clearOAuthQuery();
      return;
    }
    exchangeCode.mutate({ code, codeVerifier });
  }, [exchangeCode, providerConnectionsAvailable]);

  async function connectOpenRouter(): Promise<void> {
    setConnecting(true);
    setConnectError(null);
    try {
      await beginOpenRouterConnect();
    } catch (error) {
      setConnectError((error as Error).message || "Could not start the OpenRouter connection.");
      setConnecting(false);
    }
  }

  const connections = settings.data?.connections ?? [];
  const connectedCount = connections.filter(
    (connection) => connection.configured && connection.status === "active",
  ).length;
  const oauthError = connectError ?? (exchangeCode.error as Error | null)?.message ?? null;

  return (
    <main id="main-content" className="v1-page settings-wrap" tabIndex={-1}>
      <div className="v1-top settings-heading">
        <div>
          <h1>AI providers</h1>
          <p>Bring your own account, then choose the provider and model for each answer.</p>
        </div>
        <button type="button" className="secondary-button" onClick={onBackToAsk}>
          Back to Ask
        </button>
      </div>

      <div className="settings-summary mono" aria-live="polite">
        {providerConnectionsAvailable
          ? settings.isPending
            ? "reading encrypted connections…"
            : `${connectedCount} of ${PROVIDERS.length} providers connected`
          : "provider connections unavailable"}
      </div>

      {!providerConnectionsAvailable ? (
        <section className="settings-panel connection-unavailable" role="status">
          <strong>Secure provider storage is not ready.</strong>
          <p>
            {providerConnectionsReason ??
              "This deployment needs durable, encrypted storage before personal provider accounts can connect."}
          </p>
          <ol className="setup-requirements">
            <li>Connect and migrate the workspace database.</li>
            <li>Configure a stable credential-encryption key on the server.</li>
          </ol>
        </section>
      ) : settings.isError ? (
        <section className="settings-panel settings-inline-error" role="alert">
          <strong>Provider settings could not be loaded.</strong>
          <p>{(settings.error as Error).message}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void settings.refetch()}
          >
            Try again
          </button>
        </section>
      ) : null}

      {providerConnectionsAvailable && !settings.isError ? (
        <div className="provider-grid" aria-busy={settings.isPending || exchangeCode.isPending}>
          {PROVIDERS.map((provider) => (
            <ProviderCard
              key={provider.id}
              provider={provider}
              connection={connections.find((connection) => connection.provider === provider.id)}
              disabled={
                !providerConnectionsAvailable || settings.isPending || exchangeCode.isPending
              }
              connecting={provider.id === "openrouter" && connecting}
              oauthError={provider.id === "openrouter" ? oauthError : null}
              onConnectOpenRouter={connectOpenRouter}
            />
          ))}
        </div>
      ) : null}

      <div className="v1-footer settings-footnote">
        Keys are encrypted on the server and are never returned to this browser. DXPwise only sends
        them to the provider you select.
      </div>
    </main>
  );
}

function ProviderCard({
  provider,
  connection,
  disabled,
  connecting,
  oauthError,
  onConnectOpenRouter,
}: {
  provider: (typeof PROVIDERS)[number];
  connection?: ProviderConnectionSettings;
  disabled: boolean;
  connecting: boolean;
  oauthError: string | null;
  onConnectOpenRouter: () => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const [apiKey, setApiKey] = useState("");
  const [keyError, setKeyError] = useState<string | null>(null);
  const [model, setModel] = useState(connection?.model ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const connectionActive = Boolean(connection?.configured && connection.status === "active");
  useEffect(() => setModel(connection?.model ?? ""), [connection?.model]);

  const models = useQuery({
    queryKey: ["settings", "provider-models", connection?.id],
    queryFn: () => fetchProviderModels(connection!.id),
    enabled: connectionActive,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const saveKey = useMutation({
    mutationFn: saveProviderKey,
    onSuccess: async (saved) => {
      setApiKey("");
      setKeyError(null);
      setModel(saved.model);
      setMessage(`${provider.name} connected and selected for Ask.`);
      await refreshProviderState(queryClient);
      saveKey.reset();
    },
    onError: (error) => {
      setKeyError((error as Error).message);
      saveKey.reset();
    },
  });
  const update = useMutation({
    mutationFn: (input: { model?: string; isDefault?: boolean }) =>
      updateProviderConnection(connection!.id, input),
    onSuccess: async (updated) => {
      setModel(updated.model);
      setMessage(
        updated.isDefault
          ? `${provider.name} is now the default for Ask.`
          : `${provider.name}'s default model was saved.`,
      );
      await refreshProviderState(queryClient);
    },
  });
  const disconnect = useMutation({
    mutationFn: () => disconnectProvider(connection!.id),
    onSuccess: async () => {
      setMessage(`${provider.name} disconnected.`);
      setModel("");
      await refreshProviderState(queryClient);
    },
  });

  function submitKey(event: FormEvent): void {
    event.preventDefault();
    const trimmed = apiKey.trim();
    if (!trimmed || saveKey.isPending) return;
    setMessage(null);
    setKeyError(null);
    saveKey.mutate({ provider: provider.id, apiKey: trimmed });
  }

  function submitModel(event: FormEvent): void {
    event.preventDefault();
    const trimmed = model.trim();
    if (!trimmed || update.isPending) return;
    setMessage(null);
    update.mutate({ model: trimmed });
  }

  const error =
    oauthError ??
    keyError ??
    (update.error as Error | null)?.message ??
    (disconnect.error as Error | null)?.message;
  const keyForm = (
    <form className="settings-key-form" onSubmit={submitKey}>
      <label htmlFor={`${provider.id}-key`}>{provider.name} API key</label>
      <div className="settings-key-row">
        <input
          id={`${provider.id}-key`}
          className="search-input"
          name={`${provider.id}ApiKey`}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={provider.placeholder}
          disabled={disabled}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          aria-invalid={Boolean(keyError)}
          aria-describedby={keyError ? `${provider.id}-error` : undefined}
        />
        <button
          type="submit"
          className="secondary-button"
          disabled={disabled || !apiKey.trim() || saveKey.isPending}
        >
          {saveKey.isPending ? "Verifying…" : "Save key"}
        </button>
      </div>
    </form>
  );

  return (
    <section className="settings-panel provider-card v1-msg" aria-labelledby={`${provider.id}-heading`}>
      <div className="provider-heading">
        <div>
          <h2 id={`${provider.id}-heading`}>{provider.name}</h2>
          <p>{provider.description}</p>
        </div>
        <span
          className={`connection-status ${connectionActive ? "is-connected" : connection?.configured ? "is-invalid" : ""}`}
        >
          {connectionActive
            ? "connected"
            : connection?.configured
              ? "reconnect needed"
              : "not connected"}
        </span>
      </div>

      {connectionActive && connection ? (
        <div className="provider-connected-body">
          <div className="connection-summary">
            <div>
              <strong>{connection.label ?? provider.name}</strong>
              <p className="mono">
                {connection.authMethod === "oauth" ? "connected account" : "API key"}
                {connection.keyLastFour ? ` · ending ${connection.keyLastFour}` : ""}
              </p>
            </div>
            <button
              type="button"
              className="danger-button"
              disabled={disconnect.isPending}
              onClick={() => {
                if (window.confirm(`Disconnect ${provider.name} from your DXPwise account?`)) {
                  disconnect.mutate();
                }
              }}
            >
              {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
            </button>
          </div>

          <form className="provider-model-form" onSubmit={submitModel}>
            <label htmlFor={`${provider.id}-model`}>Default model</label>
            <div className="settings-key-row">
              <input
                id={`${provider.id}-model`}
                className="search-input mono"
                list={`${provider.id}-models`}
                value={model}
                disabled={disabled || update.isPending}
                onChange={(event) => setModel(event.target.value)}
                spellCheck={false}
                autoComplete="off"
              />
              <datalist id={`${provider.id}-models`}>
                {(models.data?.models ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </datalist>
              <button
                type="submit"
                className="secondary-button"
                disabled={!model.trim() || model.trim() === connection.model || update.isPending}
              >
                {update.isPending ? "Saving…" : "Save model"}
              </button>
            </div>
            <p className="model-hint">
              {models.isPending
                ? "Loading models available to this account…"
                : models.isError
                  ? "The live catalog is unavailable; you can still enter a model ID manually."
                  : `${models.data?.models.length ?? 0} available models · manual IDs supported`}
            </p>
          </form>

          <button
            type="button"
            className={`default-provider-button ${connection.isDefault ? "is-default" : ""}`}
            aria-pressed={connection.isDefault}
            disabled={connection.isDefault || update.isPending}
            onClick={() => update.mutate({ isDefault: true })}
          >
            {connection.isDefault ? "Default for Ask" : "Make default for Ask"}
          </button>
        </div>
      ) : (
        <div className="provider-connect-body">
          {connection?.configured ? (
            <p className="provider-reconnect-note" role="status">
              This connection is {connection.status}. Reconnect it to make it available in Ask.
            </p>
          ) : null}
          {provider.id === "openrouter" ? (
            <>
              <button
                type="button"
                className="ask-button connect-button"
                disabled={disabled || connecting}
                onClick={() => void onConnectOpenRouter()}
              >
                {connecting ? "Opening OpenRouter…" : "Connect OpenRouter"}
              </button>
              <details className="manual-key">
                <summary>Use an API key instead</summary>
                {keyForm}
              </details>
            </>
          ) : (
            keyForm
          )}
        </div>
      )}

      {error ? (
        <p id={`${provider.id}-error`} className="settings-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="settings-success" role="status" aria-live="polite">
          {message}
        </p>
      ) : null}
    </section>
  );
}

async function refreshProviderState(queryClient: ReturnType<typeof useQueryClient>): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ["settings", "providers"] }),
    queryClient.invalidateQueries({ queryKey: ["status"] }),
  ]);
}
