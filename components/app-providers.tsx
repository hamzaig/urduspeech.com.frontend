"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider } from "@/components/theme-provider";
import { AnalyticsProvider } from "@/components/analytics-provider";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (
    path === "/admin" ||
    path.startsWith("/admin/") ||
    path === "/studio/admin"
  )
    return children;
  return (
    <ThemeProvider>
      <AnalyticsProvider />
      {children}
    </ThemeProvider>
  );
}
