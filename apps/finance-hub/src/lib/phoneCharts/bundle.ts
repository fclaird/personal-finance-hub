import type { PhonePush } from "@/lib/phoneCharts/protocol";

/** One key, overwritten in place. Old per-id candle and snap keys are leftover. */
export const PHONE_BUNDLE_KEY = "bundle";

/** Stay under the 25 MiB KV value cap, including the gzip envelope. */
export const PHONE_BUNDLE_MAX_BYTES = 24 * 1024 * 1024;

const PREFIX = "gz1:";

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function blobBytes(bytes: Uint8Array): BlobPart {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new Uint8Array(copy);
}

async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([blobBytes(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

/** Gzip the push so one KV value holds the snapshot and every candle series. */
export async function encodeBundle(push: PhonePush): Promise<string> {
  const json = JSON.stringify(push);
  const encoded = `${PREFIX}${toBase64(await gzip(json))}`;
  if (encoded.length > PHONE_BUNDLE_MAX_BYTES) {
    throw Object.assign(new Error("bundle_too_large"), { status: 413 });
  }
  return encoded;
}

export async function decodeBundle(raw: string): Promise<PhonePush> {
  const json = raw.startsWith(PREFIX) ? await gunzip(fromBase64(raw.slice(PREFIX.length))) : raw;
  return JSON.parse(json) as PhonePush;
}
