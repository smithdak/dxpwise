const LABELS: Record<string, string> = {
  high: "HIGH",
  medium: "MED",
  low: "LOW",
};

export function ConfidenceStamp({ level }: { level?: string }) {
  const key = level && LABELS[level] ? level : "unknown";
  return (
    <span
      className={`stamp stamp-${key} mono`}
      title={level ? `confidence ${level}` : "confidence not recorded"}
    >
      {LABELS[key] ?? "—"}
    </span>
  );
}
