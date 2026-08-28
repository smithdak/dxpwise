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
  Link,
  Outlet,
  RouterProvider,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { KnowledgeSnapshotPopover } from "./components/KnowledgeSnapshotPopover";
import { SearchPage, type SearchRecord } from "./routes/SearchPage";
import { LandingPage } from "./routes/LandingPage";
import { LoginView } from "./routes/LoginView";
import { fetchStatus, setAuthTokenProvider, UNAUTHORIZED_EVENT } from "./api";
import { FAMILIES, PLATFORMS } from "./constants";
import { isSurfaceNavigationAvailable } from "./shell-access";
import "./styles.css";

const AskPage = React.lazy(() =>
  import("./routes/AskPage").then((module) => ({ default: module.AskPage })),
);
const SettingsPage = React.lazy(() =>
  import("./routes/SettingsPage").then((module) => ({ default: module.SettingsPage })),
);

const clerkPublishableKey = (
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ?? import.meta.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
)?.trim();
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
const clerkLocalization = {
  signIn: {
    start: {
      title: "Sign in to DXPwise",
      titleCombined: "Sign in to DXPwise",
      subtitle: "Welcome back. Your cited workspace is ready.",
      subtitleCombined: "Welcome back. Your cited workspace is ready.",
    },
  },
  signUp: {
    start: {
      title: "Create your DXPwise account",
      titleCombined: "Create your DXPwise account",
      subtitle: "Free to join. Sign in is required to use the workspace.",
      subtitleCombined: "Free to join. Sign in is required to use the workspace.",
    },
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
  validateSearch: (search: Record<string, unknown>): SearchRecord => {
    const platform =
      typeof search.platform === "string" && Object.hasOwn(PLATFORMS, search.platform)
        ? search.platform
        : undefined;
    const version =
      platform && typeof search.version === "string" && PLATFORMS[platform].includes(search.version)
        ? search.version
        : undefined;
    const family =
      typeof search.family === "string" && FAMILIES.some(([code]) => code === search.family)
        ? search.family
        : undefined;

    return {
      q: typeof search.q === "string" ? search.q : "",
      platform,
      version,
      family,
      kind:
        search.kind === "op" || search.kind === "work" ? (search.kind as "op" | "work") : undefined,
    };
  },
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

function SurfaceNav({ pathname }: { pathname: string }) {
  return (
    <nav className="tabs" aria-label="Surfaces">
      <Link
        to="/search"
        className={`tab ${pathname === "/search" ? "tab-active" : ""}`}
        aria-current={pathname === "/search" ? "page" : undefined}
      >
        Search
      </Link>
      <Link
        to="/ask"
        className={`tab ${pathname.startsWith("/ask") ? "tab-active" : ""}`}
        aria-current={pathname.startsWith("/ask") ? "page" : undefined}
      >
        Ask
      </Link>
      <Link
        to="/settings"
        className={`tab ${pathname === "/settings" ? "tab-active" : ""}`}
        aria-current={pathname === "/settings" ? "page" : undefined}
      >
        Settings
      </Link>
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
  const clerkConfigured = Boolean(clerkPublishableKey);
  const serverClerkMode = status.data?.auth?.mode === "clerk";
  const serverAuthenticated = status.data?.auth?.authenticated ?? false;
  const authenticated = clerkConfigured && clerkSignedIn && serverClerkMode && serverAuthenticated;
  const persistenceAvailable = status.data?.persistence?.available ?? false;
  const persistenceHealthy = status.data?.persistence?.healthy ?? persistenceAvailable;
  const providerConnectionsAvailable =
    status.data?.providerConnections?.available ?? (persistenceAvailable && persistenceHealthy);
  const providerConnectionsReason = status.data?.providerConnections?.reason;
  // Clerk learns about a new session before the API status refetch completes.
  // Keep navigation stable during that handoff; protected page data remains
  // gated on the backend-authenticated status below.
  const navigationAvailable = isSurfaceNavigationAvailable({
    clerkConfigured,
    clerkSignedIn,
  });

  useEffect(() => {
    const surface =
      pathname === "/"
        ? "Cited intelligence"
        : pathname.startsWith("/ask")
          ? "Ask"
          : pathname === "/settings"
            ? "Settings"
            : "Search";
    document.title = `${surface} · DXPwise`;
  }, [pathname]);

  useEffect(() => {
    function onUnauthorized() {
      void queryClient.invalidateQueries({ queryKey: ["status"] });
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [queryClient]);

  const onParams = useCallback((next: SearchRecord) => {
    void router.navigate({ to: "/search", search: next, replace: true });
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
  const onRetryStatus = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["status"] });
  }, [queryClient]);

  if (onLanding) {
    return (
      <div className="shell">
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <header className="topbar">
          <span className="wordmark">
            DXPwise<span className="wordmark-dot">.</span>
          </span>
          {navigationAvailable ? <SurfaceNav pathname={pathname} /> : null}
          <div className="kb-meta mono" aria-label="Workspace status">
            {status.data ? (
              <KnowledgeSnapshotPopover
                kbRef={status.data.ref}
                ops={status.data.ops}
                work={status.data.work}
              />
            ) : null}
            {clerkConfigured ? (
              <ClerkAccountControls signedIn={clerkSignedIn} />
            ) : (
              <span className="auth-config-status">sign-in unavailable</span>
            )}
          </div>
        </header>
        <LandingPage
          authAvailable={clerkConfigured}
          onEnter={onSearch}
          signedIn={clerkSignedIn}
          status={status.data}
        />
        <footer className="hints mono">
          <span className="hints-right">answers cite sources · nothing merges uncited</span>
        </footer>
      </div>
    );
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="topbar">
        <Link to="/" className="wordmark wordmark-link">
          DXPwise<span className="wordmark-dot">.</span>
        </Link>
        {navigationAvailable ? <SurfaceNav pathname={pathname} /> : null}
        <div className="kb-meta mono" aria-label="Workspace status">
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
              <KnowledgeSnapshotPopover
                kbRef={status.data.ref}
                ops={status.data.ops}
                work={status.data.work}
              />
              <span className="kb-counts">
                {status.data.ops} ops · {status.data.work} work
              </span>
            </>
          )}
          {clerkConfigured ? (
            <ClerkAccountControls signedIn={clerkSignedIn} />
          ) : (
            <span className="auth-config-status">sign-in unavailable</span>
          )}
        </div>
      </header>

      {!clerkConfigured ? (
        <ProtectedAccessState
          title="Sign-in is temporarily unavailable."
          message="This deployment is missing its account configuration. Search, Ask, and Settings remain locked until the operator restores it."
        />
      ) : !clerkSignedIn ? (
        <LoginView />
      ) : status.isPending ? (
        <SurfaceFallback label="Verifying your account" />
      ) : status.isError ? (
        <ProtectedAccessState
          title="We couldn’t verify your workspace."
          message="No product data was opened. Retry after the service connection is restored."
          onRetry={onRetryStatus}
        />
      ) : !serverClerkMode ? (
        <ProtectedAccessState
          title="This deployment is not enforcing account sessions."
          message="DXPwise has kept every capability locked. The operator must configure Clerk on the API before the workspace can open."
        />
      ) : !authenticated ? (
        <ProtectedAccessState
          title="Your account session could not be verified."
          message="Refresh the session and try again. Search, Ask, and Settings remain locked while verification is incomplete."
          onRetry={onRetryStatus}
        />
      ) : pathname === "/settings" ? (
        <React.Suspense fallback={<SurfaceFallback label="Loading provider settings" />}>
          <SettingsPage
            providerConnectionsAvailable={providerConnectionsAvailable}
            providerConnectionsReason={providerConnectionsReason}
            onBackToAsk={onAsk}
          />
        </React.Suspense>
      ) : pathname.startsWith("/ask") ? (
        <React.Suspense fallback={<SurfaceFallback label="Loading cited conversations" />}>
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
        </React.Suspense>
      ) : (
        <SearchPage params={params} onParams={onParams} />
      )}

      {navigationAvailable && (
        <footer className="hints mono">
          {pathname === "/search" && (
            <>
              <span>
                <kbd>/</kbd> search
              </span>
              <span>
                <kbd>j</kbd>/<kbd>k</kbd> move
              </span>
              <span>
                <kbd>enter</kbd> expand row
              </span>
            </>
          )}
          <span className="hints-right">answers cite sources · nothing merges uncited</span>
        </footer>
      )}
    </div>
  );
}

function SurfaceFallback({ label }: { label: string }) {
  return (
    <main
      id="main-content"
      className="queue-wrap surface-loading"
      tabIndex={-1}
      aria-label={label}
      aria-busy="true"
    />
  );
}

function ProtectedAccessState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <main
      id="main-content"
      className="state-block protected-access-state"
      tabIndex={-1}
      role="alert"
    >
      <h1>{title}</h1>
      <p>{message}</p>
      {onRetry ? (
        <button type="button" className="secondary-button" onClick={onRetry}>
          Retry verification
        </button>
      ) : null}
    </main>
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
    <ClerkProvider
      publishableKey={clerkPublishableKey}
      appearance={clerkAppearance}
      localization={clerkLocalization}
    >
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
