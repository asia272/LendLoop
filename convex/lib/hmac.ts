// HMAC-SHA256 helpers used for BOTH directions of the Convex <-> n8n integration.
//
// Signed message format:  `${timestamp}.${body}`
//   - timestamp: milliseconds since epoch, sent in the `x-lendloop-timestamp` header
//   - body: the exact raw request body (for GET requests, `GET ${path}` is used)
// Signature header: `x-lendloop-signature: sha256=<hex>`
//
// Uses only the Web Crypto API so it runs in the Convex default runtime, in Node 18+
// and in the unit tests.

const encoder = new TextEncoder();

export const SIGNATURE_HEADER = "x-lendloop-signature";
export const TIMESTAMP_HEADER = "x-lendloop-timestamp";

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hmacSha256Hex(
  secret: string,
  message: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(message),
  );
  return toHex(signature);
}

/** Constant-time string comparison (no early exit on the first differing byte). */
export function timingSafeEqual(a: string, b: string): boolean {
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  // Always iterate over the longer length so timing does not reveal the length match.
  const length = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < length; i++) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

export async function signMessage(
  secret: string,
  timestamp: number,
  body: string,
): Promise<string> {
  const hex = await hmacSha256Hex(secret, `${timestamp}.${body}`);
  return `sha256=${hex}`;
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "stale" | "mismatch" | "no_secret" };

/**
 * Verifies a signature. Rejects missing values, timestamps outside the tolerance
 * window (replay protection) and signature mismatches.
 */
export async function verifySignature(params: {
  secret: string | undefined;
  timestampHeader: string | null;
  signatureHeader: string | null;
  body: string;
  toleranceMs: number;
  now?: number;
}): Promise<VerifyResult> {
  const { secret, timestampHeader, signatureHeader, body, toleranceMs } = params;
  if (!secret) return { ok: false, reason: "no_secret" };
  if (!timestampHeader || !signatureHeader) return { ok: false, reason: "missing" };

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) return { ok: false, reason: "missing" };

  const now = params.now ?? Date.now();
  if (Math.abs(now - timestamp) > toleranceMs) return { ok: false, reason: "stale" };

  const expected = await signMessage(secret, timestamp, body);
  return timingSafeEqual(expected, signatureHeader)
    ? { ok: true }
    : { ok: false, reason: "mismatch" };
}
