import assert from "node:assert/strict";
import test from "node:test";
import { formatProjectAmount } from "../../apps/web/helpers/project-money.ts";

test("cost display preserves cents and four-place hourly rates", () => {
  assert.equal(formatProjectAmount("INR", "1234567.50"), "INR 1,234,567.50");
  assert.equal(formatProjectAmount("USD", "123.4567"), "USD 123.4567");
  assert.equal(formatProjectAmount("USD", "0.0000"), "USD 0.0000");
});

test("large values and negative remaining budgets retain exact decimal text", () => {
  assert.equal(formatProjectAmount("EUR", "1000000000000.01"), "EUR 1,000,000,000,000.01");
  assert.equal(formatProjectAmount("EUR", "-1000000.01"), "EUR -1,000,000.01");
});
