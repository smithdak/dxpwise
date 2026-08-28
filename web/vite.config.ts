import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiOrigin = process.env.DXPWISE_API_ORIGIN ?? "http://localhost:8930";

export default defineConfig({
  // The repository owns deployment and development credentials. Keep the Vite
  // app on the same env source so Clerk cannot be configured on the API while
  // silently missing from the browser bundle.
  envDir: "..",
  // Clerk's Vercel Marketplace integration uses NEXT_PUBLIC_* while this Vite
  // app also supports the conventional VITE_* local-development alias.
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": apiOrigin,
    },
  },
  build: {
    outDir: "dist",
  },
});
