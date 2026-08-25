import React, { useCallback } from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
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
import { fetchStatus } from "./api";
import "./styles.css";

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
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

const routeTree = rootRoute.addChildren([indexRoute, askRoute]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

function App() {
  const params = useSearch({ strict: false }) as Partial<SearchRecord>;
  const onParams = useCallback((next: SearchRecord) => {
    void router.navigate({ to: "/", search: next });
  }, []);
  const status = useQuery({ queryKey: ["status"], queryFn: fetchStatus, staleTime: 60_000 });
  const onAsk = useCallback(() => {
    void router.navigate({ to: "/ask" });
  }, []);
  const onSearch = useCallback(() => {
    void router.navigate({ to: "/" });
  }, []);
  const pathname = router.state.location.pathname;

  return (
    <div className="shell">
      <header className="topbar">
        <button type="button" className="wordmark wordmark-link" onClick={onSearch}>
          open-dxp<span className="wordmark-dot">.</span>
        </button>
        <nav className="tabs" aria-label="Surfaces">
          <button
            type="button"
            className={`tab ${pathname === "/" ? "tab-active" : ""}`}
            aria-current={pathname === "/" ? "page" : undefined}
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
            </>
          )}
        </div>
      </header>

      {pathname === "/ask" ? (
        <AskPage agent={status.data?.agent} onBackToSearch={onSearch} />
      ) : (
        <SearchPage params={params} onParams={onParams} />
      )}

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
    </div>
  );
}

indexRoute.update({ component: App });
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
