import React, { useCallback, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ClerkProvider,
  OrganizationSwitcher,
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
} from "@clerk/react";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { SearchPage, type SearchRecord } from "./routes/SearchPage";
import { AskPage } from "./routes/AskPage";
import { LandingPage } from "./routes/LandingPage";
import { LoginView } from "./routes/LoginView";
import { SettingsPage } from "./routes/SettingsPage";
import { fetchStatus, logout, setAuthTokenProvider, UNAUTHORIZED_EVENT } from "./api";
import { isSurfaceNavigationAvailable } from "./shell-access";
import "./styles.css";

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim();
const ClerkSignedInContext = React.createContext(false);
const clerkAppearance = {
  variables: {
    colorPrimary: "#177245",
    colorBackground: "#ffffff",
    colorText: "#1c2321",
    colorTextSecondary: "#55635c",
    colorInputBackground: "#ffffff",
    colorInputText: "#1c2321",
    borderRadius: "4px",
    fontFamily: '"Overpass", "Segoe UI", system-ui, sans-serif',
  },
  elements: {
    cardBox: { boxShadow: "none" },
    card: { boxShadow: "none", border: "1px solid #d9e1da" },
    formFieldInput: { borderColor: "#7d8b83" },
    formButtonPrimary: { boxShadow: "none", fontWeight: 600 },
    footerActionLink: { fontWeight: 600 },
  },
} as const;

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
});

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/search",
  validateSearch: (search: Record<string, unknown>): SearchRecord => ({
    q: typeof search.q === "string" ? search.q : "",
    platform: typeof search.platform === "string" && search.platform ? search.platform : undefined,
    version: typeof search.version === "string" && search.version ? search.version : undefined,
    family: typeof search.family === "string" && search.family ? search.family : undefined,
    kind:
      search.kind === "op" || search.kind === "work" ? (search.kind as "op" | "work") : undefined,
  }),
});

const askRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ask",
});

const askChatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/ask/$chatId",
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings",
});

const routeTree = rootRoute.addChildren([
  landingRoute,
  searchRoute,
  askRoute,
  askChatRoute,
  settingsRoute,
]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

function ClerkAccountControls({ signedIn }: { signedIn: boolean }) {
  if (signedIn) {
    return (
      <div className="account-controls" role="group" aria-label="Account and workspace">
        <OrganizationSwitcher hidePersonal={false} />
        <UserButton />
      </div>
    );
  }

  return (
    <div className="auth-actions" role="group" aria-label="Sign in or create an account">
      <SignInButton mode="modal">
        <button type="button" className="auth-action auth-action-secondary">
          Sign in
        </button>
      </SignInButton>
      <SignUpButton mode="modal">
        <button type="button" className="auth-action auth-action-primary">
          Sign up
        </button>
      </SignUpButton>
    </div>
  );
}

function SurfaceNav({
  pathname,
  onSearch,
  onAsk,
  onSettings,
}: {
  pathname: string;
  onSearch: () => void;
  onAsk: () => void;
  onSettings: () => void;
}) {
  return (
    <nav className="tabs" aria-label="Surfaces">
      <button
        type="button"
        className={`tab ${pathname === "/search" ? "tab-active" : ""}`}
        aria-current={pathname === "/search" ? "page" : undefined}
        onClick={onSearch}
      >
        Search
      </button>
      <button
        type="button"
        className={`tab ${pathname.startsWith("/ask") ? "tab-active" : ""}`}
        aria-current={pathname.startsWith("/ask") ? "page" : undefined}
        onClick={onAsk}
      >
        Ask
      </button>
      <button
        type="button"
        className={`tab ${pathname === "/settings" ? "tab-active" : ""}`}
        aria-current={pathname === "/settings" ? "page" : undefined}
        onClick={onSettings}
      >
        Settings
      </button>
    </nav>
  );
}

function App() {
  const clerkSignedIn = React.useContext(ClerkSignedInContext);
  const params = useSearch({ strict: false }) as Partial<SearchRecord>;
  const routeParams = useParams({ strict: false }) as { chatId?: string };
  const status = useQuery({ queryKey: ["status"], queryFn: fetchStatus, staleTime: 60_000 });
  const queryClient = useQueryClient();
  const pathname = router.state.location.pathname;
  const onLanding = pathname === "/";
  const authRequired = status.data?.auth?.required ?? false;
  const serverClerkMode = status.data?.auth?.mode === "clerk";
  const clerkMode = serverClerkMode && Boolean(clerkPublishableKey);
  const clerkConfigurationMissing = serverClerkMode && !clerkPublishableKey;
  const authenticated =
    (status.data?.auth?.authenticated ?? false) && (!clerkMode || clerkSignedIn);
  const persistenceAvailable = status.data?.persistence?.available ?? false;
  const persistenceHealthy = status.data?.persistence?.healthy ?? persistenceAvailable;
  const providerConnectionsAvailable =
    status.data?.providerConnections?.available ?? (persistenceAvailable && persistenceHealthy);
  const providerConnectionsReason = status.data?.providerConnections?.reason;
  // Clerk learns about a new session before the API status refetch completes.
  // Keep navigation stable during that handoff; protected page data remains
  // gated on the backend-authenticated status below.
  const navigationAvailable = isSurfaceNavigationAvailable({
    authRequired,
    clerkMode,
    clerkSignedIn,
    serverAuthenticated: authenticated,
  });

  useEffect(() => {
    function onUnauthorized() {
      void queryClient.invalidateQueries({ queryKey: ["status"] });
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [queryClient]);

  const onParams = useCallback((next: SearchRecord) => {
    void router.navigate({ to: "/search", search: next });
  }, []);
  const onAsk = useCallback(() => {
    void router.navigate({ to: "/ask" });
  }, []);
  const onChat = useCallback((chatId: string) => {
    void router.navigate({ to: "/ask/$chatId", params: { chatId } });
  }, []);
  const onSettings = useCallback(() => {
    void router.navigate({ to: "/settings" });
  }, []);
  const onSearch = useCallback(() => {
    void router.navigate({ to: "/search" });
  }, []);
  const onHome = useCallback(() => {
    void router.navigate({ to: "/" });
  }, []);
  const onAuthSuccess = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["status"] });
  }, [queryClient]);
  const onSignOut = useCallback(() => {
    void logout().then(() =>
      queryClient.invalidateQueries({ queryKey: ["status"] }).then(() => {
        void router.navigate({ to: "/" });
      }),
    );
  }, [queryClient]);

  if (onLanding) {
    return (
      <div className="shell">
        <header className="topbar">
          <span className="wordmark">
            DXPwise<span className="wordmark-dot">.</span>
          </span>
          {navigationAvailable ? (
            <SurfaceNav
              pathname={pathname}
              onSearch={onSearch}
              onAsk={onAsk}
              onSettings={onSettings}
            />
          ) : null}
          <div className="kb-meta mono" aria-label="Knowledge base snapshot">
            {status.data && (
              <>
                <span className="kb-ref">KB@{status.data.ref.slice(0, 7)}</span>
                {!navigationAvailable ? (
                  <button type="button" className="tab tab-active" onClick={onSearch}>
                    Enter
                  </button>
                ) : null}
              </>
            )}
            {clerkMode ? <ClerkAccountControls signedIn={clerkSignedIn} /> : null}
          </div>
        </header>
        <LandingPage onEnter={onSearch} status={status.data} />
        <footer className="hints mono">
          <span className="hints-right">answers cite sources · nothing merges uncited</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <button type="button" className="wordmark wordmark-link" onClick={onHome}>
          DXPwise<span className="wordmark-dot">.</span>
        </button>
        {navigationAvailable ? (
          <SurfaceNav
            pathname={pathname}
            onSearch={onSearch}
            onAsk={onAsk}
            onSettings={onSettings}
          />
        ) : null}
        <div className="kb-meta mono" aria-label="Knowledge base snapshot">
          {status.data && (
            <>
              {status.data.agent?.available && (
                <span
                  className="agent-badge"
                  title={`${status.data.agent.provider}/${status.data.agent.model}`}
                >
                  agent live
                </span>
              )}
              <span className="kb-ref">KB@{status.data.ref.slice(0, 7)}</span>
              <span className="kb-counts">
                {status.data.ops} ops · {status.data.work} work
              </span>
              {authRequired &&
                (clerkMode ? (
                  <ClerkAccountControls signedIn={clerkSignedIn} />
                ) : authenticated ? (
                  <button type="button" className="signout mono" onClick={onSignOut}>
                    sign out
                  </button>
                ) : null)}
            </>
          )}
        </div>
      </header>

      {status.isPending ? (
        <div className="queue-wrap" aria-busy="true" />
      ) : clerkConfigurationMissing ? (
        <div className="state-block" role="alert">
          <h2>Hosted sign-in is not configured in this web build.</h2>
          <p>
            Set <code>VITE_CLERK_PUBLISHABLE_KEY</code> and rebuild DXPwise.
          </p>
        </div>
      ) : authRequired && !authenticated ? (
        <LoginView mode={clerkMode ? "clerk" : "passphrase"} onSuccess={onAuthSuccess} />
      ) : pathname === "/settings" ? (
        <SettingsPage
          providerConnectionsAvailable={providerConnectionsAvailable}
          providerConnectionsReason={providerConnectionsReason}
          onBackToAsk={onAsk}
        />
      ) : pathname.startsWith("/ask") ? (
        <AskPage
          agent={status.data?.agent}
          chatId={routeParams.chatId}
          persistenceAvailable={persistenceAvailable}
          providerConnectionsAvailable={providerConnectionsAvailable}
          providerConnectionsReason={providerConnectionsReason}
          onNavigateChat={onChat}
          onNewChat={onAsk}
          onOpenSettings={onSettings}
        />
      ) : (
        <SearchPage params={params} onParams={onParams} />
      )}

      {navigationAvailable && (
        <footer className="hints mono">
          <span>
            <kbd>/</kbd> search
          </span>
          <span>
            <kbd>j</kbd>/<kbd>k</kbd> move
          </span>
          <span>
            <kbd>enter</kbd> expand row
          </span>
          <span className="hints-right">answers cite sources · nothing merges uncited</span>
        </footer>
      )}
    </div>
  );
}

landingRoute.update({ component: App });
searchRoute.update({ component: App });
askRoute.update({ component: App });
askChatRoute.update({ component: App });
settingsRoute.update({ component: App });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
});

function SessionRouter({
  getToken,
  isSignedIn,
}: {
  getToken: () => Promise<string | null>;
  isSignedIn: boolean;
}) {
  const queryClient = useQueryClient();
  const [tokenBridgeReady, setTokenBridgeReady] = useState(false);

  useEffect(() => {
    let active = true;
    setTokenBridgeReady(false);

    void (async () => {
      // Resolve the first token before mounting queries. Without this handoff,
      // a just-created Clerk session can briefly issue an anonymous status
      // request that React Query then caches as signed out.
      const initialToken = isSignedIn ? await getToken() : null;
      if (!active) return;
      setAuthTokenProvider(async () => (await getToken()) ?? initialToken);
      // The component is keyed by Clerk session + active organization. Clear all
      // account-scoped query data before mounting the next identity's routes.
      queryClient.clear();
      setTokenBridgeReady(true);
    })();

    return () => {
      active = false;
      setAuthTokenProvider();
      queryClient.clear();
    };
  }, [getToken, isSignedIn, queryClient]);

  if (!tokenBridgeReady) {
    return <div className="queue-wrap" aria-busy="true" aria-label="Loading account" />;
  }

  return (
    <ClerkSignedInContext.Provider value={isSignedIn}>
      <RouterProvider router={router} />
    </ClerkSignedInContext.Provider>
  );
}

function HostedApp() {
  const { getToken, isLoaded, isSignedIn, orgId, sessionId } = useAuth();

  if (!isLoaded) {
    return <div className="queue-wrap" aria-busy="true" aria-label="Loading account" />;
  }

  return (
    <SessionRouter
      key={`${sessionId ?? "signed-out"}:${orgId ?? "personal"}`}
      getToken={getToken}
      isSignedIn={Boolean(isSignedIn)}
    />
  );
}

function RootApp() {
  if (!clerkPublishableKey) return <RouterProvider router={router} />;
  return (
    <ClerkProvider publishableKey={clerkPublishableKey} appearance={clerkAppearance}>
      <HostedApp />
    </ClerkProvider>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RootApp />
    </QueryClientProvider>
  </React.StrictMode>,
);
