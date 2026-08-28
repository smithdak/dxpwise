export function AsOfDate({ date }: { date?: string }) {
  if (!date) {
    return <span className="asof asof-unknown mono">no date</span>;
  }
  return (
    <time className="asof mono" dateTime={date}>
      {date}
    </time>
  );
}
