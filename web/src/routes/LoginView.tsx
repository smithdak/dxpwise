import { useState, type FormEvent } from "react";
import { login } from "../api";

export function LoginView({ onSuccess }: { onSuccess: () => void }) {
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

  return (
    <div className="state-block login-block">
      <h2>Sign in</h2>
      <p>
        This review queue is gated. Enter the passphrase configured on the server{" "}
        <code>OPEN_DXP_WEB_PASSWORD</code>.
      </p>
      <form className="login-form" onSubmit={submit}>
        <input
          className="search-input login-input"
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
