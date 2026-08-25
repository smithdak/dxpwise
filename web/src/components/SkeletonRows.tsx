export function SkeletonRows() {
  return (
    <ul className="queue queue-skeleton" aria-label="Loading results">
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="row row-skeleton">
          <div className="sk sk-gutter" />
          <div className="sk sk-stamp" />
          <div className="sk sk-ref" />
          <div className="sk sk-title" />
          <div className="sk sk-branch" />
          <div className="sk sk-date" />
        </li>
      ))}
    </ul>
  );
}
