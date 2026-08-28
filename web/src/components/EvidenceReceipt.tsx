import type { SearchHit } from "../api";
import { AsOfDate } from "./AsOfDate";
import { BranchChips } from "./BranchChips";
import { ConfidenceStamp } from "./ConfidenceStamp";
import { RefChip } from "./RefChip";

export function EvidenceReceipt({ hit, index }: { hit: SearchHit; index: number }) {
  return (
    <>
      <span className="gutter mono" aria-hidden="true">
        {String(index).padStart(3, "0")}
      </span>
      <ConfidenceStamp level={hit.confidence ?? undefined} />
      <RefChip id={hit.id} kind={hit.kind} family={hit.family} />
      <span className="row-title">{hit.title ?? hit.id}</span>
      <BranchChips platform={hit.platform} version={hit.version} workKind={hit.kind === "work"} />
      <AsOfDate date={hit.as_of} />
    </>
  );
}
