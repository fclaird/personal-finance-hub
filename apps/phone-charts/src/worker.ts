import { handlePhoneApi, type PhoneEnv } from "../../finance-hub/src/lib/phoneCharts/handler";

type AssetEnv = PhoneEnv & {
  ASSETS: { fetch(input: Request): Promise<Response> };
};

function noStore(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function shellNeedsNoStore(pathname: string): boolean {
  return pathname === "/" || pathname === "/index.html" || pathname === "/sw.js";
}

/** Pages advanced-mode worker. API stays on this host. Everything else is the static PWA. */
export default {
  async fetch(request: Request, env: AssetEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      return handlePhoneApi(request, env);
    }
    const asset = await env.ASSETS.fetch(request);
    return shellNeedsNoStore(url.pathname) ? noStore(asset) : asset;
  },
};
