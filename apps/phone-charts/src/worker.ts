import { handlePhoneApi, type PhoneEnv } from "../../finance-hub/src/lib/phoneCharts/handler";

type AssetEnv = PhoneEnv & {
  ASSETS: { fetch(input: Request): Promise<Response> };
};

/** Pages advanced-mode worker. API stays on this host. Everything else is the static PWA. */
export default {
  async fetch(request: Request, env: AssetEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return handlePhoneApi(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
