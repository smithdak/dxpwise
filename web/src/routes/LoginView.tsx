import { useState, type FormEvent } from "react";
import { SignIn } from "@clerk/react";
import { login } from "../api";

export function LoginView({
  mode,
  onSuccess,
}: {
  mode: "clerk" | "passphrase";
  onSuccess: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await login(password);
      onSuccess();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (mode === "clerk") {
    return (
      <main className="login-clerk" aria-labelledby="sign-in-heading">
        <div className="login-intro">
          <h1 id="sign-in-heading">Sign in to continue</h1>
          <p>Your chats, assessments, and provider connection stay with your workspace.</p>
        </div>
        <SignIn routing="hash" />
      </main>
    );
  }

  return (
    <div className="state-block login-block">
      <h2>Sign in</h2>
      <p>
        This local DXPwise instance is gated. Enter the passphrase configured on the server{" "}
        <code>DXPWISE_WEB_PASSWORD</code> (the legacy <code>OPEN_DXP_WEB_PASSWORD</code> name also
        works).
      </p>
      <form className="login-form" onSubmit={submit}>
        <input
          className="search-input login-input"
          name="password"
          type="password"
          autoFocus
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Passphrase"
          aria-label="Passphrase"
        />
        <button className="ask-button" type="submit" disabled={busy || !password}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      {error && (
        <p className="login-error mono" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
