import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { fetchSearch, type SearchHit } from "../api";
import { EXAMPLE_QUERIES, FAMILIES, PLATFORMS } from "../constants";
import { EvidenceReceipt } from "../components/EvidenceReceipt";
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
  const paramsRef = useRef(params);

  useEffect(() => {
    paramsRef.current = params;
  }, [params]);

  useEffect(() => {
    setDraftQ(params.q ?? "");
  }, [params.q]);

  useEffect(() => {
    if ((params.q ?? "") === draftQ) return;
    const t = setTimeout(() => {
      onParams({ ...paramsRef.current, q: draftQ || undefined });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [draftQ, onParams, params.q]);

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
  const hasFilters = !!filters.platform || !!filters.version || !!filters.family || !!filters.kind;

  const results = useQuery({
    queryKey: ["search", filters],
    queryFn: () => fetchSearch(filters),
    placeholderData: keepPreviousData,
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
          listRef.current?.querySelectorAll<HTMLButtonElement>("button.row-head") ?? [],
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
    <>
      <form
        className={`querybar ${results.isFetching ? "querybar-fetching" : ""}`}
        role="search"
        aria-busy={results.isFetching}
        onSubmit={(e) => e.preventDefault()}
      >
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
        <output className="hit-count mono" aria-live="polite">
          {results.isSuccess
            ? `${hits.length} shown · ${(results.data.total_ops + results.data.total_work).toLocaleString()} in KB`
            : ""}
        </output>
        {(draftQ || hasFilters) && (
          <button
            type="button"
            className="query-clear"
            onClick={() => {
              setDraftQ("");
              onParams({});
              inputRef.current?.focus();
            }}
          >
            Clear
          </button>
        )}
      </form>

      <main id="main-content" className="v1-page queue-wrap" tabIndex={-1} aria-busy={results.isFetching}>
        <h1 className="sr-only">Search the DXPwise knowledge base</h1>
        {results.isPending && <SkeletonRows />}

        {results.isError && (
          <div className="state-block" role="alert">
            <h2>The KB snapshot is unreachable.</h2>
            <p>
              The server could not read a dxp-kb snapshot. Run <code>dxpwise kb update</code> and
              reload.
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
          <>
            <div className="queue-header mono" aria-hidden="true">
              <span>#</span>
              <span>confidence</span>
              <span>record</span>
              <span>title</span>
              <span>track</span>
              <span>as of</span>
            </div>
            <ul
              className={`queue results-settle ${results.isPlaceholderData ? "queue-updating" : ""}`}
              ref={listRef}
            >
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
          </>
        )}
      </main>
    </>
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
        <EvidenceReceipt hit={hit} index={index} />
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
            <ol className="v1-sources source-list">
              <h3 className="sr-only">Vendor sources</h3>
              {hit.source_urls.map((url, i) => (
                <li key={url} className="source-list-item">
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
