import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { fetchAsk, type AskResponse } from "../api";
import { EXAMPLE_QUESTIONS } from "../constants";

export function AskPage({
  agent,
  onBackToSearch,
}: {
  agent?: { available: boolean; provider?: string; model?: string };
  onBackToSearch: () => void;
}) {
  const [question, setQuestion] = useState("");

  const ask = useMutation({ mutationFn: fetchAsk });

  if (agent && !agent.available) {
    return (
      <main className="queue-wrap">
        <div className="state-block">
          <h2>The agent is not configured on this server.</h2>
          <p>
            Ask requires an LLM provider. Set <code>ANTHROPIC_API_KEY</code> or{" "}
            <code>OPENAI_API_KEY</code> and restart <code>open-dxp web</code>.
          </p>
          <div className="example-chips">
            <button type="button" className="example-chip" onClick={onBackToSearch}>
              Back to search
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="ask-wrap">
      <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim()) ask.mutate(question.trim());
        }}
      >
        <input
          className="search-input ask-input"
          type="text"
          placeholder="Ask the knowledge base a DXP question…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          aria-label="Question"
          disabled={ask.isPending}
          autoFocus
        />
        <button type="submit" className="ask-button" disabled={!question.trim() || ask.isPending}>
          {ask.isPending ? "Reviewing the KB…" : "Ask"}
        </button>
      </form>

      {ask.isPending && (
        <div className="ask-pending mono" role="status">
          searching records, reading sources — every claim will carry its citation
        </div>
      )}

      {ask.isError && (
        <div className="state-block" role="alert">
          <h2>The agent could not answer.</h2>
          <p>{(ask.error as Error).message}</p>
        </div>
      )}

      {ask.data && <AnswerPanel result={ask.data} />}

      {!ask.data && !ask.isPending && !ask.isError && (
        <div className="ask-examples">
          <p className="ask-examples-label">Try:</p>
          {EXAMPLE_QUESTIONS.map((q) => (
            <button
              type="button"
              key={q}
              className="example-chip"
              onClick={() => {
                setQuestion(q);
                ask.mutate(q);
              }}
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </main>
  );
}

function AnswerPanel({ result }: { result: AskResponse }) {
  const parts = renderAnswerWithMarkers(result.answer);
  return (
    <article className="answer">
      <div className="answer-body">{parts}</div>
      {result.sources.length > 0 && (
        <footer className="answer-sources">
          <h3 className="mono">Sources · dxp-kb</h3>
          <ol>
            {result.sources.map((s) => (
              <li key={s.id}>
                <span className="mono source-id">{s.id}</span>
                <span className="mono source-where">
                  {s.where}
                  {s.confidence ? ` · ${s.confidence}` : ""}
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
        {result.provider}/{result.model}
        {result.citations.invalid.length > 0
          ? ` · ${result.citations.invalid.length} unresolvable citation marker(s) dropped`
          : ""}
      </p>
    </article>
  );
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
