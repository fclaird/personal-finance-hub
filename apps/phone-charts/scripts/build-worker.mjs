import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [path.join(app, "src/worker.ts")],
  outfile: path.join(app, "dist/_worker.js"),
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  alias: {
    "@": path.resolve(app, "../finance-hub/src"),
    zod: path.resolve(app, "node_modules/zod"),
  },
});
