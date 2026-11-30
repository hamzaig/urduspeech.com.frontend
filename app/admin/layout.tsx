import type { Metadata, Viewport } from "next";
import { OperatorShell } from "@/components/admin/operator-shell";
import "./console.css";
import "@/components/admin/panels.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: {
    default: "Administration | UrduSpeech",
    template: "%s | UrduSpeech Admin",
  },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export const viewport: Viewport = {
  themeColor: "#163f37",
  colorScheme: "light",
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <OperatorShell>{children}</OperatorShell>;
}
