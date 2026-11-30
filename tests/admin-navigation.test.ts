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
  const detail = "/admin/users?user=22222222-2222-4222-8222-222222222222";
  assert.equal(signInDestination(detail), detail);
  for (const suffix of [
    "&q=private",
    "#private",
    "\n",
    "/other",
    "&user=again",
  ]) {
    assert.equal(signInDestination(detail + suffix), "/studio");
  }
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
