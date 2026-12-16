import { execFile } from "node:child_process";
import { Agent, fetch as undiciFetch } from "undici";

import { withDeadline } from "@/lib/async/deadline";

/** Hard cap for one Schwab, Yahoo, Stooq, SEC, or FHFA call. */
export const UPSTREAM_TIMEOUT_MS = 20_000;

/** execFile kill is a little later so curl --max-time can exit on its own. */
export const UPSTREAM_KILL_MS = UPSTREAM_TIMEOUT_MS + 5_000;

function bindParentSignal(parent: AbortSignal | null | undefined, controller: AbortController): () => void {
  if (!parent) return () => {};
  if (parent.aborted) {
    controller.abort(parent.reason);
    return () => {};
  }
  const onAbort = () => controller.abort(parent.reason);
  parent.addEventListener("abort", onAbort);
  return () => parent.removeEventListener("abort", onAbort);
}

function copyHeaders(headers: { forEach: (fn: (value: string, key: string) => void) => void }): Headers {
  const copy = new Headers();
  headers.forEach((value, key) => copy.append(key, value));
  return copy;
}

export function curlDeadlineArgs(seconds = UPSTREAM_TIMEOUT_MS / 1000): string[] {
  return ["--connect-timeout", "10", "--max-time", String(seconds)];
}

export function execFileWithTimeout(
  command: string,
  args: string[],
  opts?: { maxBuffer?: number; timeoutMs?: number; binary?: boolean },
): Promise<{ stdout: string | Buffer }> {
  const timeoutMs = opts?.timeoutMs ?? UPSTREAM_KILL_MS;
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        maxBuffer: opts?.maxBuffer,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        encoding: opts?.binary ? "buffer" : "utf8",
      },
      (err, stdout) => {
        if (err) reject(err);
        else if (opts?.binary) resolve({ stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? "") });
        else resolve({ stdout: String(stdout ?? "") });
      },
    );
  });
}

const agents = new Map<number, Agent>();

function agentFor(ms: number): Agent {
  const existing = agents.get(ms);
  if (existing) return existing;
  const agent = new Agent({
    headersTimeout: ms,
    bodyTimeout: ms,
    connectTimeout: Math.min(10_000, ms),
    keepAliveTimeout: 1_000,
  });
  agents.set(ms, agent);
  return agent;
}

/**
 * One Schwab or Yahoo call, including the body.
 *
 * AbortSignal.timeout can reject the headers promise and leave the socket
 * checked out, and undici's body timer resets on every trickle byte. Either
 * one left `resp.json()` pending for hours. The deadline is a setTimeout we
 * own: it aborts the request and rejects even when undici never settles.
 * The body is buffered inside that same deadline so the caller cannot hang
 * on a stream that has already left this function.
 */
export function fetchWithTimeout(url: string, init: RequestInit = {}, ms = UPSTREAM_TIMEOUT_MS): Promise<Response> {
  const { signal: parent, ...rest } = init;
  const controller = new AbortController();
  const unlink = bindParentSignal(parent, controller);
  return withDeadline(
    ms,
    async () => {
      try {
        const resp = await undiciFetch(url, {
          ...rest,
          signal: controller.signal,
          dispatcher: agentFor(ms),
        } as Parameters<typeof undiciFetch>[1]);
        const body = await resp.arrayBuffer();
        return new Response(body, {
          status: resp.status,
          statusText: resp.statusText,
          headers: copyHeaders(resp.headers),
        });
      } finally {
        unlink();
      }
    },
    () => controller.abort(),
  );
}
