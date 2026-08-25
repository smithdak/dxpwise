import React, { useCallback } from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useSearch,
} from "@tanstack/react-router";
import { SearchPage, type SearchRecord } from "./routes/SearchPage";
import "./styles.css";

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  validateSearch: (search: Record<string, unknown>): SearchRecord => ({
    q: typeof search.q === "string" ? search.q : "",
    platform:
      typeof search.platform === "string" && search.platform ? search.platform : undefined,
    version: typeof search.version === "string" && search.version ? search.version : undefined,
    family: typeof search.family === "string" && search.family ? search.family : undefined,
    kind:
      search.kind === "op" || search.kind === "work" ? (search.kind as "op" | "work") : undefined,
  }),
});

const routeTree = rootRoute.addChildren([indexRoute]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

function App() {
  const params = useSearch({ strict: false }) as Partial<SearchRecord>;
  const onParams = useCallback(
    (next: SearchRecord) => {
      void router.navigate({ to: "/", search: next });
    },
    []
  );
  return <SearchPage params={params} onParams={onParams} />;
}

indexRoute.update({ component: App });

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
  </React.StrictMode>
);
