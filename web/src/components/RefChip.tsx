export function RefChip({ id, kind, family }: { id: string; kind: string; family?: string }) {
  if (kind === "work") {
    const category = id.includes("/") ? id.slice(0, id.indexOf("/")) : id;
    return <span className="ref-chip ref-work mono">{category}</span>;
  }
  return (
    <span className="ref-chip mono" data-family={family ?? ""}>
      {id}
    </span>
  );
}
