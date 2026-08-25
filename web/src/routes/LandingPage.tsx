import type { StatusResponse } from "../api";

export function LandingPage({
  onEnter,
  status,
}: {
  onEnter: () => void;
  status?: StatusResponse;
}) {
  return (
    <main className="landing">
      <section className="landing-hero">
        <div className="landing-copy">
          <p className="landing-kicker mono">dxp knowledge base · review queue</p>
          <h1>
            Cited answers for DXP work<span className="wordmark-dot">.</span>
          </h1>
          <p className="landing-sub">
            Every claim lands with its receipts. Answers are verified against a pinned snapshot of
            the dxp-kb corpus — track-qualified citations or an honest "not covered", never
            confident invention.
          </p>
          <div className="landing-actions">
            <button type="button" className="ask-button landing-enter" onClick={onEnter}>
              Enter the review queue
            </button>
            <a
              className="landing-github mono"
              href="https://github.com/smithdak/open-dxp"
              target="_blank"
              rel="noreferrer"
            >
              smithdak/open-dxp
            </a>
          </div>
        </div>

        <figure className="landing-card" aria-hidden="true">
          <figcaption className="mono landing-card-q">
            how do we move XP content to XM Cloud?
          </figcaption>
          <p className="landing-card-a">
            Content moves by Item Transfer, code retargets to the XM Cloud SDK, identity moves to
            external providers{" "}
            <span className="cite-marker">sitecore/xm-cloud/OP-MIG-004</span>
          </p>
          <ul className="landing-card-meta mono">
            <li>
              <span className="stamp stamp-high">HIGH</span>
            </li>
            <li>as_of 2026-08-24</li>
            <li>{status ? `KB@${status.ref.slice(0, 7)}` : "KB@pinned"}</li>
          </ul>
        </figure>
      </section>

      <section className="landing-steps">
        <h2 className="mono">How the queue works</h2>
        <ol className="landing-steps-list">
          <li className="step-primary">
            <strong>Pin a snapshot.</strong> The queue reads one immutable KB ref — every citation
            resolves inside the same corpus until you deliberately move it.
          </li>
          <li>
            <strong>Search across tracks.</strong> The same op ID can mean different things per
            version track; rows carry their branch, confidence stamp, and as-of date.
          </li>
          <li>
            <strong>Ask, then read the citations.</strong> Markers are verified against the KB
            before the answer is shown. Uncovered questions say so instead of guessing.
          </li>
        </ol>
      </section>

      <section className="landing-install">
        <h2 className="mono">Run it yourself</h2>
        <p className="landing-install-cmd mono">$ npx open-dxp web</p>
        <p className="landing-install-note">
          Self-hosted, zero runtime dependencies. Set{" "}
          <code className="mono">OPEN_DXP_WEB_PASSWORD</code> to gate this queue with a passphrase.
        </p>
      </section>
    </main>
  );
}
