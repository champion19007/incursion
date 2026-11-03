import assert from "node:assert/strict";
import test from "node:test";
import { AxiosError } from "../../apps/web/node_modules/axios/index.js";
import { planningError } from "../../apps/web/core/components/planning/styles.ts";

function rejected(data) {
  return new AxiosError("Rejected", "ERR_BAD_REQUEST", undefined, undefined, { data, status: 400 });
}

test("nested custom-property validation reaches the person editing the form", () => {
  assert.equal(
    planningError(rejected({ custom_fields: [{ options: ["Choose at least one option."] }] })),
    "Choose at least one option."
  );
});

test("conflict details explain why a draft cannot overwrite newer work", () => {
  assert.equal(
    planningError(rejected({ detail: "This item changed. Reload before saving." })),
    "This item changed. Reload before saving."
  );
});

test("network failures keep a useful recovery message", () => {
  assert.match(planningError(new Error("network failed")), /connection.*try again/i);
});

test("unexpected cyclic error payloads cannot hang the form", () => {
  const data = {};
  data.self = data;
  assert.match(planningError(rejected(data)), /try again/i);
});
