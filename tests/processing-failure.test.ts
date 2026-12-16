import assert from "node:assert/strict";
import { test } from "node:test";
import {
  jobFailure,
  processingFailure,
  recoveryLinks,
} from "../lib/processing-failure";

test("a recording longer than the plan allows offers an upgrade and names every plan's limit", () => {
  const failure = processingFailure("SOURCE_DURATION_LIMIT");
  assert.equal(failure?.recovery, "upgrade");
  assert.match(
    failure?.detail ?? "",
    /Free 10 minutes, Starter 60 minutes, Creator 3 hours, Studio 6 hours/,
  );
  assert.match(failure?.detail ?? "", /trim it or split it/);
  assert.deepEqual(recoveryLinks.upgrade, {
    href: "/studio/billing",
    label: "See plans for longer recordings",
  });
});

test("a failed job with the duration limit shows the upgrade link", () => {
  const failure = jobFailure({
    state: "validation_failed",
    errorCode: "SOURCE_DURATION_LIMIT",
  });
  assert.equal(
    failure &&
      recoveryLinks[failure.recovery as keyof typeof recoveryLinks]?.href,
    "/studio/billing",
  );
});
