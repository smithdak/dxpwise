import React, { useCallback, useEffect } from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useSearch,
} from "@tanstack/react-router";
import { SearchPage, type SearchRecord } from "./routes/SearchPage";
import { AskPage } from "./routes/AskPage";
import { LandingPage } from "./routes/LandingPage";
import { LoginView } from "./routes/LoginView";
import { fetchStatus, logout, UNAUTHORIZED_EVENT } from "./api";
import "./styles.css";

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

const routeTree = rootRoute.addChildren([landingRoute, searchRoute, askRoute]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

function App() {
  const params = useSearch({ strict: false }) as Partial<SearchRecord>;
  const status = useQuery({ queryKey: ["status"], queryFn: fetchStatus, staleTime: 60_000 });
  const queryClient = useQueryClient();
  const pathname = router.state.location.pathname;
  const onLanding = pathname === "/";
  const authRequired = status.data?.auth?.required ?? false;
  const authenticated = status.data?.auth?.authenticated ?? false;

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
            open-dxp<span className="wordmark-dot">.</span>
          </span>
          <div className="kb-meta mono" aria-label="Knowledge base snapshot">
            {status.data && (
              <>
                <span className="kb-ref">KB@{status.data.ref.slice(0, 7)}</span>
                <button type="button" className="tab tab-active" onClick={onSearch}>
                  Enter
                </button>
              </>
            )}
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
          open-dxp<span className="wordmark-dot">.</span>
        </button>
        {!authRequired || authenticated ? (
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
              className={`tab ${pathname === "/ask" ? "tab-active" : ""}`}
              aria-current={pathname === "/ask" ? "page" : undefined}
              onClick={onAsk}
            >
              Ask
            </button>
          </nav>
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
              {authRequired && authenticated && (
                <button type="button" className="signout mono" onClick={onSignOut}>
                  sign out
                </button>
              )}
            </>
          )}
        </div>
      </header>

      {status.isPending ? (
        <div className="queue-wrap" aria-busy="true" />
      ) : authRequired && !authenticated ? (
        <LoginView onSuccess={onAuthSuccess} />
      ) : pathname === "/ask" ? (
        <AskPage agent={status.data?.agent} onBackToSearch={onSearch} />
      ) : (
        <SearchPage params={params} onParams={onParams} />
      )}

      {( !authRequired || authenticated) && (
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

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
    },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
);
