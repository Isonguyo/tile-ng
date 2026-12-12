// @ts-expect-error Bun provides this test-only module at runtime; it is not an app dependency.
import { describe, expect, test } from "bun:test";
import { hasBankTransactionReference } from "./subscription-payments";

describe("bank transaction reference validation", () => {
  test("requires a non-blank reference", () => {
    expect(hasBankTransactionReference("")).toBe(false);
    expect(hasBankTransactionReference("   ")).toBe(false);
  });

  test("accepts a transaction reference", () => {
    expect(hasBankTransactionReference(" TX-84721 ")).toBe(true);
  });
});