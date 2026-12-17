import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: path.join(root, "client"),
  publicDir: path.join(root, "client/public"),
  build: {
    outDir: path.join(root, "dist"),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      "@": path.resolve(root, "../finance-hub/src"),
      // Chart helpers live in finance-hub source. Node resolves their imports
      // from that tree, which is not installed in a phone-charts-only build.
      zod: path.resolve(root, "node_modules/zod"),
    },
  },
  server: {
    fs: {
      allow: [path.resolve(root, "..")],
    },
  },
});
