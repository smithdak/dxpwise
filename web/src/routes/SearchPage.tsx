import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchSearch, fetchStatus, type SearchHit } from "../api";
import { EXAMPLE_QUERIES, FAMILIES, PLATFORMS } from "../constants";
import { RefChip } from "../components/RefChip";
import { ConfidenceStamp } from "../components/ConfidenceStamp";
import { BranchChips } from "../components/BranchChips";
import { AsOfDate } from "../components/AsOfDate";
import { SkeletonRows } from "../components/SkeletonRows";

export interface SearchRecord {
  q?: string;
  platform?: string;
  version?: string;
  family?: string;
  kind?: "op" | "work";
}

interface SearchPageProps {
  params: SearchRecord;
  onParams: (next: SearchRecord) => void;
}

const DEBOUNCE_MS = 250;

export function SearchPage({ params, onParams }: SearchPageProps) {
  const [draftQ, setDraftQ] = useState(params.q ?? "");
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftQ(params.q ?? "");
  }, [params.q]);

  useEffect(() => {
    if ((params.q ?? "") === draftQ) return;
    const t = setTimeout(() => {
      onParams({ ...params, q: draftQ });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftQ]);

  useEffect(() => {
    setExpandedKey(null);
  }, [params]);

  const filters = {
    q: params.q ?? "",
    platform: params.platform,
    version: params.version,
    family: params.family,
    kind: params.kind,
  };
  const hasFilters =
    !!filters.platform || !!filters.version || !!filters.family || !!filters.kind;

  const status = useQuery({ queryKey: ["status"], queryFn: fetchStatus });
  const results = useQuery({
    queryKey: ["search", filters],
    queryFn: () => fetchSearch(filters),
  });

  const hits = results.data?.hits ?? [];

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const typing =
        target.tagName === "INPUT" ||
        target.tagName === "SELECT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable;
      if (e.key === "/" && !typing) {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (e.key === "Escape") {
        setExpandedKey(null);
        return;
      }
      if ((e.key === "j" || e.key === "k") && !typing) {
        e.preventDefault();
        const rows = Array.from(
          listRef.current?.querySelectorAll<HTMLButtonElement>("button.row-head") ?? []
        );
        if (rows.length === 0) return;
        const active = document.activeElement as HTMLButtonElement | null;
        let idx = rows.indexOf(active!);
        idx = e.key === "j" ? Math.min(idx + 1, rows.length - 1) : Math.max(idx - 1, 0);
        if (idx < 0) idx = 0;
        rows[idx].focus();
        rows[idx].scrollIntoView({ block: "nearest" });
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  function updateParams(patch: Partial<SearchRecord>) {
    onParams({ ...params, ...patch });
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="wordmark">
          open-dxp<span className="wordmark-dot">.</span>
        </div>
        <nav className="tabs" aria-label="Surfaces">
          <button type="button" className="tab tab-active" aria-current="page">
            Search
          </button>
          <button
            type="button"
            className="tab"
            disabled
            title="Arrives with the M2 agent — every answer will carry the same citations."
          >
            Ask
            <span className="tab-soon">M2</span>
          </button>
        </nav>
        <div className="kb-meta mono" aria-label="Knowledge base snapshot">
          {status.data && (
            <>
              <span className="kb-ref">KB@{status.data.ref.slice(0, 7)}</span>
              <span className="kb-counts">
                {status.data.ops} ops · {status.data.work} work
              </span>
            </>
          )}
        </div>
      </header>

      <form className="querybar" role="search" onSubmit={(e) => e.preventDefault()}>
        <select
          aria-label="Platform filter"
          value={params.platform ?? ""}
          onChange={(e) =>
            updateParams({ platform: e.target.value || undefined, version: undefined })
          }
        >
          <option value="">all platforms</option>
          {Object.keys(PLATFORMS).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          aria-label="Version track filter"
          value={params.version ?? ""}
          onChange={(e) => updateParams({ version: e.target.value || undefined })}
          disabled={!params.platform}
        >
          <option value="">all versions</option>
          {(PLATFORMS[params.platform ?? ""] ?? []).map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <select
          aria-label="Operation family filter"
          value={params.family ?? ""}
          onChange={(e) => updateParams({ family: e.target.value || undefined })}
        >
          <option value="">all families</option>
          {FAMILIES.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Layer filter"
          value={params.kind ?? ""}
          onChange={(e) =>
            updateParams({ kind: (e.target.value || undefined) as "op" | "work" | undefined })
          }
        >
          <option value="">ops + work</option>
          <option value="op">ops only</option>
          <option value="work">work layer only</option>
        </select>
        <input
          ref={inputRef}
          className="search-input"
          type="search"
          placeholder='Search the knowledge base — press "/" to focus'
          value={draftQ}
          onChange={(e) => setDraftQ(e.target.value)}
          aria-label="Search query"
          autoFocus
        />
        <output className="hit-count mono">
          {results.isSuccess ? `${hits.length} record${hits.length === 1 ? "" : "s"}` : ""}
        </output>
      </form>

      <main className="queue-wrap">
        {results.isLoading && <SkeletonRows />}

        {results.isError && (
          <div className="state-block" role="alert">
            <h2>The KB snapshot is unreachable.</h2>
            <p>
              The server could not read a dxp-kb snapshot. Run{" "}
              <code>open-dxp kb update</code> and reload.
            </p>
          </div>
        )}

        {results.isSuccess && hits.length === 0 && (
          <div className="state-block">
            <h2>No records cover this{hasFilters ? " under these filters" : ""}.</h2>
            <p>
              The knowledge base answers only what its cited sources cover — an empty queue is a
              coverage fact, not an error. Try one of these:
            </p>
            <div className="example-chips">
              {EXAMPLE_QUERIES.map((q) => (
                <button
                  type="button"
                  key={q}
                  className="example-chip"
                  onClick={() => {
                    setDraftQ(q);
                    updateParams({ q });
                  }}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {hits.length > 0 && (
          <ul className="queue results-settle" ref={listRef}>
            {hits.map((hit, i) => {
              const key = `${hit.id}:${i}`;
              return (
                <ResultRow
                  key={key}
                  hit={hit}
                  index={i + 1}
                  expanded={expandedKey === key}
                  onToggle={() => setExpandedKey(expandedKey === key ? null : key)}
                />
              );
            })}
          </ul>
        )}
      </main>

      <footer className="hints mono">
        <span>
          <kbd>/</kbd> search
        </span>
        <span>
          <kbd>j</kbd>/<kbd>k</kbd> move
        </span>
        <span>
          <kbd>enter</kbd> expand row
        </span>
        <span className="hints-right">answers cite sources · nothing merges uncited</span>
      </footer>
    </div>
  );
}

function ResultRow({
  hit,
  index,
  expanded,
  onToggle,
}: {
  hit: SearchHit;
  index: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const regionId = `row-detail-${index}`;
  const displayUrls = hit.source_urls.map((u) => {
    try {
      const parsed = new URL(u);
      return `${parsed.hostname}${parsed.pathname === "/" ? "" : parsed.pathname}`;
    } catch {
      return u;
    }
  });

  return (
    <li className={`row ${expanded ? "row-open" : ""}`}>
      <button
        type="button"
        className="row-head"
        aria-expanded={expanded}
        aria-controls={regionId}
        onClick={onToggle}
      >
        <span className="gutter mono" aria-hidden="true">
          {String(index).padStart(3, "0")}
        </span>
        <ConfidenceStamp level={hit.confidence ?? undefined} />
        <RefChip id={hit.id} kind={hit.kind} family={hit.family} />
        <span className="row-title">{hit.title ?? hit.id}</span>
        <BranchChips platform={hit.platform} version={hit.version} workKind={hit.kind === "work"} />
        <AsOfDate date={hit.as_of} />
      </button>
      <div
        id={regionId}
        className={`row-detail ${expanded ? "row-detail-open" : ""}`}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="row-detail-inner">
          {hit.summary && <p className="row-summary">{hit.summary}</p>}
          {hit.source_urls.length > 0 && (
            <ol className="source-list">
              {hit.source_urls.map((url, i) => (
                <li key={url}>
                  <a href={url} target="_blank" rel="noreferrer">
                    [{i + 1}] {displayUrls[i]}
                  </a>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </li>
  );
}
