import { SignIn } from "@clerk/react";

export function LoginView() {
  return (
    <main id="main-content" className="login-clerk" aria-labelledby="sign-in-heading" tabIndex={-1}>
      <div className="login-intro">
        <h1 id="sign-in-heading">Your cited workspace starts here.</h1>
        <p>
          Sign in or create a free account to search the pinned knowledge base, ask questions with
          verified receipts, and keep saved work scoped to your account.
        </p>
        <ul className="login-benefits">
          <li>Search by platform and exact version track.</li>
          <li>Ask questions whose claims resolve to source records.</li>
          <li>Keep conversations and provider settings inside your workspace.</li>
        </ul>
      </div>
      <SignIn routing="hash" />
    </main>
  );
}
