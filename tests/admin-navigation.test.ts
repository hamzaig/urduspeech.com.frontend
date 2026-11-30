import test from "node:test";
import assert from "node:assert/strict";
import {
  adminDestination,
  adminSections,
  isAdminSection,
  sectionIds,
  signInDestination,
} from "../lib/admin-navigation";

test("old operator bookmarks and explicit sign-in returns open the matching section", () => {
  for (const id of sectionIds) {
    const href = "/admin/" + id;
    assert.equal(adminDestination("#" + adminSections[id].anchor), href);
    assert.equal(signInDestination(href), href);
  }
  assert.equal(adminDestination("#unknown"), "/admin");
  assert.equal(signInDestination("/studio/admin"), "/admin");
  assert.equal(signInDestination("/admin"), "/admin");
});

test("sign-in accepts exact operator destinations and discards other input", () => {
  for (const raw of [
    null,
    "",
    "//elsewhere.example",
    "/admin/../users",
    "/admin/%2fusers",
    "/admin/constructor",
    "/admin/users?q=private",
    "/admin/any",
    "/administrator",
    "/admin/settings#token",
  ]) {
    assert.equal(signInDestination(raw), "/studio");
  }
  assert.equal(isAdminSection("__proto__"), false);
});
