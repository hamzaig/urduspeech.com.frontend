"use client";

import { useEffect } from "react";
import { adminDestination } from "@/lib/admin-navigation";

export default function LegacyAdminPage() {
  useEffect(() => {
    window.location.replace(adminDestination(window.location.hash));
  }, []);
  return (
    <main id="main">
      <p role="status">Opening administration…</p>
      <a href="/admin">Open dashboard</a>
    </main>
  );
}
