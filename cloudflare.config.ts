import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "life-tracker",
    entrypoint,
    compatibilityDate: "2026-12-24",
    env: {
      DB: bindings.d1({
        ...(mode === "development"
          ? { id: "00000000-0000-4000-8000-000000000001" }
          : {}),
        name: "life-tracker-local",
        dev: { remote: false },
      }),
      BETTER_AUTH_SECRET: bindings.secret(),
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    observability: {
      enabled: true,
      logs: { enabled: true, headSamplingRate: 1 },
      traces: { enabled: true, headSamplingRate: 0.1 },
    },
  },
}));
