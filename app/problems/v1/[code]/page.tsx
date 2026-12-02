import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicPage } from "@/components/public-site";
import { recoveryLinks } from "@/lib/processing-failure";
import { problemExplanation } from "@/lib/problem-explanation";

/**
 * API error responses (application/problem+json) link their `type` here, e.g.
 * https://urduspeech.com/problems/v1/rate-limited. The page explains the code in
 * plain language; it is never indexed.
 */
export const metadata: Metadata = {
  title: "Error explanation",
  robots: { index: false, follow: false },
};

export default async function ProblemPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const result = problemExplanation((await params).code);
  if (!result) notFound();
  const { code, explanation } = result;
  const action =
    explanation.recovery === "retry"
      ? { href: "/studio", label: "Back to studio" }
      : recoveryLinks[explanation.recovery];
  return (
    <PublicPage mainClassName="account-page">
      <div className="public-container account-compact">
        <section className="account-panel">
          <p>
            Error code <code>{code}</code>
          </p>
          <h1>{explanation.title}</h1>
          <p>{explanation.detail}</p>
          <Link className="button" href={action.href}>
            {action.label}
          </Link>
        </section>
      </div>
    </PublicPage>
  );
}
