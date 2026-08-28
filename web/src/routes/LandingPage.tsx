import { SignInButton, SignUpButton } from "@clerk/react";
import type { StatusResponse } from "../api";

function LandingActions({
  authAvailable,
  onEnter,
  signedIn,
}: {
  authAvailable: boolean;
  onEnter: () => void;
  signedIn: boolean;
}) {
  if (!authAvailable) {
    return (
      <p className="landing-auth-unavailable" role="status">
        Account access is temporarily unavailable.
      </p>
    );
  }

  if (signedIn) {
    return (
      <button type="button" className="ask-button landing-enter" onClick={onEnter}>
        Open your workspace
      </button>
    );
  }

  return (
    <>
      <SignUpButton mode="modal">
        <button type="button" className="ask-button landing-enter">
          Create free account
        </button>
      </SignUpButton>
      <SignInButton mode="modal">
        <button type="button" className="secondary-button landing-enter">
          Sign in
        </button>
      </SignInButton>
    </>
  );
}

export function LandingPage({
  authAvailable,
  onEnter,
  signedIn,
  status,
}: {
  authAvailable: boolean;
  onEnter: () => void;
  signedIn: boolean;
  status?: StatusResponse;
}) {
  return (
    <main id="main-content" className="landing" tabIndex={-1}>
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-copy">
          <h1 id="landing-title">
            Cited answers for DXP work<span className="wordmark-dot">.</span>
          </h1>
          <p className="landing-sub">
            Create a free account to search version-pinned DXP knowledge, ask questions whose claims
            resolve to sources, and keep the evidence attached to the work.
          </p>
          <div className="landing-actions">
            <LandingActions authAvailable={authAvailable} onEnter={onEnter} signedIn={signedIn} />
          </div>
          <dl className="landing-ledger" aria-label="Workspace access summary">
            <div>
              <dt>Snapshot</dt>
              <dd className="mono">{status ? `KB@${status.ref.slice(0, 7)}` : "pinned"}</dd>
            </div>
            <div>
              <dt>Access</dt>
              <dd>{signedIn ? "Workspace verified" : "Free account required"}</dd>
            </div>
          </dl>
        </div>

        <section className="landing-evidence v1-msg" aria-labelledby="workspace-preview-heading">
          <header className="v1-top landing-evidence-heading">
            <h2 id="workspace-preview-heading">Your private evidence workspace</h2>
            <span className={`landing-live-status ${signedIn ? "" : "is-locked"}`}>
              {signedIn ? "account verified" : "sign-in required"}
            </span>
          </header>
          <div className="landing-query">
            <span>Access</span>
            <p>Search, Ask, and Settings unlock only after account verification.</p>
          </div>
          <ol className="landing-access-list">
            <li>
              <strong>Search the exact track.</strong>
              <p>Filter the pinned corpus by platform, version, family, and record type.</p>
            </li>
            <li>
              <strong>Ask with receipts.</strong>
              <p>Every supported claim resolves to a cited KB record or says “not covered.”</p>
            </li>
            <li>
              <strong>Keep account-scoped work.</strong>
              <p>Saved threads and provider connections remain inside your verified workspace.</p>
            </li>
          </ol>
          <footer className="v1-footer landing-evidence-footer mono">
            <span>account-scoped</span>
            <span>Search · Ask · Settings</span>
          </footer>
        </section>
      </section>

      <section className="landing-steps" aria-labelledby="receipts-heading">
        <header className="landing-section-heading">
          <h2 id="receipts-heading">From question to cited answer.</h2>
          <p>
            DXPwise keeps version, confidence, currency, and vendor evidence visible at every step.
          </p>
        </header>
        <ol className="landing-steps-list">
          <li className="step-primary">
            <span className="landing-step-index mono">01</span>
            <div>
              <strong>Create your account.</strong>
              <p>Signup is free. Product capabilities remain closed until Clerk verifies you.</p>
            </div>
          </li>
          <li>
            <span className="landing-step-index mono">02</span>
            <div>
              <strong>Search exact tracks.</strong>
              <p>
                The same operation can differ by version. Every result keeps its branch, confidence,
                and as-of date in view.
              </p>
            </div>
          </li>
          <li>
            <span className="landing-step-index mono">03</span>
            <div>
              <strong>Ask with receipts.</strong>
              <p>
                Citation markers are checked against the pinned KB before an answer is shown.
                Uncovered questions stop instead of guessing.
              </p>
            </div>
          </li>
        </ol>
      </section>

      <section className="landing-conversion" aria-labelledby="conversion-heading">
        <div>
          <h2 id="conversion-heading">Keep the work private. Keep the evidence visible.</h2>
          <p className="landing-conversion-note">
            DXPwise is a hosted workspace with nothing to install. Your searches, cited threads, and
            provider setup appear only after sign-in.
          </p>
        </div>
        <div className="landing-conversion-action">
          <div className="landing-access-promise">
            <strong>Free account</strong>
            <span>No anonymous workspace access.</span>
          </div>
          <div className="landing-actions">
            <LandingActions authAvailable={authAvailable} onEnter={onEnter} signedIn={signedIn} />
          </div>
        </div>
      </section>
    </main>
  );
}
