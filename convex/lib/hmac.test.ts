import { describe, expect, it } from "vitest";
import {
  hmacSha256Hex,
  signMessage,
  timingSafeEqual,
  verifySignature,
} from "./hmac";

const secret = "test-secret";
const body = JSON.stringify({ eventId: "request_created:abc", toolName: "Drill" });

describe("hmac", () => {
  it("matches a known HMAC-SHA256 test vector", async () => {
    // RFC 4231 style check computed independently with Node's crypto module.
    const hex = await hmacSha256Hex("key", "The quick brown fox jumps over the lazy dog");
    expect(hex).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });

  it("accepts a valid, fresh signature", async () => {
    const now = Date.now();
    const signature = await signMessage(secret, now, body);
    const result = await verifySignature({
      secret,
      timestampHeader: String(now),
      signatureHeader: signature,
      body,
      toleranceMs: 300_000,
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects a tampered body", async () => {
    const now = Date.now();
    const signature = await signMessage(secret, now, body);
    const result = await verifySignature({
      secret,
      timestampHeader: String(now),
      signatureHeader: signature,
      body: body.replace("Drill", "Saw"),
      toleranceMs: 300_000,
    });
    expect(result).toEqual({ ok: false, reason: "mismatch" });
  });

  it("rejects a wrong secret", async () => {
    const now = Date.now();
    const signature = await signMessage("other-secret", now, body);
    const result = await verifySignature({
      secret,
      timestampHeader: String(now),
      signatureHeader: signature,
      body,
      toleranceMs: 300_000,
    });
    expect(result).toEqual({ ok: false, reason: "mismatch" });
  });

  it("rejects a stale timestamp (replay protection)", async () => {
    const old = Date.now() - 10 * 60 * 1000;
    const signature = await signMessage(secret, old, body);
    const result = await verifySignature({
      secret,
      timestampHeader: String(old),
      signatureHeader: signature,
      body,
      toleranceMs: 300_000,
    });
    expect(result).toEqual({ ok: false, reason: "stale" });
  });

  it("rejects missing headers and a missing secret", async () => {
    expect(
      await verifySignature({
        secret,
        timestampHeader: null,
        signatureHeader: null,
        body,
        toleranceMs: 300_000,
      }),
    ).toEqual({ ok: false, reason: "missing" });
    expect(
      await verifySignature({
        secret: undefined,
        timestampHeader: "1",
        signatureHeader: "x",
        body,
        toleranceMs: 300_000,
      }),
    ).toEqual({ ok: false, reason: "no_secret" });
  });

  it("timingSafeEqual compares correctly", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
  });
});
