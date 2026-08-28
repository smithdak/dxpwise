import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchAsk,
  fetchChat,
  fetchChats,
  fetchProviderModels,
  fetchProviderSettings,
  type AskResponse,
  type ChatSummary,
  type PersistedMessage,
} from "../api";
import { EXAMPLE_QUESTIONS } from "../constants";

const chatDateFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

export function AskPage({
  agent,
  chatId,
  persistenceAvailable,
  providerConnectionsAvailable,
  providerConnectionsReason,
  onNavigateChat,
  onNewChat,
  onOpenSettings,
}: {
  agent?: { available: boolean; provider?: string; model?: string; reason?: string };
  chatId?: string;
  persistenceAvailable: boolean;
  providerConnectionsAvailable: boolean;
  providerConnectionsReason?: string;
  onNavigateChat: (chatId: string) => void;
  onNewChat: () => void;
  onOpenSettings: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [selectedConnectionId, setSelectedConnectionId] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const currentChatIdRef = useRef(chatId);
  const queryClient = useQueryClient();
  const chats = useQuery({
    queryKey: ["chats"],
    queryFn: fetchChats,
    enabled: persistenceAvailable,
  });
  const thread = useQuery({
    queryKey: ["chat", chatId],
    queryFn: () => fetchChat(chatId!),
    enabled: persistenceAvailable && Boolean(chatId),
  });
  const providerSettings = useQuery({
    queryKey: ["settings", "providers"],
    queryFn: fetchProviderSettings,
    enabled: persistenceAvailable && providerConnectionsAvailable,
  });
  const providerConnections = providerSettings.data?.connections;
  const activeConnections = useMemo(
    () =>
      (providerConnections ?? []).filter(
        (connection) => connection.configured && connection.status === "active",
      ),
    [providerConnections],
  );
  const selectedConnection = activeConnections.find(
    (connection) => connection.id === selectedConnectionId,
  );
  const providerModels = useQuery({
    queryKey: ["settings", "provider-models", selectedConnection?.id],
    queryFn: () => fetchProviderModels(selectedConnection!.id),
    enabled: Boolean(selectedConnection),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  useEffect(() => {
    if (activeConnections.length === 0) {
      setSelectedConnectionId("");
      setSelectedModel("");
      return;
    }
    if (activeConnections.some((connection) => connection.id === selectedConnectionId)) return;
    const preferred =
      activeConnections.find(
        (connection) => connection.id === providerSettings.data?.defaultConnectionId,
      ) ?? activeConnections[0];
    setSelectedConnectionId(preferred.id);
    setSelectedModel(preferred.model);
  }, [activeConnections, providerSettings.data?.defaultConnectionId, selectedConnectionId]);
  const providerConfigured = persistenceAvailable
    ? activeConnections.length > 0
    : (agent?.available ?? false);
  const checkingProvider =
    persistenceAvailable && providerConnectionsAvailable && providerSettings.isPending;
  const canAsk = providerConfigured && (!persistenceAvailable || Boolean(selectedModel.trim()));

  const ask = useMutation({
    mutationFn: fetchAsk,
    onSuccess: (result, variables) => {
      if (
        result.chatId &&
        result.chatId !== variables.chatId &&
        currentChatIdRef.current === variables.chatId
      ) {
        onNavigateChat(result.chatId);
      }
      void queryClient.invalidateQueries({ queryKey: ["chats"] });
      if (result.chatId) void queryClient.invalidateQueries({ queryKey: ["chat", result.chatId] });
    },
    onError: (_error, variables) => {
      if (currentChatIdRef.current === variables.chatId) {
        setQuestion((current) => current || variables.q);
      }
    },
  });

  useEffect(() => {
    currentChatIdRef.current = chatId;
    ask.reset();
    setQuestion("");
  }, [chatId]);

  function submitQuestion(rawQuestion: string): void {
    const q = rawQuestion.trim();
    if (!q || ask.isPending || !canAsk) return;
    setQuestion("");
    ask.mutate({
      q,
      chatId,
      ...(selectedConnection ? { providerConnectionId: selectedConnection.id } : {}),
      ...(selectedModel.trim() ? { model: selectedModel.trim() } : {}),
    });
  }

  const messages = thread.data?.messages ?? [];
  const mutationMatchesView = ask.variables?.chatId === chatId;
  const pendingQuestion = ask.isPending && mutationMatchesView ? ask.variables?.q : undefined;
  const immediateAnswer =
    ask.data &&
    (!persistenceAvailable || !chatId || ask.data.chatId === chatId) &&
    !messages.some((message) => message.id === ask.data?.messageId)
      ? ask.data
      : undefined;

  return (
    <main
      id="main-content"
      className={`ask-layout ${persistenceAvailable ? "ask-layout-persisted" : ""}`}
      tabIndex={-1}
    >
      {persistenceAvailable ? (
        <ChatHistory
          activeChatId={chatId}
          chats={chats.data?.chats ?? []}
          loading={chats.isPending}
          error={chats.error as Error | null}
          onNavigate={(nextChatId) => {
            ask.reset();
            setQuestion("");
            onNavigateChat(nextChatId);
          }}
          onNew={() => {
            ask.reset();
            setQuestion("");
            onNewChat();
          }}
        />
      ) : null}

      <section className="v1-page ask-wrap" aria-labelledby="thread-heading">
        <header className="v1-top thread-heading">
          <h1 id="thread-heading">{thread.data?.chat.title ?? "Ask DXPwise"}</h1>
          {persistenceAvailable && chatId ? (
            <span className="mono thread-id" title={chatId}>
              {chatId.slice(0, 8)}
            </span>
          ) : null}
        </header>

        {activeConnections.length > 0 ? (
          <div className="ask-provider-controls" role="group" aria-label="Answer model">
            <label>
              <span>Provider</span>
              <select
                className="search-input"
                value={selectedConnectionId}
                disabled={ask.isPending}
                onChange={(event) => {
                  const connection = activeConnections.find(
                    (candidate) => candidate.id === event.target.value,
                  );
                  setSelectedConnectionId(event.target.value);
                  setSelectedModel(connection?.model ?? "");
                }}
              >
                {activeConnections.map((connection) => (
                  <option key={connection.id} value={connection.id}>
                    {providerDisplayName(connection.provider)}
                    {connection.isDefault ? " · default" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="ask-model-control">
              <span>Model</span>
              <input
                className="search-input mono"
                list="ask-provider-models"
                value={selectedModel}
                disabled={ask.isPending}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => setSelectedModel(event.target.value)}
              />
              <datalist id="ask-provider-models">
                {(providerModels.data?.models ?? []).map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </datalist>
            </label>
            <button type="button" className="provider-settings-link" onClick={onOpenSettings}>
              Manage
            </button>
          </div>
        ) : null}

        {!checkingProvider && !providerConfigured ? (
          <div className="provider-notice" role="status">
            <div>
              <strong>
                {providerConnectionsAvailable
                  ? "Connect an AI provider to ask a question."
                  : "AI providers need secure storage before they can connect."}
              </strong>
              <p>
                {providerConnectionsAvailable
                  ? "Your existing threads remain available while the provider is disconnected."
                  : (providerConnectionsReason ??
                    "An administrator needs to finish durable, encrypted provider storage.")}
              </p>
            </div>
            <button type="button" className="secondary-button" onClick={onOpenSettings}>
              View provider settings
            </button>
          </div>
        ) : null}

        {thread.isPending && chatId ? (
          <p className="ask-pending" role="status">
            loading cited thread…
          </p>
        ) : null}

        {thread.isError ? (
          <div className="state-block thread-error" role="alert">
            <h2>This chat could not be loaded.</h2>
            <p>{(thread.error as Error).message}</p>
            <button type="button" className="secondary-button" onClick={onNewChat}>
              Start a new chat
            </button>
          </div>
        ) : null}

        <div className="chat-messages" aria-live="polite" aria-relevant="additions">
          {messages.map((message) => (
            <ThreadMessage key={message.id} message={message} />
          ))}

          {pendingQuestion ? <UserMessage content={pendingQuestion} pending /> : null}

          {ask.isPending && mutationMatchesView ? (
            <div className="ask-pending" role="status">
              searching records, reading sources — every claim will carry its citation
            </div>
          ) : null}

          {immediateAnswer && !ask.isPending ? <AnswerPanel result={immediateAnswer} /> : null}
        </div>

        {ask.isError && mutationMatchesView ? (
          <div className="thread-alert" role="alert">
            <strong>The agent could not answer.</strong> {(ask.error as Error).message}
          </div>
        ) : null}

        {messages.length === 0 &&
        !immediateAnswer &&
        !(ask.isPending && mutationMatchesView) &&
        !thread.isPending ? (
          <div className="ask-examples">
            <p className="ask-examples-label">Try:</p>
            {EXAMPLE_QUESTIONS.map((example) => (
              <button
                type="button"
                key={example}
                className="example-chip"
                disabled={!canAsk}
                onClick={() => submitQuestion(example)}
              >
                {example}
              </button>
            ))}
          </div>
        ) : null}

        <form
          className="ask-form thread-composer"
          onSubmit={(event) => {
            event.preventDefault();
            submitQuestion(question);
          }}
        >
          <textarea
            className="search-input ask-input"
            name="question"
            rows={2}
            placeholder="Ask the knowledge base a DXP question…"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            aria-label="Question"
            disabled={ask.isPending || !canAsk}
            autoFocus
          />
          <button
            type="submit"
            className="ask-button"
            disabled={!question.trim() || ask.isPending || !canAsk}
          >
            {ask.isPending ? "Reviewing the KB…" : "Ask"}
          </button>
        </form>
      </section>
    </main>
  );
}

function ChatHistory({
  activeChatId,
  chats,
  loading,
  error,
  onNavigate,
  onNew,
}: {
  activeChatId?: string;
  chats: ChatSummary[];
  loading: boolean;
  error: Error | null;
  onNavigate: (chatId: string) => void;
  onNew: () => void;
}) {
  return (
    <aside className="chat-history" aria-label="Chat history">
      <div className="chat-history-heading">
        <h2>Saved chats</h2>
        <button type="button" className="new-chat-button" onClick={onNew}>
          New
        </button>
      </div>
      {loading ? <p className="chat-history-state">Loading saved chats…</p> : null}
      {error ? <p className="chat-history-error">History unavailable.</p> : null}
      {!loading && !error && chats.length === 0 ? (
        <p className="chat-history-state">Your cited conversations will appear here.</p>
      ) : null}
      <ol className="chat-history-list">
        {chats.map((chat) => (
          <li key={chat.id}>
            <button
              type="button"
              className={`chat-history-row ${chat.id === activeChatId ? "is-active" : ""}`}
              aria-current={chat.id === activeChatId ? "page" : undefined}
              onClick={() => onNavigate(chat.id)}
            >
              <span>{chat.title || "Untitled chat"}</span>
              <time className="mono" dateTime={chat.lastMessageAt ?? chat.updatedAt}>
                {formatChatDate(chat.lastMessageAt ?? chat.updatedAt)}
              </time>
            </button>
          </li>
        ))}
      </ol>
    </aside>
  );
}

function UserMessage({ content, pending = false }: { content: string; pending?: boolean }) {
  return (
    <article className={`chat-message chat-message-user ${pending ? "is-pending" : ""}`}>
      <span className="message-label v1-label user">You</span>
      <p>{content}</p>
    </article>
  );
}

function ThreadMessage({ message }: { message: PersistedMessage }) {
  if (message.role === "user") return <UserMessage content={message.content} />;
  if (message.role === "assistant") return <AnswerPanel result={answerFromMessage(message)} />;
  return null;
}

function answerFromMessage(message: PersistedMessage): AskResponse {
  const outer = (message.metadata ?? {}) as Record<string, unknown>;
  const metadata =
    outer.result && typeof outer.result === "object"
      ? (outer.result as Partial<AskResponse>)
      : (outer as Partial<AskResponse>);
  return {
    question: metadata.question ?? "",
    answer: message.content,
    coverage_line: metadata.coverage_line,
    coverageLine: metadata.coverageLine,
    covered: metadata.covered ?? (metadata.sources?.length ?? 0) > 0,
    citations: metadata.citations ?? { cited: [], valid: [], invalid: [] },
    sources: metadata.sources ?? [],
    sourcesBlock: metadata.sourcesBlock ?? "",
    provider: metadata.provider ?? "saved",
    model: metadata.model ?? "saved response",
    chatId: metadata.chatId,
    messageId: message.id,
  };
}

function formatChatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "saved";
  return chatDateFormatter.format(date);
}

function AnswerPanel({ result }: { result: AskResponse }) {
  const parts = renderAnswerWithMarkers(result.answer);
  return (
    <article className="answer v1-msg assistant">
      <span className="message-label v1-label">Assistant</span>
      <div className="answer-body">{parts}</div>
      {result.sources.length > 0 && (
        <footer className="v1-sources answer-sources">
          <h3>Sources · dxp-kb</h3>
          <ol>
            {result.sources.map((s) => (
              <li key={s.id}>
                <span className={`v1-stamp ${s.confidence === "high" ? "high" : s.confidence === "medium" ? "medium" : "unknown"}`}>
                  {s.confidence === "high" ? "HIGH" : s.confidence === "medium" ? "MED" : "—"}
                </span>
                <span className="mono source-id">{s.id}</span>
                <span className="mono source-where">
                  {s.where}
                  {s.asOf ? ` · as_of ${s.asOf}` : ""}
                </span>
                <ul className="source-urls">
                  {s.urls.map((u) => (
                    <li key={u}>
                      <a href={u} target="_blank" rel="noreferrer">
                        {shortUrl(u)}
                      </a>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </footer>
      )}
      {!result.covered && (
        <p className="answer-notcovered" role="status">
          No KB record was cited for this answer — treat it as a coverage gap, not a complete
          response.
        </p>
      )}
      <p className="answer-meta mono">
        {providerDisplayName(result.provider)} · {result.model}
        {result.citations.invalid.length > 0
          ? ` · ${result.citations.invalid.length} unresolvable citation marker(s) dropped`
          : ""}
      </p>
    </article>
  );
}

function providerDisplayName(provider: string): string {
  if (provider === "openrouter") return "OpenRouter";
  if (provider === "openai") return "OpenAI";
  if (provider === "anthropic") return "Anthropic";
  return provider;
}

function renderAnswerWithMarkers(answer: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const re = /\[((?:agency\/)?[A-Za-z][A-Za-z0-9-]*(?:\/[A-Za-z0-9._-]+)*)\]/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(answer)) !== null) {
    if (m.index > last) nodes.push(answer.slice(last, m.index));
    nodes.push(
      <span key={`c${k++}`} className="cite-marker mono">
        {m[1]}
      </span>,
    );
    last = m.index + m[0].length;
  }
  if (last < answer.length) nodes.push(answer.slice(last));
  return nodes;
}

function shortUrl(u: string): string {
  try {
    const parsed = new URL(u);
    return `${parsed.hostname}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return u;
  }
}
