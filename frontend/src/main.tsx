import React from "react";
import ReactDOM from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { QueryClient, type Query } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { del, get, set } from "idb-keyval";

import { App } from "./App";
import { AuthProvider } from "./auth/AuthContext";
import "./styles.css";

const PRELOAD_RELOAD_KEY = "llu-preload-reloaded";
const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      retry: 1,
      gcTime: CACHE_MAX_AGE_MS,
    },
  },
});

const persister = createAsyncStoragePersister({
  storage: { getItem: get, setItem: set, removeItem: del },
  key: `llu-query-cache-${import.meta.env.VITE_DATA_MODE ?? "prod"}`,
});

const PERSISTED_QUERIES = new Set([
  "sets",
  "player-slug-by-discord",
  "year-events",
  "player-identity",
  "wrapped-standings",
  "pod-year-rows",
]);

const persistsAcrossVisits = (query: Query) =>
  query.state.status === "success" && PERSISTED_QUERIES.has(String(query.queryKey[0]));

window.addEventListener("vite:preloadError", (event) => {
  try {
    if (sessionStorage.getItem(PRELOAD_RELOAD_KEY)) {
      return;
    }
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, "1");
  } catch {
    return;
  }
  event.preventDefault();
  window.location.reload();
});

window.setTimeout(() => {
  try {
    sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
  } catch {
    return;
  }
}, 10_000);

const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <AuthProvider>
        <App />
      </AuthProvider>
    ),
  },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: CACHE_MAX_AGE_MS,
        buster: __BUILD_ID__,
        dehydrateOptions: { shouldDehydrateQuery: persistsAcrossVisits },
      }}
    >
      <RouterProvider router={router} />
    </PersistQueryClientProvider>
  </React.StrictMode>,
);
