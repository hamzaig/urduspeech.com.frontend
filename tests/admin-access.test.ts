import assert from "node:assert/strict";
import test from "node:test";
import { api, ApiError, operatorAccessLost } from "../lib/api";

test("loss of operator access locks all panels, while action-specific failures stay local", async (t) => {
  const browser = new EventTarget();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: browser,
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const events: string[] = [];
  browser.addEventListener(operatorAccessLost, (event) => {
    events.push((event as CustomEvent<string>).detail);
  });
  let status = 401;
  let code = "UNAUTHENTICATED";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ code }, { status }),
  );
  async function fail(path: string, options: RequestInit = {}) {
    await assert.rejects(
      api(path, options),
      (error: unknown) =>
        error instanceof ApiError &&
        error.status === status &&
        error.code === code,
    );
  }
  await fail("/v1/admin/overview?days=7");
  status = 403;
  code = "SYSTEM_ADMIN_REQUIRED";
  await fail("/v1/admin/users/id/block", { method: "POST" });
  code = "FORBIDDEN";
  await fail("/v1/admin/users");
  assert.deepEqual(events, ["anonymous", "denied", "denied"]);

  await fail("/v1/admin/users", { signal: AbortSignal.abort() });
  await fail("/v1/admin/session");
  await fail("/v1/projects");
  code = "CANNOT_MODIFY_SELF";
  await fail("/v1/admin/users/id/block", { method: "POST" });
  code = "ADMIN_REAUTH_REQUIRED";
  await fail("/v1/admin/settings");
  status = 401;
  code = "RECENT_AUTH_REQUIRED";
  await fail("/v1/admin/settings", { method: "PATCH" });
  assert.deepEqual(events, ["anonymous", "denied", "denied"]);
});
