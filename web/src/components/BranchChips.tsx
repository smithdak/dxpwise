export function BranchChips({
  platform,
  version,
  workKind,
}: {
  platform?: string;
  version?: string;
  workKind?: boolean;
}) {
  if (workKind || (!platform && !version)) {
    return (
      <span className="branch mono">
        <span className="branch-seg">agency</span>
      </span>
    );
  }
  return (
    <span className="branch mono">
      {platform && <span className="branch-seg">{platform}</span>}
      {version && (
        <>
          <span className="branch-sep" aria-hidden="true">
            /
          </span>
          <span className="branch-seg">{version}</span>
        </>
      )}
    </span>
  );
}
