import assert from "node:assert/strict";
import test from "node:test";
import { createIdempotencyKey } from "./idempotency-key";

test("uses the browser UUID generator when available", () => {
  const expected = "123e4567-e89b-42d3-a456-426614174000";
  const cryptoSource: Pick<Crypto, "getRandomValues"> &
    Partial<Pick<Crypto, "randomUUID">> = {
    randomUUID: () => expected,
    getRandomValues<T extends ArrayBufferView | null>(array: T): T {
      return array;
    },
  };

  assert.equal(createIdempotencyKey(cryptoSource), expected);
});

test("creates a version 4 UUID from secure random values when randomUUID is unavailable", () => {
  const cryptoSource: Pick<Crypto, "getRandomValues"> = {
    getRandomValues<T extends ArrayBufferView | null>(array: T): T {
      if (array instanceof Uint8Array) array.fill(0x11);
      return array;
    },
  };

  assert.equal(
    createIdempotencyKey(cryptoSource),
    "11111111-1111-4111-9111-111111111111",
  );
});

test("fails closed when no secure random source is available", () => {
  assert.throws(
    () => createIdempotencyKey({}),
    /Secure payment retries are unavailable/u,
  );
});
