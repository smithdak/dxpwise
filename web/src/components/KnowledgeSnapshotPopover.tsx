import { useId, useRef, useState } from "react";

interface KnowledgeSnapshotPopoverProps {
  kbRef: string;
  ops: number;
  work: number;
}

export function KnowledgeSnapshotPopover({ kbRef, ops, work }: KnowledgeSnapshotPopoverProps) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const shortRef = kbRef.slice(0, 7);

  return (
    <div
      ref={wrapperRef}
      className="kb-popover"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!wrapperRef.current?.contains(document.activeElement)) setOpen(false);
      }}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        setOpen(false);
        (event.target as HTMLElement).blur();
      }}
    >
      <button
        type="button"
        className="kb-ref kb-popover-trigger"
        aria-label={`Knowledge snapshot ${shortRef}. Show data source details.`}
        aria-controls={contentId}
        aria-describedby={open ? contentId : undefined}
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        KB@{shortRef}
      </button>

      <div
        id={contentId}
        className={`kb-popover-panel ${open ? "kb-popover-panel-open" : ""}`}
        role="tooltip"
        aria-hidden={!open}
      >
        <strong className="kb-popover-title">Version-pinned DXP evidence</strong>
        <p>
          Search and Ask read from this dxp-kb revision, built from cited vendor documentation. Live
          web content is never blended into an answer.
        </p>

        <dl className="kb-popover-facts">
          <div>
            <dt>Pinned ref</dt>
            <dd className="kb-popover-ref">{kbRef}</dd>
          </div>
          <div>
            <dt>Loaded records</dt>
            <dd
              className="kb-popover-record-count"
              aria-label={`${ops.toLocaleString()} ${ops === 1 ? "operation" : "operations"}, ${work.toLocaleString()} ${work === 1 ? "work item" : "work items"}`}
            >
              <span aria-hidden="true">
                {ops.toLocaleString()} {ops === 1 ? "operation" : "operations"}
              </span>
              <span aria-hidden="true">
                {work.toLocaleString()} {work === 1 ? "work item" : "work items"}
              </span>
            </dd>
          </div>
          <div>
            <dt>Coverage</dt>
            <dd>Sitecore, Optimizely, Umbraco, Contentful, and Contentstack</dd>
          </div>
        </dl>

        <p className="kb-popover-foot">
          Every record keeps its product and version track, confidence, source URLs, and as-of date.
          KB@ changes when a different snapshot is loaded.
        </p>
      </div>
    </div>
  );
}
