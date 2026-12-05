import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, explain, recentSignInMessage } from "../lib/api";

test("a signed-in customer is told a fresh sign-in is needed, not that they are signed out", () => {
  assert.equal(
    explain(new ApiError(401, "RECENT_AUTH_REQUIRED")),
    recentSignInMessage,
  );
  assert.match(recentSignInMessage, /sign in again/i);
  // A plain 401 still asks the visitor to sign in.
  assert.match(
    explain(new ApiError(401, "UNAUTHORIZED")),
    /^Sign in to access your projects/,
  );
});
